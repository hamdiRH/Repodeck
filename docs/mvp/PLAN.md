# GitHub Account Manager: review and plan

Updated 2026-11-28. Current build: **v0.1.0 beta** (first MVP).

## Done in 0.1.0
- Speed: far fewer Git processes, settings cache, parallel reads.
- 0.0.7: Copy report, protection of untracked and ignored files, secret warning, GitHub-ready source with a Windows build workflow.
- 0.0.8: saved copies screen, patch preview and export, stash name/view/delete.
- 0.0.9: conflict screen.
- From 0.2.x and 0.3.x: cherry-pick, revert, reset, tag, drag and drop, search, amend, .gitignore, delete remote and merged branches, fetch/pull all, favourites, filters, pull request page.
- Extras: account colour, no-reply email, start with Windows, keyboard shortcuts, About.

## Not done
| Item | Why |
|---|---|
| Real terminal | Needs outside libraries |
| Signed installer | Needs a paid certificate |
| Check for update | Needs a published release first |
| Code pushed to your GitHub | Your decision: which account and repository |
| Stage by line, blame, side-by-side diff, image preview | Large, not started |
| Pull request list, clone from a list, commit signing, token expiry warning | Need more GitHub access, not started |
| Account health check, several undo steps, auto-detect new projects, console suggestions, column resize, tray notifications | Not started |

## Next
1. You run docs/CHECKLIST.md on Windows; we fix what fails (0.1.1).
2. Put the source in a private GitHub repository so the Windows workflow builds and tests it.
3. Then choose from "Not done".

## Known limits
- Not run on Windows in the cloud workspace used to build it.
- Undo is one step. Commits already pushed are never undone.
- Secret warning and report hiding are best effort; always read what you share.
- Saved copies stay until you delete them.
- A change inside an included Git config file can take 2 minutes to show.
- The console skips the app's safety checks.
