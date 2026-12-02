"""Runs the real "find the CI run" step of the Release workflow with a fake `gh` command.
Skipped on Windows (the workflow runs on Linux) and where bash or jq is missing."""
import json
import os
import re
import shutil
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REL = (ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")


def step_script() -> str:
    m = re.search(r"- name: Find the CI run[^\n]*\n(?:        .*\n)*?        run: \|\n((?:          .*\n|\n)+)", REL)
    assert m, "step not found"
    return "\n".join(line[10:] for line in m.group(1).splitlines()) + "\n"


FAKE_GH = """#!/usr/bin/env bash
# a tiny stand-in for the GitHub CLI: answers from the RUNS json file
case "$1 $2" in
  "run list")
    if [[ "$*" == *databaseId* ]]; then jq -r '[.[] | select(.branch=="main" and .conclusion=="success")][0].id // empty' "$RUNS"; else echo "(list of green runs on main)"; fi ;;
  "run view") jq -c --argjson id "$3" '.[] | select(.id==$id) | {conclusion, headBranch: .branch, headSha: .sha, workflowName: .workflow}' "$RUNS" ;;
  *) echo "unexpected gh call: $*" >&2; exit 2 ;;
esac
"""

RUNS = [
    {"id": 300, "branch": "staging", "conclusion": "success", "sha": "s" * 40, "workflow": "CI"},
    {"id": 200, "branch": "main", "conclusion": "failure", "sha": "f" * 40, "workflow": "CI"},
    {"id": 100, "branch": "main", "conclusion": "success", "sha": "a" * 40, "workflow": "CI"},
]


@unittest.skipIf(os.name == "nt", "the Release workflow runs on Linux")
@unittest.skipUnless(shutil.which("bash") and shutil.which("jq"), "needs bash and jq")
class RunPicker(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="picker-"))
        gh = self.dir / "gh"
        gh.write_text(FAKE_GH, encoding="utf-8")
        gh.chmod(gh.stat().st_mode | stat.S_IEXEC)
        (self.dir / "runs.json").write_text(json.dumps(RUNS), encoding="utf-8")

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def run_step(self, run_id):
        out = self.dir / "output"
        out.write_text("", encoding="utf-8")
        env = dict(os.environ, PATH=f"{self.dir}{os.pathsep}{os.environ['PATH']}", RUNS=str(self.dir / "runs.json"),
                   GITHUB_OUTPUT=str(out), GITHUB_REPOSITORY="hamdiRH/Repodeck", RUN_ID_INPUT=run_id)
        r = subprocess.run(["bash", "-e", "-o", "pipefail", "-c", step_script()], env=env, capture_output=True, text=True)
        return r, out.read_text(encoding="utf-8")

    def test_an_empty_run_id_picks_the_latest_green_run_on_main(self):
        r, out = self.run_step("")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("run_id=100", out)
        self.assertIn("sha=" + "a" * 40, out)

    def test_spaces_around_a_pasted_id_are_ignored(self):
        r, out = self.run_step("  100 \n")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("run_id=100", out)

    def test_a_staging_run_is_refused_with_a_helpful_message(self):
        r, out = self.run_step("300")
        self.assertNotEqual(r.returncode, 0)
        text = r.stdout + r.stderr
        self.assertIn("Releases come from main only", text)
        self.assertIn("Leave the run ID empty", text)
        self.assertIn("(list of green runs on main)", text)
        self.assertEqual(out, "")

    def test_a_run_that_is_not_green_is_refused(self):
        r, _ = self.run_step("200")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("not green", r.stdout + r.stderr)


if __name__ == "__main__":
    unittest.main()
