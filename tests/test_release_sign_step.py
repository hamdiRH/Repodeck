"""Runs the real "Sign and check update.json" step of the Release workflow on a fake CI download.
It runs on Linux and macOS, where the Release workflow runs (ubuntu). On Windows "bash" is often the WSL stub with no
Linux installed, so it is skipped there; it also skips when Go is missing.
This is the test that would have caught a path that only worked from the wrong folder."""
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REL = (ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")


def step_script() -> str:
    m = re.search(r"- name: Sign and check update\.json\n(?:        .*\n)*?        run: \|\n((?:          .*\n|\n)+)", REL)
    assert m, "step not found"
    return "\n".join(line[10:] for line in m.group(1).splitlines()) + "\n"


@unittest.skipIf(os.name == "nt", "the Release workflow runs on Linux; Windows bash may be the WSL stub")
@unittest.skipUnless(shutil.which("bash") and shutil.which("go"), "needs bash and Go")
class SignStep(unittest.TestCase):
    def setUp(self):
        self.ws = Path(tempfile.mkdtemp(prefix="release-step-"))
        for name in ("engine", "scripts"):
            shutil.copytree(ROOT / name, self.ws / name, ignore=shutil.ignore_patterns("__pycache__", "*.exe"))
        for name in ("VERSION", "CHANGELOG.md"):
            shutil.copy(ROOT / name, self.ws / name)
        self.ver = (ROOT / "VERSION").read_text(encoding="utf-8").strip()

    def tearDown(self):
        shutil.rmtree(self.ws, ignore_errors=True)

    def keygen(self):
        out = subprocess.run(["go", "run", "./cmd/updatesign", "keygen"], cwd=self.ws / "engine", capture_output=True, text=True, check=True).stdout
        return dict(line.split("=", 1) for line in out.strip().splitlines())

    def fake_download(self, setups=1, portables=1):
        for kind, n in (("Setup", setups), ("Portable", portables)):
            for i in range(n):
                d = self.ws / "dl" / f"repodeck-{kind.lower()}-{7 + i}"
                d.mkdir(parents=True, exist_ok=True)
                (d / f"Repodeck-{kind}-v{self.ver}-build{7 + i}-abcdef{i}.exe").write_bytes(f"{kind} bytes {i}".encode())

    def run_step(self, key, pub):
        (self.ws / "engine" / "update-pubkey.txt").write_text(pub + "\n", encoding="utf-8")
        env_file = self.ws / "github_env"
        env = dict(os.environ, UPDATE_SIGNING_KEY=key, GITHUB_ENV=str(env_file), GITHUB_REPOSITORY="hamdiRH/Repodeck", PYTHONUTF8="1")
        script = shutil.which("python3") and "python() { python3 \"$@\"; }\n" or ""
        return subprocess.run(["bash", "-e", "-o", "pipefail", "-c", script + step_script()], cwd=self.ws, env=env, capture_output=True, text=True)

    def test_a_good_download_gives_a_manifest_the_app_key_accepts(self):
        k = self.keygen()
        self.fake_download()
        r = self.run_step(k["PRIVATE"], k["PUBLIC"])
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("is signed with the key that is built into the app", r.stdout)
        self.assertTrue((self.ws / "out" / "update.json").is_file())
        self.assertIn(f"VER={self.ver}", (self.ws / "github_env").read_text(encoding="utf-8"))

    def test_a_key_that_does_not_match_the_app_stops_the_release(self):
        k, other = self.keygen(), self.keygen()
        self.fake_download()
        r = self.run_step(k["PRIVATE"], other["PUBLIC"])
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("does not match", r.stdout + r.stderr)

    def test_missing_or_duplicate_files_give_a_clear_message(self):
        k = self.keygen()
        self.fake_download(setups=0)
        r = self.run_step(k["PRIVATE"], k["PUBLIC"])
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("Expected exactly one Setup file", r.stdout + r.stderr)
        shutil.rmtree(self.ws / "dl")
        shutil.rmtree(self.ws / "out", ignore_errors=True)
        self.fake_download(portables=2)
        r = self.run_step(k["PRIVATE"], k["PUBLIC"])
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("Expected exactly one Portable file", r.stdout + r.stderr)


if __name__ == "__main__":
    unittest.main()
