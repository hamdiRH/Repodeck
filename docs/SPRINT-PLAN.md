# Sprint plan

Rule: 1-week sprints (D-16). Sprint 3 is 2 weeks because it carries CI, installer, portable and the signed updater. Each sprint ends with: staging merged to main after you check the build on Windows. Dates are plans, not promises; a slip moves the next sprint, never the tests.

| Sprint | Dates | Theme | Exit check (you on Windows) |
|---|---|---|---|
| 2 | 30 Nov to 6 Dec 2026 | Backlog and docs | You read and approve the docs; patch 0001 (docs + repo skeleton) merged to staging |
| 3 | 7 to 20 Dec | Foundation and CI | Setup and Portable install; Build ID shows; update from 0.2.0 to 0.2.1 works |
| 4 | 21 to 27 Dec | Core features | Add 2 accounts, scan, clone, right account on push |
| 5 | 28 Dec to 3 Jan 2027 | Git workspace | Commit, push, pull, undo, conflict on a real repo |
| 6 | 4 to 10 Jan | Dashboard and extras | Tray, toasts, Welcome, Settings, French and Arabic |
| 7 | 11 to 17 Jan | Hardening | Full Windows test pass, data-loss review done |
| Buffer | 18 to 31 Jan | Fixes from your tests | 1.0 release candidate |
| 1.0 | target 31 Jan 2027 | Release | Staging merged to main, tag v1.0.0 |

## Patches per sprint
Each task is one patch numbered `NNNN-sprint-task.patch` (for example `0001-s2-docs-skeleton.patch`). Sprint 3 will have about 9 patches, others 5 to 8. You apply them in order.

## Definition of done (every task)
1. Code and tests in the same patch. 2. Unit and e2e tests pass on Windows CI. 3. Changelog line and version bump. 4. Docs updated if behaviour changed. 5. Progress page updated.
