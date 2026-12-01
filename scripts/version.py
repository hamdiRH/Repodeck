#!/usr/bin/env python3
"""Version tools. Standard library only.

  version.py show
  version.py bump major|minor|patch     raise VERSION, update engine default, open a changelog section
  version.py set X.Y.Z                  refuses a version that is not higher
  version.py build-id --build N --commit SHA --channel dev|staging|stable
  version.py ldflags --build N --commit SHA --channel staging   prints Go -X flags
"""
import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEMVER = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")


def parse(v: str) -> tuple[int, int, int]:
    m = SEMVER.match(v)
    if not m:
        raise ValueError(f"not a plain X.Y.Z version: {v!r}")
    return int(m[1]), int(m[2]), int(m[3])


def read_version(root: Path = ROOT) -> str:
    return (root / "VERSION").read_text(encoding="utf-8").strip()


def bumped(v: str, part: str) -> str:
    a, b, c = parse(v)
    if part == "major":
        return f"{a + 1}.0.0"
    if part == "minor":
        return f"{a}.{b + 1}.0"
    if part == "patch":
        return f"{a}.{b}.{c + 1}"
    raise ValueError(f"unknown part: {part}")


def write_version(new: str, root: Path = ROOT) -> None:
    old = read_version(root)
    if parse(new) <= parse(old):
        raise ValueError(f"{new} is not higher than {old}")
    (root / "VERSION").write_text(new + "\n", encoding="utf-8")
    go = root / "engine" / "buildinfo.go"
    if go.is_file():
        text = go.read_text(encoding="utf-8")
        text, n = re.subn(r'(version\s*=\s*)"[^"]*"', rf'\1"{new}"', text, count=1)
        if n != 1:
            raise ValueError("could not find the version default in engine/buildinfo.go")
        go.write_text(text, encoding="utf-8")
    cargo = root / "src-tauri" / "Cargo.toml"
    if cargo.is_file():
        text = cargo.read_text(encoding="utf-8")
        text, n = re.subn(r'(?m)^(version\s*=\s*)"[^"]*"', rf'\1"{new}"', text, count=1)
        if n != 1:
            raise ValueError("could not find the version in src-tauri/Cargo.toml")
        cargo.write_text(text, encoding="utf-8")
    conf = root / "src-tauri" / "tauri.conf.json"
    if conf.is_file():
        text = conf.read_text(encoding="utf-8")
        text, n = re.subn(r'("version"\s*:\s*)"[^"]*"', rf'\1"{new}"', text, count=1)
        if n != 1:
            raise ValueError("could not find the version in src-tauri/tauri.conf.json")
        conf.write_text(text, encoding="utf-8")
    pkg = root / "ui" / "package.json"
    if pkg.is_file():
        text = pkg.read_text(encoding="utf-8")
        text, n = re.subn(r'("version"\s*:\s*)"[^"]*"', rf'\1"{new}"', text, count=1)
        if n != 1:
            raise ValueError("could not find the version in ui/package.json")
        pkg.write_text(text, encoding="utf-8")
    lock = root / "ui" / "package-lock.json"
    if lock.is_file():
        text = lock.read_text(encoding="utf-8")
        # the version appears twice: at the top and in packages[""], right after the package name
        text, n = re.subn(r'("name"\s*:\s*"repodeck-ui",\s*"version"\s*:\s*)"[^"]*"', rf'\1"{new}"', text)
        if n != 2:
            raise ValueError("could not find the version twice in ui/package-lock.json")
        lock.write_text(text, encoding="utf-8")
    clock = root / "src-tauri" / "Cargo.lock"
    if clock.is_file():
        text = clock.read_text(encoding="utf-8")
        text, n = re.subn(r'(name = "repodeck"\nversion = )"[^"]*"', rf'\1"{new}"', text)
        if n != 1:
            raise ValueError("could not find the repodeck entry in src-tauri/Cargo.lock")
        clock.write_text(text, encoding="utf-8")
    log = root / "CHANGELOG.md"
    if log.is_file():
        text = log.read_text(encoding="utf-8")
        if f"## {new}" not in text:
            head = "# Changelog\n\n"
            text = head + f"## {new} (in progress)\n- \n\n" + text[len(head):] if text.startswith(head) else text
            log.write_text(text, encoding="utf-8")


def build_id(version: str, build: str, commit: str, channel: str) -> str:
    if not build or build == "0" or not commit or commit == "dev":
        return f"v{version} · dev"
    out = f"v{version} · build {build} · {commit[:7]}"
    return out + " · staging" if channel == "staging" else out


def main(argv: list[str]) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("show")
    b = sub.add_parser("bump")
    b.add_argument("part", choices=["major", "minor", "patch"])
    s = sub.add_parser("set")
    s.add_argument("version")
    for name in ("build-id", "ldflags"):
        x = sub.add_parser(name)
        x.add_argument("--build", default="0")
        x.add_argument("--commit", default="dev")
        x.add_argument("--channel", default="dev", choices=["dev", "staging", "stable"])
    a = ap.parse_args(argv)
    try:
        if a.cmd == "show":
            print(read_version())
        elif a.cmd == "bump":
            new = bumped(read_version(), a.part)
            write_version(new)
            print(new)
        elif a.cmd == "set":
            parse(a.version)
            write_version(a.version)
            print(a.version)
        elif a.cmd == "build-id":
            print(build_id(read_version(), a.build, a.commit, a.channel))
        else:
            v = read_version()
            print(f"-X main.version={v} -X main.buildNumber={a.build} -X main.buildCommit={a.commit[:7]} -X main.channel={a.channel}")
    except ValueError as e:
        print("ERROR", e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
