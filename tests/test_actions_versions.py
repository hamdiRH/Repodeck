import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# First major version of each action that runs on Node 24 (older ones run on Node 20, which GitHub is removing).
NODE24 = {
    "actions/checkout": 5,
    "actions/setup-python": 6,
    "actions/setup-go": 6,
    "actions/setup-node": 6,
    "actions/upload-artifact": 6,
    "actions/download-artifact": 6,
    "actions/cache": 5,
}


class ActionVersions(unittest.TestCase):
    def test_every_workflow_action_runs_on_node_24(self):
        seen = 0
        for wf in sorted((ROOT / ".github/workflows").glob("*.yml")):
            for m in re.finditer(r"uses:\s*([\w.-]+/[\w.-]+)@v(\d+)", wf.read_text(encoding="utf-8")):
                action, major = m.group(1), int(m.group(2))
                if action in NODE24:
                    seen += 1
                    self.assertGreaterEqual(major, NODE24[action], f"{wf.name}: {action}@v{major} runs on Node 20, use v{NODE24[action]} or newer")
        self.assertGreater(seen, 10, "the check found almost no actions, the pattern is probably wrong")

    def test_no_action_is_pinned_to_a_branch(self):
        for wf in (ROOT / ".github/workflows").glob("*.yml"):
            self.assertNotRegex(wf.read_text(encoding="utf-8"), r"uses:\s*[\w.-]+/[\w.-]+@(main|master)\b", wf.name)


if __name__ == "__main__":
    unittest.main()
