#!/bin/bash
# Browser scenarios on a throwaway demo project. Linux, Python Playwright with Chromium.
# Usage: bash tests-ui/run.sh [ui6.py ui7.py ...]     (no argument: all of them)
here=$(cd "$(dirname "$0")" && pwd); cd "$here/.."
unset GIT_CONFIG_COUNT
[ $# -eq 0 ] && set -- ui6.py ui7.py ui8.py ui9.py
for s in "$@"; do
  D=$(mktemp -d); bash "$here/demo.sh" "$D" >/dev/null 2>&1; go build -o "$D/app" . || exit 1
  HOME=$D XDG_CONFIG_HOME=$D/.c GIT_CONFIG_NOSYSTEM=1 "$D/app" > "$D/url" & P=$!; sleep 1
  echo "== $s"; timeout 110 python3 "$here/$s" "$(grep http "$D/url")" "$D" 2>&1 | tail -45
  kill $P 2>/dev/null; wait $P 2>/dev/null
done
