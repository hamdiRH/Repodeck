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
- feat(app): Tauri 2 desktop window around the UI (no title bar from Windows, our own with working minimise, maximise and close, drag by the title bar), app icon, min size 1100x700
- ci: Windows build of the desktop app with a smoke test; Cargo.lock uploaded as an artifact
- feat(scripts): version.py also keeps Cargo.toml, tauri.conf.json and ui/package.json in step; repo check fails on a mismatch
- feat(engine): `--serve` headless mode with a ready line, token, CORS allow-list, `GET /api/v1/health`; exits when its input closes
- feat(app): the desktop app starts the engine hidden and gives the window its address (`engine_info`)
- feat(ui): typed engine client, Build ID from the engine, engine status in the sidebar
- test: engine API contract tests (Go), engine client unit tests, e2e against the real engine, Rust tests that start and stop the real engine
- feat(installer): Setup installer (NSIS) that installs for the current user with no admin rights, includes the engine, installs WebView2 if missing, languages English, French, Arabic
- ci: builds the Setup installer, names it with the Build ID, and smoke-tests silent install, start, stop and uninstall (informational for now)
- fix(app): start the engine in main() before the window is created, so it does not depend on the web view; REPODECK_STARTUP_LOG writes what happened
- fix(ci): retry the installer build (Tauri's tool download can fail with a hash mismatch), cache the tools; smoke tests wait up to 25 seconds and print what they saw
- test: version tool tests, Build ID tests in Go, VERSION must match the engine default
- feat(portable): Portable app, one file that runs from any folder. The engine is built into it and unpacked to `Repodeck-data/engine` next to the file; settings live in `Repodeck-data` too (falls back to the user folder if the folder is read-only). Git credentials and gh sign-in stay in Windows
- feat(engine): `--data-dir` (or `REPODECK_DATA_DIR`) moves all engine settings to a folder; only valid with `--serve` and an absolute path
- ci: builds `Repodeck-Portable-v<VER>-build<N>-<sha7>.exe`, smoke-tests it (informational) and uploads it

- build: commit package-lock.json and Cargo.lock; CI uses `npm ci` and `cargo test --locked`, so builds use exactly the same versions every time; version.py and the repo check keep the lock files' version in step
