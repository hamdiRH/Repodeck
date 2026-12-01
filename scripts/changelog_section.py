#!/usr/bin/env python3
"""Prints the CHANGELOG.md section of one version (the lines under "## <version>"), for the release notes.
Usage: python scripts/changelog_section.py 0.3.0 [path/to/CHANGELOG.md]"""
import re
import sys
from pathlib import Path


def section(text: str, version: str) -> str:
    lines = text.splitlines()
    start = None
    for i, line in enumerate(lines):
        if re.match(rf"^## {re.escape(version)}(\s|$)", line):
            start = i + 1
            break
    if start is None:
        raise ValueError(f"CHANGELOG.md has no section for {version}")
    end = len(lines)
    for j in range(start, len(lines)):
        if lines[j].startswith("## "):
            end = j
            break
    body = "\n".join(lines[start:end]).strip()
    if not body or body == "-":
        raise ValueError(f"the {version} section of CHANGELOG.md is empty")
    return body + "\n"


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("usage: changelog_section.py VERSION [CHANGELOG.md]")
    path = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parent.parent / "CHANGELOG.md"
    try:
        sys.stdout.write(section(path.read_text(encoding="utf-8"), sys.argv[1]))
    except ValueError as e:
        sys.exit(str(e))
