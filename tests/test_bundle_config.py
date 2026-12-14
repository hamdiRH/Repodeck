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
        for needle in ("/S", "repodeck-engine.exe", "uninstall", "LOCALAPPDATA", "app-smoke.ps1"):
            self.assertIn(needle, ps)
        app = (ROOT / "scripts/app-smoke.ps1").read_text(encoding="utf-8")
        for needle in ("Stop-Process", "repodeck-engine", "REPODECK_STARTUP_LOG", "WaitSeconds"):
            self.assertIn(needle, app)
        self.assertNotRegex(ps, r"(?i)runas|-Verb\s+RunAs")  # never asks for admin

    def test_installer_build_retries_and_caches_the_downloaded_tools(self):
        self.assertIn("for attempt in 1 2 3 4 5", CI)
        self.assertIn("hash mismatch", CI)
        self.assertIn("actions/cache@", CI)  # the version is checked in test_actions_versions

    def test_the_app_starts_its_engine_before_the_window(self):
        main = (ROOT / "src-tauri/src/main.rs").read_text(encoding="utf-8")
        self.assertIn(".manage(engine::EngineState", main)
        self.assertLess(main.index("Engine::start"), main.index("tauri::Builder"))
        # the setup step (show the window, watch for Quit in the tray) comes after the engine was started, never starts it
        setup = main[main.index(".setup("):]
        self.assertNotIn("Engine::start", setup.split(".run(")[0])


class PortableBuild(unittest.TestCase):
    CARGO = (ROOT / "src-tauri/Cargo.toml").read_text(encoding="utf-8")
    MAIN = (ROOT / "src-tauri/src/main.rs").read_text(encoding="utf-8")

    def test_cargo_has_the_embed_feature_and_it_is_not_default(self):
        self.assertIn("embed-engine = []", self.CARGO)
        self.assertNotRegex(self.CARGO, r"default\s*=\s*\[[^\]]*embed-engine")

    def test_main_embeds_the_engine_only_with_the_feature(self):
        self.assertIn('#[cfg(feature = "embed-engine")]', self.MAIN)
        self.assertIn("REPODECK_ENGINE_FILE", self.MAIN)

    def test_ci_builds_the_portable_file_with_the_feature_and_names_it(self):
        self.assertIn("--features embed-engine", CI)
        self.assertIn("Repodeck-Portable-v${VER}-build${{ github.run_number }}-${SHA:0:7}.exe", CI)
        self.assertIn("repodeck-portable-${{ github.run_number }}", CI)

    def test_ci_runs_the_portable_smoke_test(self):
        self.assertIn("scripts/portable-smoke.ps1", CI)

    def test_smoke_scripts_accept_the_unpacked_engine_name(self):
        for name in ("app-smoke.ps1", "portable-smoke.ps1"):
            self.assertIn('repodeck-engine*', (ROOT / "scripts" / name).read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
