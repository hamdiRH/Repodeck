import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import version  # noqa: E402


class VersionTools(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        (self.tmp / "engine").mkdir()
        shutil.copy(ROOT / "VERSION", self.tmp / "VERSION")
        shutil.copy(ROOT / "CHANGELOG.md", self.tmp / "CHANGELOG.md")
        shutil.copy(ROOT / "engine/buildinfo.go", self.tmp / "engine/buildinfo.go")
        for rel in ("src-tauri/Cargo.toml", "src-tauri/tauri.conf.json", "ui/package.json", "ui/package-lock.json", "src-tauri/Cargo.lock"):
            (self.tmp / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / rel, self.tmp / rel)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_bumped(self):
        self.assertEqual(version.bumped("0.2.0", "patch"), "0.2.1")
        self.assertEqual(version.bumped("0.2.5", "minor"), "0.3.0")
        self.assertEqual(version.bumped("0.9.9", "major"), "1.0.0")

    def test_parse_rejects_bad(self):
        for bad in ("1", "1.2", "v1.2.3", "1.2.3-rc1", ""):
            with self.assertRaises(ValueError):
                version.parse(bad)

    def test_write_updates_all_files(self):
        version.write_version("9.0.0", self.tmp)
        self.assertEqual(version.read_version(self.tmp), "9.0.0")
        self.assertIn('"9.0.0"', (self.tmp / "engine/buildinfo.go").read_text(encoding="utf-8"))
        self.assertIn("## 9.0.0", (self.tmp / "CHANGELOG.md").read_text(encoding="utf-8"))
        self.assertIn('version = "9.0.0"', (self.tmp / "src-tauri/Cargo.toml").read_text(encoding="utf-8"))
        self.assertIn('"version": "9.0.0"', (self.tmp / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
        self.assertIn('"version": "9.0.0"', (self.tmp / "ui/package.json").read_text(encoding="utf-8"))
        lock = (self.tmp / "ui/package-lock.json").read_text(encoding="utf-8")
        self.assertEqual(lock.count('"version": "9.0.0"'), 2, "both package-lock versions must follow")
        self.assertIn('name = "repodeck"\nversion = "9.0.0"', (self.tmp / "src-tauri/Cargo.lock").read_text(encoding="utf-8"))
        self.assertEqual(version.read_version(self.tmp), "9.0.0")

    def test_refuses_same_or_lower(self):
        cur = version.read_version(self.tmp)
        for v in (cur, "0.1.9", "0.0.1"):
            with self.assertRaises(ValueError):
                version.write_version(v, self.tmp)
        self.assertEqual(version.read_version(self.tmp), cur)

    def test_build_id(self):
        self.assertEqual(version.build_id("0.2.0", "57", "a1b2c3d4e5", "stable"), "v0.2.0 · build 57 · a1b2c3d")
        self.assertEqual(version.build_id("0.2.0", "58", "a1b2c3d", "staging"), "v0.2.0 · build 58 · a1b2c3d · staging")
        self.assertEqual(version.build_id("0.2.0", "0", "dev", "dev"), "v0.2.0 · dev")


if __name__ == "__main__":
    unittest.main()
