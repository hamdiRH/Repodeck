import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import check_repo  # noqa: E402


def copy_repo(dst: Path) -> None:
    for name in check_repo.REQUIRED:
        target = dst / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(ROOT / name, target)


class CheckRepo(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        copy_repo(self.tmp)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_real_repo_is_ok(self):
        self.assertEqual(check_repo.check(ROOT), [])

    def test_missing_file_is_reported(self):
        (self.tmp / "docs/SPEC.md").unlink()
        self.assertTrue(any("docs/SPEC.md" in e for e in check_repo.check(self.tmp)))

    def test_bad_version_is_reported(self):
        (self.tmp / "VERSION").write_text("v1\n", encoding="utf-8")
        self.assertTrue(any("SemVer" in e for e in check_repo.check(self.tmp)))

    def test_changelog_must_mention_version(self):
        (self.tmp / "VERSION").write_text("9.9.9\n", encoding="utf-8")
        self.assertTrue(any("CHANGELOG" in e for e in check_repo.check(self.tmp)))

    def test_engine_version_mismatch_is_reported(self):
        cur = (self.tmp / "VERSION").read_text(encoding="utf-8").strip()
        go = self.tmp / "engine/buildinfo.go"
        go.write_text(go.read_text(encoding="utf-8").replace(f'"{cur}"', '"0.9.0"', 1), encoding="utf-8")
        self.assertTrue(any("differs from VERSION" in e for e in check_repo.check(self.tmp)))

    def test_tauri_and_ui_versions_must_match(self):
        cur = (self.tmp / "VERSION").read_text(encoding="utf-8").strip()  # the tests follow the real version, whatever it is
        for rel, old, new in (("src-tauri/Cargo.toml", f'version = "{cur}"', 'version = "0.9.0"'),
                              ("src-tauri/tauri.conf.json", f'"version": "{cur}"', '"version": "0.9.0"'),
                              ("ui/package.json", f'"version": "{cur}"', '"version": "0.9.0"')):
            f = self.tmp / rel
            original = f.read_text(encoding="utf-8")
            f.write_text(original.replace(old, new, 1), encoding="utf-8")
            self.assertTrue(any(rel in e and "differs" in e for e in check_repo.check(self.tmp)), rel)
            f.write_text(original, encoding="utf-8")

    def test_bad_tokens_json_is_reported(self):
        (self.tmp / "docs/design/tokens.json").write_text("{oops", encoding="utf-8")
        self.assertTrue(any("tokens.json" in e for e in check_repo.check(self.tmp)))

    def test_broken_link_is_reported(self):
        (self.tmp / "README.md").write_text("[x](nope.md)\n", encoding="utf-8")
        self.assertTrue(any("broken link" in e for e in check_repo.check(self.tmp)))


if __name__ == "__main__":
    unittest.main()
