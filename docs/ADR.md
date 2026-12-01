# Architecture decision records

## ADR-001 Stack: Go engine, React + TypeScript UI, Tauri 2 window
Status: accepted (D-01). Why: the Go engine holds the Git safety rules and 37 tests; Tauri 2 gives a small native window, a tray, and an updater; React + TypeScript gives typed screens that match the design. Risk: the Tauri updater documents installers only. Test in Sprint 3 (S3-08) on Windows CI, with pass criteria: update works for Setup and Portable, bad signature refused. Fallback: our own signed update step for Portable.

## ADR-002 Version number and Build ID
Status: accepted. Version is SemVer in one file (`VERSION`). CI adds the build number and the short commit. Shown right after the app title as `v0.2.0 · build 57 · a1b2c3d`. Staging builds carry an amber tag. Same string in About, installer file name, and release notes.

## ADR-003 Update method
Status: accepted. The app reads a signed manifest from GitHub Releases (Stable = latest release, Staging = latest pre-release). One manifest lists both Setup and Portable assets with SHA-256 and signature. Update signing key: our own; private key is a CI secret; public key is built into the app. Windows code signing is separate and decided before 1.0 (D-05).

Implementation (patch 0012, D-27): the manifest is `update.json` = `{payload, signature}` where payload is the signed JSON (schema, version, notes, publishedAt, assets setup and portable with name, url, sha256, size) and the signature is Ed25519 over `repodeck-update-v1\n` + payload. The app reads `releases/latest/download/update.json` (no API limits). Only releases from main are published, by the manual Release workflow. The engine does check and download (`update-check`, `update-download` API calls, token protected, never an address from the caller); installing is the app's job (patch 0013): the window command `install_update` accepts only a file named like our update files inside an `updates` folder; Setup runs it with `/S /R /UPDATE` and closes, Portable moves itself to `.old`, puts the new file in its place, starts it and closes. The full About and Update screen comes with the Settings screen. Check at start and every 24 hours; nothing installs without a click.

## ADR-004 Patch workflow
Status: accepted (D-04). Each step is one patch file made with `git format-patch --stdout`. The user applies it on a new branch from staging (`git am`), pushes, opens a pull request into staging, merges. After each sprint, staging is merged to main. Each patch contains its commits, changelog line, version bump and tests.

## ADR-005 Test rule
Status: accepted (D-06). Every task ships with tests. Unit tests for the Go engine and UI logic; Playwright e2e for every screen flow; everything runs on Windows CI. A task is not closed with a failing test.

## ADR-006 Engine and UI talk over a local token-protected API
Status: accepted. The engine listens on 127.0.0.1 with a random port. Every request needs a per-launch token and a Host check (same as the MVP). The UI never runs Git directly.

Contract (patch 0006): `repodeck-engine --serve` runs with no window or tray and prints one JSON line `{"event":"ready","port":N,"token":"...","version":"...","buildId":"..."}`. It exits when its input closes (the app ended). The app asks for the address through the Tauri command `engine_info`. Calls are `POST /api/<action>` with `X-Token`; `GET /api/v1/health` needs no token. Browser pages may call only from the origins `tauri://localhost`, `http(s)://tauri.localhost` and any `--allow-origin` given; everything else gets 403.

## ADR-007 Storage
Status: accepted. Settings and project metadata stay in JSON files in the user data folder (or `Repodeck-data` for Portable). SQLite is after 1.0 (D-02). Tokens are never stored by Repodeck.

## ADR-008 Install type
Status: accepted (D-15). Implementation (patch 0008): Tauri's NSIS bundler with `installMode: currentUser` (installs to %LOCALAPPDATA%\Repodeck), the engine as a resource next to repodeck.exe, WebView2 bootstrapper embedded. Settings in the user data folder are kept on uninstall. Setup installs per user, no admin. Portable keeps data next to the file by default.
