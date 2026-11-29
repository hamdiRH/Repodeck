# Repodeck backlog (1.0)

Format: ID, story, acceptance tests (AT). A story is done only when its unit tests and (for screens) its Playwright e2e test pass on Windows CI. Sizes: S under 1 day, M 1 to 2 days, L 3 to 5 days.

## Sprint 3: Foundation and CI (2 weeks)
- **S3-01 Repo basics (S)** README, LICENSE, .gitattributes (LF in source), CONTRIBUTING with the patch flow. AT: fresh clone builds; CI green on staging.
- **S3-02 CI on Windows (M)** Build, Go tests, UI tests, lint on every pull request. AT: a failing test turns the PR red; artifacts uploaded.
- **S3-03 Version bump and Build ID (M)** Version from one file; CI adds build number and short commit; staging builds tagged. AT: app and installer show `v0.2.0 · build N · abc1234`; bump script refuses a lower version.
- **S3-04 App shell (M)** Tauri window, title bar with Build ID right after the title, sidebar, theme. AT: e2e: Build ID visible, dark and light switch, window controls work.
- **S3-05 Engine behind the new UI (L)** Go engine runs as a local sidecar with a token; UI talks through a typed API. AT: all 37 MVP Go tests pass unchanged; API contract test; no route works without the token.
- **S3-06 Setup installer (M)** Per-user installer built by CI, shortcuts, uninstall. AT: silent install and uninstall on CI; app starts after install.
- **S3-07 Portable build (M)** One file, data in `Repodeck-data` next to it. AT: runs from a temp folder; writes nothing outside it.
- **S3-08 Signed auto-update (L)** Check GitHub Releases at start and every 6 h, verify signature, apply for Setup and Portable, keep the old file one run. AT: CI update test from a fake old version to a new one for both types; a bad signature is refused and deleted.
- **S3-09 Test harness (M)** Unit, Playwright e2e, Windows CI run, test report in the PR. AT: sample test of each kind passes; report is attached.

## Sprint 4: Core features
- **S4-01 Accounts list and add flow (L)** The 4-step add-account dialog, all four sign-in methods, colour, identity. AT: e2e for each step; token never written to Repodeck files.
- **S4-02 Default account and switch (M)** AT: switching changes Git config and gh login; undo restores.
- **S4-03 Account health check (M)** Token expiry, key test, GCM present. AT: expired token shows the Accounts warning and a bell notification.
- **S4-04 Scan folders (M)** Read only, depth setting, progress, new-project count. AT: never changes a repo; 100-project fixture under 5 s.
- **S4-05 Projects list (M)** Status, search, filters, tags, collections, favourites. AT: e2e filter and search; list refresh under 1 s cached.
- **S4-06 Clone (M)** URL or from account lists, picks the account by owner rule. AT: private repo clones with the right account.
- **S4-07 Per-project account rule (S)** AT: pushing from a project uses its rule; mismatch shows the "wrong account" fix.

## Sprint 5: Git workspace
- **S5-01 Graph (L)** Lanes, branch labels, selection, virtual scroll. AT: 10 000-commit fixture scrolls smoothly; e2e selecting a commit shows details.
- **S5-02 Staging and commit (M)** Only ticked files; secrets and large-file confirmation. AT: unticked files never committed; secret fixture triggers warning.
- **S5-03 Branches and stash (M)** AT: all branch operations; no stash during merge or rebase.
- **S5-04 Push, pull, fetch all (M)** Safety rules 1 to 3. AT: diverged pull offers merge or rebase and never force pushes.
- **S5-05 Undo and discard (M)** AT: one-step undo refused when anything changed; backup ref created before risky actions.
- **S5-06 Conflicts screen (M)** AT: "Conflicts" appears only when files are conflicted; keep mine, keep theirs, mark resolved.
- **S5-07 Console and apply patch (S)** AT: console shows the "rules do not apply here" notice.

## Sprint 6: Dashboard and extras
- **S6-01 Dashboard (M)** Activity, behind or dirty list, accounts overview.
- **S6-02 System health (S)** Git, gh, GCM versions with fix links.
- **S6-03 Tray and toasts (M)** Account submenu, sync all, update item, toasts without private data.
- **S6-04 Notification panel (S)** Read and unread, clear.
- **S6-05 Welcome first run (M)** Detect Git, gh, GCM; start with Windows option.
- **S6-06 Settings (M)** AT: every setting persists and applies without restart where possible.
- **S6-07 Error and empty states (M)** AT: each of the 9 designed states reachable in e2e.
- **S6-08 French and Arabic (M)** AT: no missing key in CI check; RTL layout does not overlap in a screenshot test.

## Sprint 7: Hardening and 1.0
- **S7-01 Windows test pass (L)** Full manual checklist on a clean Windows 11 PC, all bugs fixed or listed.
- **S7-02 Speed pass (M)** Meet the quality bars in the spec.
- **S7-03 Security and data-loss review (M)** Independent review of every Git write path (the MVP found serious bugs every time).
- **S7-04 Release 1.0 (S)** Changelog, release notes, decision on the Windows certificate, merge staging to main.

## Sprint 2 (this sprint)
S2-01 spec, S2-02 backlog, S2-03 ADRs, S2-04 sprint plan, S2-05 release policy, S2-06 test plan.
