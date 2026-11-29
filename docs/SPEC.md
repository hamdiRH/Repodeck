# Repodeck 1.0 product spec

Status: draft 1, 2026-11-29. Approved inputs: decisions D-01 to D-16.

## 1. What Repodeck is
A Windows app that manages many GitHub accounts on one PC. It lists every Git project on disk, picks the right account for each project, and gives a safe Git workspace (graph, commit, push, pull, undo). It has no server. It only talks to Git, the GitHub CLI and GitHub itself.

## 2. Who it is for
A developer with 2 or more GitHub accounts (personal, work, clients) who is tired of pushing with the wrong account.

## 3. In scope for 1.0
| Area | What ships |
|---|---|
| Accounts | Add (GitHub CLI, browser code, token, SSH key), colour, commit identity, no-reply email, default account, switch, remove. Health check (token expiry, key works). |
| Projects | Scan folders (read only), clone (URL or from your account lists), list with status, search, tags, collections, favourites, per-project account rule, export. |
| Workspace | Commit graph, stage and commit (only what is ticked), branches, stash, push, pull (fast-forward only), fetch all, undo one step, discard, apply patch, conflicts screen, command console, secrets warning. |
| Dashboard | Activity, projects behind or dirty, system health (Git, gh, Credential Manager), accounts overview. |
| Shell | Title bar with version and Build ID, sidebar, tray menu, Windows toasts, notification panel, first-run Welcome, dark and light theme. |
| Update | Auto-update from GitHub Releases for Setup and Portable, signed with our update key, Stable and Staging channels. |
| Install | Setup (per user, no admin) and Portable (data next to the file). |
| Languages | English, French, Arabic (UI strings; RTL mockup not drawn but RTL layout must work). |

## 4. Out of 1.0 (after)
Extensions page and SQLite storage, pull request list, issues, blame, side-by-side and image diff, commit signing, release notes tool. Windows code-signing certificate is decided before 1.0 ships.

## 5. Safety rules (kept from the MVP, must stay true)
1. Pull is fast-forward only. When diverged, the user chooses merge or rebase. No autostash.
2. Never force push. Remote branch delete uses force-with-lease on the commit the user saw. No hard reset.
3. Push only the current branch to the same-named branch. Publish confirms the target.
4. Untracked and ignored files are never silently overwritten.
5. Risky actions save a copy under refs/ghm-backup first. Destructive actions ask.
6. Commit records only what is ticked. Secrets and very large files need confirmation. Amend only if not pushed.
7. An action is refused if the branch or operation changed since the view loaded.
8. Undo is one step, refused if anything changed or the commit is on the remote.
9. No stash during a merge or rebase.
10. Console commands are not covered by these rules, and the UI says so.
11. Repodeck never stores tokens in its own files. They stay in Git Credential Manager or gh.

## 6. Quality bars
- Start to usable window: under 2 s on a normal PC with 50 projects.
- Project list refresh with 100 projects: under 1 s (cached), full scan shows progress.
- Every screen works at 1100x700 and in dark and light.
- Keyboard: every action reachable, visible focus, text contrast 4.5:1 (tokens already checked).
- No network call except GitHub, Git remotes, and GitHub Releases.

## 7. Success test for 1.0
On a clean Windows 11 PC: install Setup, add 2 accounts, scan, clone, commit, push with the right account, receive an update to the next version, restart, and everything still works. Same with Portable.
