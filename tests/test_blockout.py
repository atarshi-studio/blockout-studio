"""Run with python -B -m unittest discover -s tests. Node is optional for walk tests."""
import json
import pathlib
import shutil
import struct
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import studio
import blockout


class BlockoutTest(unittest.TestCase):
    def sample(self, name="ice-station"):
        model, issues = studio.load(ROOT / "examples" / (name + ".layout.txt"))
        self.assertFalse(issues)
        return studio.strip_private(model)

    def test_old_svg_and_no_migration(self):
        for name in ("two-floor-house",):
            old = self.sample(name)
            saved = studio.dump(studio.model_from_json(old))
            self.assertFalse(set(blockout.SECTIONS) & set(old))
            actual, issues = studio.parse(saved)
            self.assertFalse(issues)
            self.assertEqual(studio.strip_private(actual), old)
            self.assertEqual(studio.render(actual)[0],
                             (ROOT / "examples" / (name+".svg")).read_text(encoding="utf-8"))
            self.assertEqual(blockout.scene_for(old)["cell"], 1)
            self.assertFalse(set(blockout.SECTIONS) & set(old))

    def test_text_editor_roundtrip(self):
        m = self.sample()
        text = studio.dump(studio.model_from_json(m))
        self.assertEqual(studio.strip_private(studio.parse(text)[0]), m)
        self.assertEqual(studio.render(m)[0], (ROOT/"examples/ice-station.svg").read_text(encoding="utf-8"))
        self.assertEqual(blockout.read_item("elevation","A@*: elevation=-8")["floor_y"], -8)
        self.assertEqual(blockout.metres("50cm"), .5)

    def test_bad_references_and_injection(self):
        m = self.sample()
        m["links"][0]["a"][2] = "不存在"
        self.assertTrue(blockout.check(m))
        with self.assertRaises(ValueError):
            studio.artifact(m, "glb")
        for bad in ("floor_y=nan", "height=-1", "height=1 height=2", "floor_y=0 junk=3"):
            self.assertTrue(studio.parse("elevation:\n  *: "+bad)[1])
        m = self.sample()
        m["cameras"][0]["name"] = "bad\nmap:"
        with self.assertRaises(ValueError):
            studio.model_from_json(m)

    def test_shared_html(self):
        m = self.sample()
        m["title"] = "</script><script>alert(1)</script>"
        page = studio.artifact(m, "html")[0].decode()
        self.assertNotIn(m["title"], page)
        self.assertNotIn('<script src=', page)
        self.assertNotIn(str(ROOT), page)
        self.assertNotIn("/*PAYLOAD*/", page)
        self.assertIn("仰望巨构", page)

    def test_mesh_and_exports(self):
        m = self.sample()
        scene = blockout.scene_for(m)
        meshes = scene["meshes"]
        self.assertTrue(all(mesh["far"] for mesh in meshes if mesh["kind"] in blockout.SHAPES))
        glb = studio.artifact(m, "glb")[0]
        magic, version, total, length, tag = struct.unpack_from("<4sIII4s", glb)
        self.assertEqual((magic, version, total, tag), (b"glTF", 2, len(glb), b"JSON"))
        doc = json.loads(glb[20:20+length])
        self.assertEqual(len(meshes), len(doc["meshes"]))
        size, tag = struct.unpack_from("<I4s", glb, 20+length)
        self.assertEqual((size, tag), (len(glb)-28-length, b"BIN\0"))
        offset = 28+length
        for mesh, obj in zip(meshes, doc["meshes"]):
            self.assertEqual(mesh["name"],obj["name"])
            self.assertLess(max(mesh["i"]),len(mesh["v"])//3)
            prim = obj["primitives"][0]
            for key, code, i in (("i","I",prim["indices"]), ("v","f",prim["attributes"]["POSITION"])):
                view = doc["bufferViews"][doc["accessors"][i]["bufferView"]]
                start = offset+view["byteOffset"]
                self.assertEqual(glb[start:start+view["byteLength"]],
                                 struct.pack("<"+code*len(mesh[key]),*mesh[key]))
        rows = studio.artifact(m,"obj")[0].decode().splitlines()
        count = sum(len(mesh["v"])//3 for mesh in meshes)
        self.assertEqual(sum(line.startswith("v ") for line in rows), count)
        self.assertEqual(max(int(v) for line in rows if line.startswith("f ") for v in line.split()[1:]),count)

    @unittest.skipUnless(shutil.which("node"),"Install Node only to run the JS regression checks")
    def test_walk(self):
        subprocess.run(["node",str(ROOT/"tests/walk.cjs")],check=True,input=json.dumps(
            blockout.scene_for(self.sample())),text=True)


if __name__ == "__main__":
    unittest.main()
