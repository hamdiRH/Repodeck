import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import changelog_section as cs  # noqa: E402

LOG = "# Changelog\n\n## 0.3.0 (in progress)\n- a\n- b\n\n## 0.2.0\n- old\n"


class Section(unittest.TestCase):
    def test_reads_one_section(self):
        self.assertEqual(cs.section(LOG, "0.3.0"), "- a\n- b\n")
        self.assertEqual(cs.section(LOG, "0.2.0"), "- old\n")

    def test_missing_version_fails(self):
        with self.assertRaises(ValueError):
            cs.section(LOG, "0.9.0")

    def test_empty_section_fails(self):
        with self.assertRaises(ValueError):
            cs.section("## 0.4.0 (in progress)\n- \n\n## 0.3.0\n- x\n", "0.4.0")

    def test_the_real_changelog_has_the_current_version(self):
        v = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
        self.assertTrue(cs.section((ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), v).strip())


if __name__ == "__main__":
    unittest.main()
