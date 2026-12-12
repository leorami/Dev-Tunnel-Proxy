#!/usr/bin/env python3
"""Verify the sixteen original REL-01 fixture PNGs against MANIFEST.json."""

from __future__ import annotations

import hashlib
import json
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
EXPECTED = 16


def png_size(data: bytes) -> tuple[int, int]:
    if data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
        raise SystemExit("not a png")
    return struct.unpack(">II", data[16:24])


def main() -> None:
    manifest = json.loads((ROOT / "MANIFEST.json").read_text())
    if manifest.get("syntheticOnly") is not True:
        raise SystemExit("syntheticOnly must be true")
    if manifest.get("classification") != "synthetic_no_owner_data":
        raise SystemExit("classification must be synthetic_no_owner_data")
    if manifest.get("installedRuntime") is not False:
        raise SystemExit("these frames are not the installed runtime")
    frames = manifest["frames"]
    if len(frames) != EXPECTED:
        raise SystemExit(f"expected {EXPECTED} frames, found {len(frames)}")
    seen = set()
    for frame in frames:
        name = frame["file"]
        if name in seen:
            raise SystemExit(f"duplicate frame {name}")
        seen.add(name)
        path = ROOT / name
        data = path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if digest != frame["sha256"]:
            raise SystemExit(f"hash mismatch {name}")
        width, height = png_size(data)
        if [width, height] != frame["viewport"] or width != frame["width"] or height != frame["height"]:
            raise SystemExit(f"size mismatch {name}")
    print(f"verified {len(frames)} original pngs")


if __name__ == "__main__":
    main()
