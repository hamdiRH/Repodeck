# 0.1.0 beta: Windows checklist

Use a **test repository** first. Tick what works; for anything wrong, press **Copy report** in the project screen, read the text, and send it with a screenshot.

## Start and speed
- [ ] The app starts, the tray icon appears, a second start reuses the window
- [ ] Switching tabs, opening a project and checking out a branch feel fast
- [ ] About shows 0.1.0; "Start with Windows" works after a restart of the PC

## Accounts and projects
- [ ] Existing accounts and projects are still there
- [ ] Account colour; "Use GitHub private no-reply email"
- [ ] Favourite star, filter by account and by status
- [ ] Fetch all, then Pull all (a project with changes must be skipped)

## Changes and commits
- [ ] Discard one file, then Undo. Discard all, then Undo
- [ ] Create a file named .env and try to commit it: you get a warning
- [ ] Commit, then Undo. Amend a commit that is not pushed
- [ ] Export patch, discard, Apply patch
- [ ] Right-click a new file: Add to .gitignore

## Branches and history
- [ ] New branch, publish, Pull request button opens GitHub
- [ ] Right-click a commit: cherry-pick, revert, reset, tag (try Undo after each)
- [ ] Drag a branch onto your current branch
- [ ] Search by message, author and file
- [ ] Stash with a name, view it, restore it
- [ ] Saved copies: view and restore

## Conflicts (on a test repository)
- [ ] Change the same line on two branches and merge
- [ ] Keep my version / Keep their version / Mark solved, then Continue

## Console and real GitHub
- [ ] `git status` in the console; Stop during `ping -t github.com`
- [ ] Push, then check the author on GitHub
- [ ] Pull a change made on github.com
