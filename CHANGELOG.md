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
- test: version tool tests, Build ID tests in Go, VERSION must match the engine default
