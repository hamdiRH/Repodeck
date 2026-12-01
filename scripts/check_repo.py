#!/usr/bin/env python3
"""Repository checks run by CI. Exit code 0 = ok. Standard library only."""
import json
import re
import sys
from pathlib import Path

SEMVER = re.compile(r"^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$")
REQUIRED = ["LICENSE", "README.md", "CONTRIBUTING.md", "CHANGELOG.md", "VERSION", ".gitattributes",
            "docs/SPEC.md", "docs/BACKLOG.md", "docs/ADR.md", "docs/SPRINT-PLAN.md",
            "docs/RELEASE-POLICY.md", "scripts/version.py", "src-tauri/Cargo.toml", "src-tauri/tauri.bundle.conf.json", "scripts/installer-smoke.ps1", "scripts/app-smoke.ps1", "scripts/portable-smoke.ps1", "scripts/changelog_section.py", "docs/RELEASE-REHEARSAL.md", "src-tauri/src/updater.rs", "ui/src/api/update.ts", "ui/src/useUpdate.ts", "ui/src/components/UpdateCard.tsx", ".github/workflows/release.yml", "engine/update-pubkey.txt", "engine/internal/update/update.go", "engine/cmd/updatesign/main.go", "src-tauri/src/engine.rs", "engine/serve.go", "src-tauri/tauri.conf.json", "src-tauri/icons/icon.ico", "ui/package.json", "ui/package-lock.json", "src-tauri/Cargo.lock", "ui/src/tokens.css", "engine/buildinfo.go", "docs/TEST-PLAN.md", "docs/design/tokens.json"]
LINK = re.compile(r"\]\(([^)#:]+)(#[^)]*)?\)")


def check(root: Path) -> list[str]:
    errors: list[str] = []
    for name in REQUIRED:
        if not (root / name).is_file():
            errors.append(f"missing file: {name}")
    vfile = root / "VERSION"
    version = vfile.read_text(encoding="utf-8").strip() if vfile.is_file() else ""
    if not SEMVER.match(version):
        errors.append(f"VERSION is not SemVer: {version!r}")
    log = root / "CHANGELOG.md"
    if log.is_file() and version and f"## {version}" not in log.read_text(encoding="utf-8"):
        errors.append(f"CHANGELOG.md has no section for {version}")
    go = root / "engine" / "buildinfo.go"
    if go.is_file() and version:
        m = re.search(r'version\s*=\s*"([^"]*)"', go.read_text(encoding="utf-8"))
        if not m or m.group(1) != version:
            errors.append(f"engine/buildinfo.go version {m.group(1) if m else None!r} differs from VERSION {version!r}")
    for rel, pattern in (("src-tauri/Cargo.toml", r'(?m)^version\s*=\s*"([^"]*)"'),
                         ("src-tauri/tauri.conf.json", r'"version"\s*:\s*"([^"]*)"'),
                         ("ui/package.json", r'"version"\s*:\s*"([^"]*)"'),
                         ("ui/package-lock.json", r'"name"\s*:\s*"repodeck-ui",\s*"version"\s*:\s*"([^"]*)"'),
                         ("src-tauri/Cargo.lock", r'name = "repodeck"\nversion = "([^"]*)"')):
        f = root / rel
        if f.is_file() and version:
            m = re.search(pattern, f.read_text(encoding="utf-8"))
            if not m or m.group(1) != version:
                errors.append(f"{rel} version {m.group(1) if m else None!r} differs from VERSION {version!r}")
    tok = root / "docs/design/tokens.json"
    if tok.is_file():
        try:
            json.loads(tok.read_text(encoding="utf-8"))
        except ValueError as e:
            errors.append(f"tokens.json is not valid JSON: {e}")
    for md in [root / "README.md", root / "CONTRIBUTING.md", *sorted((root / "docs").glob("*.md"))]:
        if not md.is_file():
            continue
        for m in LINK.finditer(md.read_text(encoding="utf-8")):
            target = m.group(1)
            if target.startswith(("http", "mailto")):
                continue
            if not (md.parent / target).exists():
                errors.append(f"{md.relative_to(root)}: broken link {target}")
    return errors


if __name__ == "__main__":
    base = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
    problems = check(base)
    for p in problems:
        print("ERROR", p)
    print("repo checks:", "FAILED" if problems else "ok")
    sys.exit(1 if problems else 0)
