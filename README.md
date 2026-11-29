# Repodeck

Manage many GitHub accounts on one Windows PC. Lists your Git projects, picks the right account for each one, and gives you a safe Git workspace. No server: everything stays on your computer.

> Status: pre-release. This repository holds the plan, the design and the project rules. The app code arrives in Sprint 3.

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
