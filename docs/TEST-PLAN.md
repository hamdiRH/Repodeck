# Test plan

## Layers
| Layer | Tool | Runs | Covers |
|---|---|---|---|
| Go unit and integration | `go test -race` | every PR, Windows CI | Git safety rules, accounts, scan, undo, API tokens |
| UI unit | Vitest | every PR | formatting, state, i18n keys |
| End to end | Playwright against the built UI and a real engine on fixture repos | every PR | every screen flow in the backlog |
| Update test | script with a fake old version and a local release folder | every PR touching update code | Setup and Portable update, bad signature refused |
| Installer test | silent install, start, uninstall on CI | every release build | install paths, shortcuts, uninstall |
| Visual check | Playwright screenshots, dark and light | nightly | layout at 1100x700 and 1440x900 |
| Manual Windows pass | checklist | end of each sprint and S7 | tray, toasts, Credential Manager, real GitHub |

## Rules
- A task is not done with a failing test (ADR-005).
- Every bug fix adds a test that fails before the fix.
- Git write paths get an independent review each sprint (the MVP found data-loss bugs every time).
- Fixtures: small repos built by script (clean, dirty, diverged, conflicted, 10 000 commits, secrets, large file, ignored files, case-only rename, CRLF).
- Windows only items (cmd quoting, drag and drop, start with Windows, tray) are in the manual checklist until they can be automated.

## Sprint exit checklist (you)
1. Install the staging build (Setup, then Portable).
2. Confirm the Build ID matches the patch you applied.
3. Run the sprint's exit check from the sprint plan.
4. Send "Copy report" text and screenshots of anything wrong.
