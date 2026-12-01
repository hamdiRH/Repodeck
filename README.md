# Repodeck

Manage many GitHub accounts on one Windows PC. Lists your Git projects, picks the right account for each one, and gives you a safe Git workspace. No server: everything stays on your computer.

> Status: pre-release (Sprint 3). The app shell, the engine, the Setup installer, the Portable file and signed updates are built. The account and project screens arrive in Sprint 4 and later.

## Install and update
Download from [Releases](https://github.com/hamdiRH/Repodeck/releases). Two files:
- **Setup** (`Repodeck-Setup-...exe`): installs for your Windows user only, no administrator rights, adds a Start menu entry.
- **Portable** (`Repodeck-Portable-...exe`): one file that runs from any folder. Its settings are kept in a `Repodeck-data` folder next to it. Git sign-ins stay in Windows, as for any Git tool.

Windows 10 (22H2) and Windows 11. Both need Microsoft Edge WebView2, which Windows 11 has. Setup installs it if it is missing; Portable shows a link.

Repodeck checks for a new version when it starts and every 24 hours. It tells you in the sidebar and updates only when you click **Update and restart**. Each update is signed with our own key and checked by the app before it is used.

## Licence
MIT. See [LICENSE](LICENSE).

## Code
- [engine/](engine/README.md): the Go engine from the MVP (moved here in Sprint 3).

## Plan and docs
- [Product spec](docs/SPEC.md)
- [Backlog](docs/BACKLOG.md)
- [Decisions (ADR)](docs/ADR.md)
- [Sprint plan](docs/SPRINT-PLAN.md)
- [Release policy](docs/RELEASE-POLICY.md)
- [Test plan](docs/TEST-PLAN.md)
- [Design tokens](docs/design/tokens.json)
- [MVP notes](docs/mvp/HANDOFF.md) (history, safety rules, traps)

## How we work
Every step is one patch file. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [release policy](docs/RELEASE-POLICY.md). Branches: `main` (released) and `staging` (integration).

## Windows SmartScreen
Until version 1.0, the installer is not signed with a Windows certificate, so SmartScreen may warn you. Click **More info**, check the file name, then **Run anyway**. Updates are signed with our own key and checked by the app.
