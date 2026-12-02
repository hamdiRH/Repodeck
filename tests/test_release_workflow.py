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
        self.assertIn('--out "$OUT/update.json"', REL)
        self.assertIn("gh release create", REL)
        self.assertRegex(REL, r"gh release create[^\n]*\bout/\*")  # everything in out/: the files and update.json

    def test_a_dry_run_signs_and_checks_but_does_not_publish(self):
        self.assertIn("dry_run:", REL)
        self.assertIn("if: ${{ inputs.dry_run }}", REL)
        create = REL[REL.index("- name: Create the release"):]
        self.assertIn("if: ${{ !inputs.dry_run }}", create.split("run:")[0])
        # signing and the key check come before the dry-run branch, so a dry run proves they work
        self.assertLess(REL.index("updatesign verify"), REL.index("if: ${{ inputs.dry_run }}"))

    def test_the_private_key_is_never_in_the_repo(self):
        pub = (ROOT / "engine/update-pubkey.txt").read_text(encoding="utf-8").strip()
        self.assertLess(len(pub), 64, "update-pubkey.txt must hold only the 44 character PUBLIC key (or be empty)")
        gi = (ROOT / ".gitignore").read_text(encoding="utf-8")
        self.assertIn("*.key", gi)


class RunPicker(unittest.TestCase):
    def test_the_run_id_is_optional_and_never_pasted_into_a_shell_script(self):
        self.assertIn("required: false", REL)
        import re
        for block in re.findall(r"run: \|\n((?:          .*\n|\n)+)", REL):
            self.assertNotIn("${{ inputs.", block, "inputs must reach shell scripts through env, not by pasting")
        self.assertIn("RUN_ID_INPUT: ${{ inputs.run_id }}", REL)

    def test_later_steps_use_the_run_that_was_checked(self):
        self.assertIn('gh run download "${{ steps.ci.outputs.run_id }}"', REL)


class Rehearsal(unittest.TestCase):
    DOC = (ROOT / "docs/RELEASE-REHEARSAL.md").read_text(encoding="utf-8")

    def test_the_checklist_starts_with_a_dry_run_and_ends_with_a_real_update(self):
        self.assertLess(self.DOC.index("dry run"), self.DOC.index("Update and restart"))
        for word in ("Release", "update.json", "Portable", "Setup", "0.2.1"):
            self.assertIn(word, self.DOC)

    def test_the_readme_explains_install_and_updates(self):
        readme = (ROOT / "README.md").read_text(encoding="utf-8")
        for word in ("Setup", "Portable", "Releases", "SmartScreen"):
            self.assertIn(word, readme)


class AppSide(unittest.TestCase):
    def test_the_app_points_at_this_repository_only(self):
        go = (ROOT / "engine/update_api.go").read_text(encoding="utf-8")
        self.assertIn("https://github.com/hamdiRH/Repodeck/releases/latest/download/update.json", go)
        self.assertIn('"https://github.com/hamdiRH/Repodeck/releases/download/"', go)


if __name__ == "__main__":
    unittest.main()
