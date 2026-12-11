#!/usr/bin/env python3
"""Project-scoped Docker GC. Preview by default; apply only exact reviewed IDs."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

PROJECT = "com.docker.compose.project"
KEEP = "io.origin.gc.keep"
FULL_ID = re.compile(r"sha256:[0-9a-f]{64}\Z")


def docker(*args, context=None):
    command = ["docker"] + (["--context", context] if context else []) + list(args)
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    if result.returncode:
        # Compose diagnostics may contain private interpolated configuration.
        raise RuntimeError(f"Docker command failed: {' '.join(args[:2])}")
    return result.stdout


def local_context():
    if os.environ.get("DOCKER_HOST"):
        raise ValueError("Unset DOCKER_HOST; select an explicit local Docker context")
    name = docker("context", "show").strip()
    metadata = json.loads(docker("context", "inspect", name))
    host = metadata[0]["Endpoints"]["docker"]["Host"]
    if not host.startswith("unix://"):
        raise ValueError("Refusing non-local Docker endpoint")
    return name


def repository(ref):
    ref = ref.split("@", 1)[0]
    tail = ref.rsplit("/", 1)[-1]
    return ref.rsplit(":", 1)[0] if ":" in tail else ref


def tagged(ref):
    return ref if "@" in ref or ":" in ref.rsplit("/", 1)[-1] else ref + ":latest"


def inspect_many(run, kind, names):
    result = []
    for offset in range(0, len(names), 50):
        result.extend(json.loads(run(kind, "inspect", *names[offset:offset + 50])))
    return result


def inventory(run, args):
    compose = ["compose", "--project-name", args.project, "--project-directory", args.directory, "--profile", "*"]
    for filename in args.file:
        compose.extend(["-f", filename])
    config = json.loads(run(*compose, "config", "--format", "json"))
    services = config["services"]
    if not services:
        raise ValueError("No Compose services; refusing ambiguous scope")
    approved_repos = set(args.image_repository)
    build_repos = set()
    current_refs = set()
    for service, definition in services.items():
        ref = definition.get("image") or (f"{args.project}-{service}" if definition.get("build") else None)
        if ref:
            current_refs.add(tagged(ref))
            if definition.get("build"):
                build_repos.add(repository(ref))
    keep_images = set(args.protect_image)
    for filename in args.pin:
        pin = json.loads(Path(filename).read_text())
        digest = pin["imageDigest"]
        if not FULL_ID.fullmatch(digest):
            raise ValueError("Malformed image pin digest")
        keep_images.add(digest)
    keep_volumes = set(args.protect_volume)
    for key, definition in (config.get("volumes") or {}).items():
        definition = definition or {}
        keep_volumes.add(definition.get("name") or (key if definition.get("external") else f"{args.project}_{key}"))
    containers = inspect_many(run, "container", run("container", "ls", "-aq", "--no-trunc").split())
    used_images = {row["Image"] for row in containers}
    used_volumes = {mount["Name"] for row in containers for mount in row.get("Mounts", []) if mount.get("Type") == "volume" and mount.get("Name")}
    images = inspect_many(run, "image", sorted(set(run("image", "ls", "-aq", "--no-trunc").split())))
    volumes = inspect_many(run, "volume", run("volume", "ls", "-q", "--filter", f"label={PROJECT}={args.project}").split())
    candidates = {"images": [], "volumes": []}
    protected = {"images": [], "volumes": []}
    for image in images:
        image_id = image["Id"]
        labels = image.get("Config", {}).get("Labels") or {}
        refs = set((image.get("RepoTags") or []) + (image.get("RepoDigests") or [])) - {"<none>:<none>", "<none>@<none>"}
        repos = {repository(ref) for ref in refs}
        owner = labels.get(PROJECT)
        if owner != args.project and not (owner is None and repos and repos <= approved_repos):
            continue
        reason = None
        if image_id in (used_images | keep_images | current_refs) or refs & (current_refs | keep_images) or labels.get(KEEP) == "true":
            reason = "referenced, configured, pinned or keep-labelled"
        elif repos - (approved_repos | build_repos):
            reason = "unverified or shared repository reference"
        row = {"id": image_id, "refs": sorted(refs), "imageBytesNotReclaimEstimate": image.get("Size")}
        (protected if reason else candidates)["images"].append(dict(row, reason=reason) if reason else row)
    for volume in volumes:
        name = volume["Name"]
        labels = volume.get("Labels") or {}
        if labels.get(PROJECT) != args.project:
            continue
        reason = None
        if name in used_volumes or name in keep_volumes or labels.get(KEEP) == "true":
            reason = "referenced, declared or keep-labelled"
        elif volume.get("Driver") != "local" or volume.get("Options"):
            reason = "nonlocal or special storage driver/options"
        row = {"name": name}
        (protected if reason else candidates)["volumes"].append(dict(row, reason=reason) if reason else row)
    return {"project": args.project, "candidates": candidates, "protected": protected}


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--project", required=True)
    p.add_argument("--directory", default=os.getcwd())
    for name in ("file", "image-repository", "protect-image", "protect-volume", "pin", "image", "discard-volume"):
        p.add_argument("--" + name, action="append", default=[])
    p.add_argument("--apply", action="store_true")
    args = p.parse_args(argv)
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*", args.project):
        p.error("exact Compose project name required")
    if any(not FULL_ID.fullmatch(value) for value in args.image):
        p.error("--image requires a complete sha256 image ID")
    if any(not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]+", value) for value in args.discard_volume):
        p.error("--discard-volume requires an exact volume name")
    if args.apply != bool(args.image or args.discard_volume):
        p.error("--apply requires exact --image and/or --discard-volume selections; preview takes neither")
    context = local_context()
    run = lambda *parts: docker(*parts, context=context)
    report = inventory(run, args)
    print(json.dumps(report, indent=2), flush=True)
    if not args.apply:
        print("PREVIEW ONLY. Unattached volumes may contain irreplaceable data; --discard-volume attests verified recoverability or disposability.")
        return 0
    selected = [("image", value) for value in dict.fromkeys(args.image)] + [("volume", value) for value in dict.fromkeys(args.discard_volume)]
    def eligible(report, kind, value):
        return any(row["id" if kind == "image" else "name"] == value for row in report["candidates"][kind + "s"])
    if any(not eligible(report, kind, value) for kind, value in selected):
        raise ValueError("Selection contains a protected, unknown or non-project object; nothing removed")
    for kind, value in selected:
        if not eligible(inventory(run, args), kind, value):
            raise ValueError(f"Object became ineligible: {value}; stopping")
        # Docker enforces in-use references again. Never force, prune parents, or remove containers.
        output = run(kind, "rm", *(["--no-prune"] if kind == "image" else []), value)
        print(output.strip())
    print("Selected removals completed. Use docker system df for daemon-wide totals.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (RuntimeError, ValueError, OSError, KeyError, IndexError, TypeError) as exc:
        print(f"BLOCKED: {exc}", file=sys.stderr)
        sys.exit(2)
