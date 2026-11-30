# Changelog

## 0.2.0 (in progress)
- docs: product spec, backlog, decision records, sprint plan, release policy, test plan
- docs: design tokens v1
- ci: repository checks (version file, changelog, required files)
- chore: MIT licence
- feat(engine): MVP Go engine moved into engine/ unchanged, with its 37 tests
- ci: Go vet, tests and Windows build for the engine
- fix: stop tracking Python cache files
- feat(build): Build ID `v0.2.0 · build N · sha` (staging builds add `· staging`, local builds show `· dev`), set by CI into the exe and shown in About
- feat(scripts): version.py to bump, set, show, make the Build ID and the Go flags; refuses a lower version
- feat(ui): new app shell in ui/ (React + TypeScript): title bar with the Build ID right after the title, sidebar with the 7 pages, dark and light theme, placeholder pages
- feat(ui): design tokens generated from docs/design/tokens.json into tokens.css, with a drift check
- test(ui): unit tests (Build ID, theme, navigation, tokens, contrast) and 10 Playwright e2e tests; UI job in CI
- test: version tool tests, Build ID tests in Go, VERSION must match the engine default
