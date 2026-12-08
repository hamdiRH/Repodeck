# Changelog

## 0.3.0 (in progress)
- feat(ui): left column sections (board: Workspace v2, patch 0038; S5-13). Local, Remote, Stashes, Tags and a new Pull requests section, each with a count and a header that folds it (remembered; the filter box still shows matches inside a folded section). One click on a branch, remote branch, tag or pull request finds its commit in the history; if it is further back than the loaded history the column says so. Double click on a branch switches to it (not the one you are on, not during a merge or rebase); double click on a pull request opens its page on GitHub, and there is an Open button too. Differences on purpose: the board has no pull request list from GitHub, so the list needs the GitHub CLI signed in with the project's account and says so when it is missing; the tags and remote headers stay hidden when empty
- feat(engine): git-query pulls lists open pull requests through gh with the project's account (token stays in memory, never stored); open app pull opens only a pull request page of the project's own repository
- test: folding, jump rules, switch rules, pull request reading and filter (unit); folding and memory, counts, filter in a folded section, jump for branch, remote and tag, far commit, double click, pull list, open, missing gh, no request while folded (e2e); list notes, parsing and the own-repository check for opening (Go)
- feat(ui): the commit graph looks like the board (Workspace v2, patch 0037; S5-12). Each commit dot is the author's GitHub profile picture (read from the noreply address), or a coloured letter when there is none. Branch and tag labels now sit in their own column at the left of the graph, one label per branch: a branch that is on this computer and on GitHub is ONE label (no separate origin/x label), with icons for checked out, this computer and GitHub. The author column is gone; the name shows when you hover the dot or the message. Differences on purpose: the date stays in its own column and the short SHA stays at the right (the board has only the date)
- test: labels, GitHub login from the address, dot size and colour (unit); one label for both places, icons, tags, picture and letter fallback, tooltips (e2e)
- feat(ui): the three panels of the workspace can be resized (board: Workspace v2, patch 0036; S5-11). Drag the handle, use the arrow keys (Shift for bigger steps), or double-click or Enter to go back to the usual width. Each panel has a minimum and a maximum width, the middle panel keeps at least 360 px, and the sizes are remembered. Narrow windows still stack the panels
- test: size rules, limits, middle minimum and saved sizes (unit); drag, limits, keyboard, reset and reload (e2e)
- feat(ui): the side menu opens and closes (arrow button at the top of the menu; closed it shows icons only, with names for screen readers and hover). The choice is remembered. The theme switch is now an icon (sun or moon) with a name instead of the words Light and Dark (board: Workspace v2, patch 0035; S5-10)
- test: menu state rules (unit); close, reopen, navigate while closed, remember after reload, theme icon with its name, engine status for screen readers (e2e)
- feat(ui): Console, Apply patch and Pull request in the workspace header (board: Workspace; the board has no design for the console or the patch window, they are added on purpose). The console shows what Repodeck ran, runs one typed command at a time, can be stopped, remembers earlier commands (Up and Down) and says that Repodeck's safety rules do not apply there. Apply patch checks the file first, lists the files it changes, applies only after the user agrees, and Undo takes it back. Pull request opens the branch on GitHub and is off without a published branch
- test: command history, output limit, polling, button rules and patch answers (unit); every button with answers given by the test; a real command, a real patch applied and undone, and a patch that no longer fits (e2e)
- feat(ui): Conflicts screen for a merge, rebase, cherry-pick or revert that stops (board: Conflicts). Files with conflicts, my version and their version side by side, Keep my / their / both for each conflict, Edit by hand, Mark file solved, Continue and Abort (asks first). "My version" is the user's own work also during a rebase. Files without markers (binary, deleted by one side) get whole-file choices
- feat(engine): read a conflicted file for the screen (git-query conflict) and save a result made by hand (resolve mode text), with a copy saved first and a refusal while markers remain
- test: marker parsing, choices, line endings, rebase side swap (unit); every button with answers given by the test; real merge and rebase conflicts, Edit by hand, Abort and a deleted file (e2e); engine read and solve by text (Go)
- feat(ui): Undo, Recover and Discard all in the workspace (board: Workspace). Undo names what it takes back and asks first; the engine refuses if anything changed. Recover lists the copies saved before work was replaced or deleted: show, restore, delete, delete old ones. Discard all names every file and keeps a copy
- test: Undo, Discard and Recover rules (unit); every button and refusal with answers given by the test; real undo of a commit, a discard and a branch deletion, a refused undo of a pushed commit, discard, show and restore of a saved copy
- feat(ui): Fetch, Pull and Push in the workspace header (board: Workspace; Fetch and the word Publish for a branch with no remote branch are added on purpose). Push never forces; a rejected push offers Pull first. A pull where both sides changed asks Merge or Rebase (restore point first). Fix buttons from the engine: pull, link and pull, stash and try again, sign in again, publish
- test: button rules and fix plans (unit); every button and fix with answers given by the test; real push, fetch, fast-forward pull, rejected push, merge, rebase, conflict, publish and link on real repositories
- feat(ui): branches and stash in the workspace: filter, New branch (from the current commit or from a chosen branch, remote branch or tag), switch, rename, delete (unmerged work asks again with "Delete anyway" and a restore point), merge and rebase with an explanation first, stash and restore; blocked with a reason during a merge or rebase (board: Workspace)
- test: branch name rules and choices (unit); every action with answers given by the test; real branches, merge, rename, delete, restore point, remote-only branch, tag and stash on a real repository
- feat(ui): staging and commit in the workspace: tick files (Stage all), title, description, amend (never after a push), Commit and Commit & Push, a warning for secrets and big files, conflicts and unfinished operations block the commit (board: Workspace)
- test: tick and blocker rules (unit); commit form, secret warning, amend and merge in e2e; real commits, push to a remote and amend on a real repository
- feat(ui): commit graph with lanes, branch and tag labels, selection (mouse and arrow keys), commit message and files, colored diff of a commit or a modified file, Load more, smooth scrolling for very long histories (board: Workspace; the commit detail has no board yet, see D-33)
- test: graph drawing, scrolling window and diff colouring (unit); selection, diff, load more, 10 000 commits and a real repository (e2e)
- feat(ui): Git workspace screen, first part: header (project, path, account, branch, ahead and behind), branches, tags, stashes, history and modifications read from the engine; a Workspace button on every project row (board: Workspace)
- test: workspace view parsing and address (unit), the screen with answers given by the test and on a real Git repository (e2e)
- feat(ui): Browse button for folders and files (Scan folders, Clone download folder, SSH key file); typing a path still works
- feat(engine): browse action (read only list of folders, and files when asked)
- feat(ui): GitHub profile pictures on accounts (through the engine, cached; the coloured letter stays as fallback); app window may load pictures from the local engine
- feat(ui): Clone repository window (type owner/repo or an address, or choose from your GitHub repositories; account suggested from the owner; HTTPS or SSH; destination folder)
- feat(engine): repo-list action (names of the repositories a saved login can see; the token never leaves the engine)
- feat(ui): each project has an account choice, and a "Use <account>" button when the project belongs to another account's owner
- test: clone and repo list (Go), address and account helpers (unit), Clone window and account choice (e2e, mocked and on the real engine)
- feat(ui): Projects list with Git status (changed, to pull, to push, folder missing), account, warnings, search, filters, favourites, tags and collections
- feat(engine): tags and collections (saved in Repodeck settings only); removing a project also removes it from tags, collections and favourites
- feat(ui): Projects screen with Scan folders (folder list, depth, live progress, list of new projects); the scan only reads
- feat(engine): scan depth limit (saved), scan-progress action, and the list of new projects in the scan answer
- feat(ui): Accounts shows each account's health (saved login, expired login, SSH key) and a "needs attention" count; Check, Check all and Sign in again
- feat(ui): Make default switches the default account (and the GitHub CLI) with Undo
- test(engine): pins the error texts that the health check reads
- feat(ui): Add account steps 3 and 4 (colour, display name, commit name and email, GitHub no-reply address, default account, save) and Remove account with a confirmation
- test: a second engine on port 4181 for e2e tests that save and delete accounts
- feat(ui): Add account dialog, steps 1 and 2: user name, sign-in method (browser, GitHub CLI, new SSH key, existing SSH key) and a checked sign-in
- feat(engine): sign-in steps (login, gh-login, keygen, test-ssh, verify) work before the account is saved; nothing is stored until the last step
- fix(ui): restore the reduced-motion style rule that 0019 cut in half, and add a test for it
- feat(ui): Accounts screen shows your accounts (default first, SSH key, project count) or an empty state; adding comes in the next patch
- feat(ui): typed data layer for the engine state (accounts, projects, rules) with one store that keeps the old data when an action fails
- feat(ui): every screen text now comes from a key (`ui/src/i18n`), with English fallback ready for French and Arabic in Sprint 6

## 0.2.1
- chore: version 0.2.1. No other change: it is used to test updating from 0.2.0 on a real PC (release rehearsal)

## 0.2.0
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
- feat(update): signed updates. `update.json` carries the version, notes and for Setup and Portable the file name, address, size and SHA-256, signed with our own Ed25519 key. The engine checks the signature, accepts only files from this repository's releases, never goes to a lower version, and keeps a download only when size and SHA-256 match
- feat(engine): `update-check` and `update-download` API calls (token protected, the caller never gives an address). Local dev builds do not check. The public key file is empty until you make the key, and then the app says updates are not switched on yet
- feat(release): `updatesign` tool (keygen, make, verify) and a manual Release workflow that publishes a green main CI run as a GitHub Release with the signed update.json; it refuses when the public key in the app does not match
- test: update package, signing tool, engine API and release workflow tests
- feat(update): the release public key is built into the app, so updates are switched on. The key is read with or without its trailing `=`
- feat(app): `install_update` window command. Setup starts the new installer silently (`/S /R /UPDATE`) and closes. Portable puts the new file in place of itself (the old one waits as `.old` and is removed at the next start) and starts it. The file must be named like our update files, sit in an `updates` folder and exist
- feat(ui): update card in the sidebar. It checks when the engine is up and every 24 hours, shows "Update available", and one click downloads, verifies and restarts. A failed check is quiet; a failed download shows why and offers to try again
- ci(release): dry run option (default on) that signs and checks everything, keeps the files as an artifact and publishes nothing
- docs: release rehearsal checklist (build, sign, publish, install, update on a real PC), README install and update section
- fix(release): the signing step looked for the build files from the wrong folder ("read ../: is a directory"). It now uses full paths and says clearly when a file is missing or doubled. A test runs the real step on a fake download (it fails on the old file)
- ci: all GitHub actions moved to versions that run on Node 24 (checkout 5, setup-python 6, setup-go 6, setup-node 6, upload-artifact 6, cache 5). This removes the "Node.js 20 is deprecated" warnings. A test keeps it that way


- ci(release): the CI run ID is optional. Empty means the latest green CI run on main. A run from another branch is refused with a list of the right runs. The ID reaches the script through an environment variable, not pasted into it
