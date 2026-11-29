# Handoff: GitHub Account Manager (written 2026-11-28, build v0.1.0 beta)

Read this first, then `docs/PLAN.md` and `docs/CHECKLIST.md`.

## 1. The user
- Writes short, casual, non-native English. Answer in simple, clear English. Timezone Africa/Tunis.
- Has many GitHub accounts on one Windows 11 PC.
- Has given large tasks ("do all the planning work, i approve them") and expects each new feature to be tested.
- Likes GitKraken and GitLens as references.

## 2. Original request and history
"Build a GitHub account manager: simple interface that lists all GitHub projects on my Windows, add profiles, switch the default and per-project account, as a .exe."

| Step | What the user asked | Result |
|---|---|---|
| v1 to v4 | accounts, avatars, theme, gh CLI, tabs, rules, clone, tray, status, export, French/Arabic | done; v2 confirmed working by the user |
| v5.0 | project drawer: graph, commit, push/pull | done |
| 0.0.5 | renumber as pre-beta; explain Git errors; GitKraken-like graph; branch right-click; terminal in drawer | done; terminal is a command console |
| 0.0.6 | discard, undo last action, apply .patch, then a planning .md | done |
| 0.1.0 | do the whole plan, make it faster, test everything | delivered 2026-11-28 |

**Current state:** 0.1.0 was just delivered. The user has **not** reported any test result for it yet.

## 3. Get working again
The new chat does not have the old workspace. Ask the user to attach `source.zip`, then extract it into an empty folder.

    unset GIT_CONFIG_COUNT          # needed in Claude's cloud sandbox, it rewrites remotes
    gofmt -l . ; go vet ./... ; GOOS=windows go vet ./... ; go test -count=1 ./...
    bash tests-ui/run.sh            # browser scenarios (Playwright)
    GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H=windowsgui -s -w" -o GitHubAccountManager.exe .
    zip contents: go.mod *.go *.js ui.html drawer.css README.md .gitignore .github docs tests-ui
    (no `zip` command needed: python3 -m zipfile -c source.zip <those>)

Go 1.24, **standard library only** (the cloud session had no package installs). Built with Go 1.24.7, git 2.43. Our code is not in a Git repository.

Version string: `const version` in `main.go`; history text in `about.js`.

## 4. How it works
A local HTTP server on 127.0.0.1 (random port, token in the URL hash, `X-Token` header, Host check). The UI opens in an Edge `--app` window. Native tray icon through syscall. Single instance. Accounts switch through Git config (`credential.https://github.com.username`, `user.name`, `user.email`, `core.sshCommand`, `ghmanager.*`), Git Credential Manager and the gh CLI.

| File | Content |
|---|---|
| `main.go` | server, routes, `action()` (holds the config lock), `slow()` (does not), embedded assets |
| `core.go`, `v2.go`, `v3.go`, `v4.go` | config, profiles, scan; status and warnings; rules and clone; project status, export, tray menu |
| `perf.go` | Git folder read from disk, settings cache, parallel helpers |
| `git.go` | graph/view, commit, fetch/pull/push, `gitAction()` request handling, repo lock |
| `branches.go` | refs, stashes, branch operations |
| `undo.go` | discard, apply patch, snapshots, undo record, overwrite protection |
| `extras.go` | secret warnings, saved copies, patch export, history actions, conflicts, search, report |
| `daily.go` | fetch/pull all, pull request URL, no-reply email, account colours |
| `errors.go` | explained errors and fix buttons (`problemRules`, first match wins) |
| `console.go` | command console |
| `proc_*.go`, `tray_*.go`, `terminal.go` | OS-specific parts |
| `ui.html`, `main.js` | main window |
| `drawer.js`, `more.js`, `drawer.css` | project screen |
| `i18n.js` | French and Arabic |

### To add a feature
- Drawer actions: add an `Op` to `query()` (read only) or `change()` (writes) in `extras.go`. They go through `git-query` / `git-do`, so no new route is needed.
- A new route name must be added to **both** lists in `main.go`.
- Request fields are in `gitRequest` (`git.go`).
- Every new UI or server message needs an entry in `i18n.js`: `"English": ["French","Arabic"]`. The English text is the key; `{0}` patterns match server messages.
- If it can be undone, call `remember()` with an `undoRecord` and handle the kind in `undo()`, plus its label in `UNDO` (`drawer.js`).
- In JavaScript, build DOM with `el()` and `button()`; never `innerHTML`.

## 5. Safety rules promised to the user (keep them)
- Pull is fast-forward only; when diverged the user picks merge or rebase. No autostash.
- Never force push. Remote branch delete uses `--force-with-lease` on the commit the user saw. No hard reset.
- Push only the current branch to the same-named branch. Publish confirms the target.
- Untracked and ignored files are never silently overwritten (switch, merge, rebase, pull, cherry-pick, revert, stash restore, reset).
- Risky actions save a copy under `refs/ghm-backup/` first. Destructive actions ask.
- Commit records only what is ticked. Secrets and very large files need confirmation. Amend only if not pushed.
- An action is refused if branch or operation changed since the view loaded (checked under the repo lock), or the folder is not its own repository root. Fix buttons are only valid for the branch and commit of the problem.
- Undo is one step, refused if anything changed or the commit is on the remote.
- No stash during a merge or rebase. Stashes are identified by commit hash.
- "Conflicts" only when files are really conflicted. "My version" means the user's own work.
- Console commands are not covered by these rules, and the user was told so.

## 6. Traps already hit
- `git --literal-pathspecs stash push -u` leaves untracked files: do not pass the flag to stash.
- Any new Git write must go through `gitIn()`, which clears the settings cache and logs to the console.
- `repoSettings()` keys from Git are lower case in the last part (`pushremote`, `pushdefault`).
- Git silently overwrites **ignored** files: call `keepsUntracked()` / `stashKeepsUntracked()` for anything that writes files from history.
- The repo lock is not reentrant; `gitAction` takes it, inner functions must not.
- Independent review has found serious data-loss bugs **every time** new Git actions were added. Keep doing it.
- Multi-replace patch scripts can fail half way: check what applied.

## 7. Testing state
- 37 Go test functions pass, including `-race`; `go vet` passes for Linux and Windows.
- Browser scenarios `ui6` to `ui9` pass on Linux. They need exact button texts; `ui9` is long and prints results to read by eye (no assertions). `ui6`/`ui8` also only print.
- `tests-ui/bench.py <app>` counts Git processes with 40 ms added each.
- Last speed figures (before -> now): tab switch 2350 -> 1 ms, open project 853 -> 92 ms, commit 1116 -> 321 ms, checkout 1027 -> 494 ms. These are simulated, not Windows.
- Not every button was clicked in the browser.
- **Nothing in 0.1.0 has run on Windows or against real GitHub.** Highest risk: cmd.exe quoting and Stop in the console, start with Windows, drag and drop in Edge, CRLF, case-only renames, tray, the GitHub Actions workflow (never run; its Windows test step may fail because tests use Unix tools such as shell hooks and symlinks).

## 8. What is next
1. User runs `docs/CHECKLIST.md` on Windows and sends **Copy report** text plus screenshots; fix as 0.1.1.
2. Suggested: put the source in a **private** GitHub repository so the workflow builds on Windows. The user has not answered which account or repository, or whether they want this. Do not push without their say.
3. Then pick from "Not done" in `docs/PLAN.md` (real terminal, installer, update check, line staging, blame, side-by-side diff, PR list, clone from list, commit signing, health check, several undo steps, and more).

## 9. Project documents
The claude.ai Project "Github account manager" holds `claude/HANDOFF.md` (this file), `claude/status-and-decisions.md` and `claude/PLAN.md`.

## 10. Message to start the new chat
> Continue the GitHub Account Manager. Read claude/HANDOFF.md in the project, I attached source.zip. Here are my Windows test results: ...
