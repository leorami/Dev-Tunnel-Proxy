import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase, main, mock

spec = importlib.util.spec_from_file_location("gc", Path(__file__).with_name("docker-project-gc.py"))
gc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gc)

def ident(c):
    return "sha256:" + c * 64

class Fixture:
    def __init__(self):
        self.calls = []
        self.config = {"services": {"api": {"image": "demo-api:current", "build": {"context": "."}}}, "volumes": {"data": {"name": "demo_data"}}}
        self.containers = [{"Image": ident("a"), "Mounts": [{"Type": "volume", "Name": "demo_attached"}]}]
        def image(c, refs, project="demo"):
            return {"Id": ident(c), "RepoTags": refs, "Config": {"Labels": {gc.PROJECT: project} if project else {}}, "Size": 100}
        self.images = [image("a", ["demo-api:attached"]), image("b", ["demo-api:old"]), image("c", ["demo-api:current"]), image("d", ["demo-api:shared", "other-app:old"]), image("e", ["demo-worker:old"], None), image("f", ["demo-api:other"], "other")]
        def volume(name, project="demo", options=None):
            return {"Name": name, "Labels": {gc.PROJECT: project}, "Driver": "local", "Options": options}
        self.volumes = [volume("demo_data"), volume("demo_attached"), volume("demo_orphan"), volume("demo_external", options={"device": "/data"}), volume("other_orphan", "other")]
    def run(self, *cmd):
        self.calls.append(cmd)
        if cmd[0] == "compose": return json.dumps(self.config)
        if cmd[:2] == ("container", "ls"): return "container1"
        if cmd[:2] == ("container", "inspect"): return json.dumps(self.containers)
        if cmd[:2] == ("image", "ls"): return "\n".join(i["Id"] for i in self.images)
        if cmd[:2] == ("image", "inspect"): return json.dumps([i for i in self.images if i["Id"] in cmd[2:]])
        if cmd[:2] == ("volume", "ls"): return "\n".join(v["Name"] for v in self.volumes)
        if cmd[:2] == ("volume", "inspect"): return json.dumps([v for v in self.volumes if v["Name"] in cmd[2:]])
        if cmd[:2] in (("image", "rm"), ("volume", "rm")): return "removed"
        raise AssertionError(cmd)

class Tests(TestCase):
    def test_scope_and_protection(self):
        f = Fixture()
        a = SimpleNamespace(project="demo", directory=".", file=[], image_repository=["demo-worker"], protect_image=[], protect_volume=[], pin=[])
        r = gc.inventory(f.run, a)
        self.assertEqual({v["id"] for v in r["candidates"]["images"]}, {ident("b"), ident("e")})
        self.assertEqual({v["name"] for v in r["candidates"]["volumes"]}, {"demo_orphan"})
        self.assertEqual({v["id"] for v in r["protected"]["images"]}, {ident("a"), ident("c"), ident("d")})
    def test_keep_pin(self):
        f = Fixture()
        a = SimpleNamespace(project="demo", directory=".", file=[], image_repository=[], protect_image=[ident("b")], protect_volume=["demo_orphan"], pin=[])
        r = gc.inventory(f.run, a)
        self.assertEqual(r["candidates"], {"images": [], "volumes": []})
    def invoke(self, f, extra):
        with mock.patch.object(gc, "local_context", return_value="local"), mock.patch.object(gc, "docker", side_effect=lambda *parts, context: f.run(*parts)), mock.patch("builtins.print"):
            return gc.main(["--project", "demo", *extra])
    def test_preview_never_removes(self):
        f = Fixture(); self.assertEqual(self.invoke(f, []), 0)
        self.assertFalse(any(c[1] == "rm" for c in f.calls))
    def test_invalid_selection_stops_all(self):
        f = Fixture()
        with self.assertRaises(ValueError):
            self.invoke(f, ["--apply", "--image", ident("b"), "--discard-volume", "demo_data"])
        self.assertFalse(any(c[1] == "rm" for c in f.calls))
    def test_exact_selected_removal_no_force(self):
        f = Fixture(); self.assertEqual(self.invoke(f, ["--apply", "--image", ident("b"), "--discard-volume", "demo_orphan"]), 0)
        self.assertEqual([c for c in f.calls if c[1] == "rm"], [("image", "rm", "--no-prune", ident("b")), ("volume", "rm", "demo_orphan")])
    def test_reference_appears_before_removal(self):
        f = Fixture()
        original = f.run
        n = 0
        def run(*cmd):
            nonlocal n
            if cmd[:2] == ("container", "ls"):
                n += 1
                if n == 2: f.containers.append({"Image": ident("b"), "Mounts": []})
            return original(*cmd)
        f.run = run
        with self.assertRaises(ValueError): self.invoke(f, ["--apply", "--image", ident("b")])
        self.assertFalse(any(c[1] == "rm" for c in f.calls))

if __name__ == "__main__": main()
