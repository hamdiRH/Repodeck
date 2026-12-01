import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REL = (ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")


class ReleaseWorkflow(unittest.TestCase):
    def test_it_is_started_by_hand_only(self):
        self.assertIn("workflow_dispatch:", REL)
        for trigger in ("push:", "pull_request:", "schedule:"):
            self.assertNotIn(trigger, REL)

    def test_it_only_releases_a_green_ci_run_from_main(self):
        self.assertIn('= "success"', REL)
        self.assertIn('= "main"', REL)

    def test_it_does_not_rebuild_the_files(self):
        self.assertIn("gh run download", REL)
        self.assertNotIn("go build", REL)
        self.assertNotIn("tauri build", REL)

    def test_it_signs_with_the_secret_and_checks_the_key_in_the_app(self):
        self.assertIn("secrets.UPDATE_SIGNING_KEY", REL)
        self.assertIn("updatesign verify --pub-file update-pubkey.txt", REL)

    def test_it_publishes_the_manifest_with_the_files(self):
        self.assertIn("gh release create", REL)
        self.assertIn("out/update.json", REL)

    def test_the_private_key_is_never_in_the_repo(self):
        pub = (ROOT / "engine/update-pubkey.txt").read_text(encoding="utf-8").strip()
        self.assertLess(len(pub), 64, "update-pubkey.txt must hold only the 44 character PUBLIC key (or be empty)")
        gi = (ROOT / ".gitignore").read_text(encoding="utf-8")
        self.assertIn("*.key", gi)


class AppSide(unittest.TestCase):
    def test_the_app_points_at_this_repository_only(self):
        go = (ROOT / "engine/update_api.go").read_text(encoding="utf-8")
        self.assertIn("https://github.com/hamdiRH/Repodeck/releases/latest/download/update.json", go)
        self.assertIn('"https://github.com/hamdiRH/Repodeck/releases/download/"', go)


if __name__ == "__main__":
    unittest.main()
