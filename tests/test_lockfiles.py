import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CI = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")


class Lockfiles(unittest.TestCase):
    def test_package_lock_matches_package_json(self):
        pkg = json.loads((ROOT / "ui/package.json").read_text(encoding="utf-8"))
        root = json.loads((ROOT / "ui/package-lock.json").read_text(encoding="utf-8"))["packages"][""]
        self.assertEqual(root.get("dependencies", {}), pkg.get("dependencies", {}))
        self.assertEqual(root.get("devDependencies", {}), pkg.get("devDependencies", {}))

    def test_cargo_lock_lists_the_app_and_its_version(self):
        text = (ROOT / "src-tauri/Cargo.lock").read_text(encoding="utf-8")
        m = re.search(r'name = "repodeck"\nversion = "([^"]*)"', text)
        self.assertTrue(m, "repodeck entry missing")
        self.assertEqual(m.group(1), (ROOT / "VERSION").read_text(encoding="utf-8").strip())

    def test_ci_installs_exactly_what_is_locked(self):
        self.assertNotIn("npm install", CI)
        self.assertIn("npm ci", CI)
        self.assertIn("cargo test --release --locked", CI)

    def test_lock_artifacts_are_no_longer_needed(self):
        self.assertNotIn("name: cargo-lock", CI)
        self.assertNotIn("name: ui-package-lock", CI)


if __name__ == "__main__":
    unittest.main()
