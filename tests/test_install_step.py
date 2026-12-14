import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAIN = (ROOT / "src-tauri/src/main.rs").read_text(encoding="utf-8")
UPD = (ROOT / "src-tauri/src/updater.rs").read_text(encoding="utf-8")
CONF = (ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8")


class InstallStep(unittest.TestCase):
    """The Tauri side cannot be compiled on every machine, so these checks guard the wiring between the parts."""

    def test_the_command_is_registered_and_the_window_calls_the_same_name(self):
        self.assertIn("generate_handler![engine_info, install_update, set_keep_in_tray]", MAIN)
        ui = (ROOT / "ui/src/api/update.ts").read_text(encoding="utf-8")
        self.assertIn("invoke('install_update'", ui)
        tray = (ROOT / "ui/src/tray.ts").read_text(encoding="utf-8")
        self.assertIn("invoke('set_keep_in_tray'", tray)

    def test_a_second_copy_of_the_app_ends_with_the_code_the_engine_uses(self):
        go = (ROOT / "engine/nativetray.go").read_text(encoding="utf-8")
        rs = (ROOT / "src-tauri/src/engine.rs").read_text(encoding="utf-8")
        self.assertIn("const exitAlreadyRunning = 3", go)
        self.assertIn("pub const EXIT_ALREADY_RUNNING: i32 = 3;", rs)
        self.assertIn("engine::ALREADY_RUNNING", MAIN)
        self.assertLess(MAIN.index("engine::ALREADY_RUNNING"), MAIN.index("tauri::Builder"))  # it ends before any window exists

    def test_the_path_is_checked_before_anything_runs(self):
        body = MAIN[MAIN.index("fn install_update"):]
        self.assertLess(body.index("check_update_file"), body.index("swap_portable"))
        self.assertLess(body.index("check_update_file"), body.index(".spawn()"))

    def test_the_new_program_is_detached_and_the_old_one_exits(self):
        self.assertIn("DETACHED_PROCESS", MAIN)
        self.assertIn("std::process::exit(0)", MAIN)

    def test_the_kind_is_sent_to_the_window_so_it_asks_for_the_right_file(self):
        self.assertIn("info_json(updater::install_kind())", MAIN)
        self.assertIn('\\"kind\\":\\"{}\\"', (ROOT / "src-tauri/src/engine.rs").read_text(encoding="utf-8"))

    def test_the_portable_kind_follows_the_cargo_feature(self):
        self.assertRegex(UPD, r'cfg!\(feature = "embed-engine"\)')

    def test_setup_is_silent_and_marked_as_an_update(self):
        self.assertIn('["/S", "/R", "/UPDATE"]', UPD)

    def test_the_csp_still_only_allows_the_local_engine_and_tauri_ipc(self):
        csp = re.search(r'"csp"\s*:\s*"([^"]*)"', CONF).group(1)
        self.assertNotRegex(csp, r"https?://(?!(127\.0\.0\.1|ipc\.localhost)[:/ ;]|(127\.0\.0\.1|ipc\.localhost)$)")


if __name__ == "__main__":
    unittest.main()
