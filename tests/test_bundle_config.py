import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUNDLE = json.loads((ROOT / "src-tauri/tauri.bundle.conf.json").read_text(encoding="utf-8"))
BASE = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
CI = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")


class BundleConfig(unittest.TestCase):
    def test_installs_for_the_current_user_without_admin(self):
        self.assertEqual(BUNDLE["bundle"]["windows"]["nsis"]["installMode"], "currentUser")

    def test_builds_only_the_nsis_setup(self):
        self.assertEqual(BUNDLE["bundle"]["targets"], ["nsis"])
        self.assertTrue(BUNDLE["bundle"]["active"])

    def test_engine_ships_next_to_the_app(self):
        res = BUNDLE["bundle"]["resources"]
        self.assertEqual(list(res.values()), ["repodeck-engine.exe"])
        self.assertTrue(list(res.keys())[0].endswith("dist-app/repodeck-engine.exe"))

    def test_webview2_is_handled_by_setup(self):
        self.assertIn(BUNDLE["bundle"]["windows"]["webviewInstallMode"]["type"], {"embedBootstrapper", "downloadBootstrapper", "offlineInstaller"})

    def test_languages_match_the_app(self):
        self.assertEqual(BUNDLE["bundle"]["windows"]["nsis"]["languages"], ["English", "French", "Arabic"])

    def test_the_bundle_file_does_not_repeat_version_or_name(self):
        for key in ("version", "productName", "identifier"):
            self.assertNotIn(key, BUNDLE)

    def test_base_config_stays_without_bundling_so_dev_builds_need_no_engine_file(self):
        self.assertFalse(BASE["bundle"]["active"])
        self.assertNotIn("resources", BASE["bundle"])

    def test_installer_icon_exists(self):
        self.assertTrue((ROOT / "src-tauri" / BUNDLE["bundle"]["windows"]["nsis"]["installerIcon"]).is_file())

    def test_ci_builds_the_engine_before_the_installer(self):
        self.assertLess(CI.index("Build the engine (console program"), CI.index("Build the Setup installer"))

    def test_ci_names_the_installer_with_the_build_id_parts(self):
        self.assertRegex(CI, r"Repodeck-Setup-v\$\{VER\}-build\$\{\{ github\.run_number \}\}-\$\{SHA:0:7\}\.exe")

    def test_smoke_script_covers_install_start_stop_uninstall(self):
        ps = (ROOT / "scripts/installer-smoke.ps1").read_text(encoding="utf-8")
        for needle in ("/S", "repodeck-engine.exe", "uninstall", "Stop-Process", "LOCALAPPDATA"):
            self.assertIn(needle, ps)
        self.assertNotRegex(ps, r"(?i)runas|-Verb\s+RunAs")  # never asks for admin


if __name__ == "__main__":
    unittest.main()
