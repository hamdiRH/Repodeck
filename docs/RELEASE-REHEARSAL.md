# Release rehearsal

Goal: prove the whole update chain on your own PC before 1.0: build, sign, publish, install, update. Do it once now and again before 1.0.

Nothing here needs new code. If a step fails, copy the message to Claude and stop.

## Part 1: a dry run (publishes nothing)
1. Merge `staging` into `main` with a pull request on GitHub (title: `Release 0.2.0`). Merge it when CI is green. This is earlier than the end of the sprint, on purpose: only `main` can be released.
2. Wait for the CI run on `main` to finish green. Open it and copy its ID (the last number in the address).
3. GitHub > Actions > **Release** > Run workflow. Paste the ID. Keep **dry run** ticked. Run.
4. The run must be green. Open it and download the artifact `release-preview-v0.2.0` (a zip). It holds `update.json`, the Setup file and the Portable file.
5. In `update.json` look for `"payload"` and `"signature"`. The workflow already checked that the key in the app signed it ("ok: v0.2.0 is signed with the key that is built into the app" in the log).

## Part 2: the first real release
6. Run **Release** again with the same ID and **dry run** unticked.
7. GitHub > Releases: `v0.2.0` exists with three files: Setup, Portable, `update.json`, and the notes from the changelog.
8. Download Setup from that page, install it, open Repodeck. Check: the window opens, "Engine connected", the Build ID reads `v0.2.0 · build N · abc1234` (no `staging`), no administrator question.
9. Open the Portable file from another folder too. Check that a `Repodeck-data` folder appears next to it.
10. There is no update card yet: you are on the newest version. That is the correct answer.

## Part 3: the update
11. Ask Claude for the `0.2.1` patch (a version bump). Apply it on a branch from `staging`, PR into `staging`, merge on green.
12. Merge `staging` into `main` (title: `Release 0.2.1`), wait for CI on `main`, run **Release** with that run ID, dry run first, then for real.
13. Reopen the installed Setup app (v0.2.0). Within a few seconds the sidebar shows **Update available, Version 0.2.1**.
14. Click **Update and restart**. The app closes, the installer runs without a window, and Repodeck should open again as `v0.2.1`. If it does not reopen by itself, start it from the Start menu and tell Claude.
15. Do the same with the Portable file from step 9 (still v0.2.0): after the click, the same file name now runs `v0.2.1`, and `Repodeck.exe.old` is gone after the next start.

## Done when
- Both install kinds went from 0.2.0 to 0.2.1 by one click.
- The Build ID shows the new version in both.
- Nothing needed an administrator password.

## If something goes wrong
- The dry run fails at "verify": the public key in `engine/update-pubkey.txt` does not match the secret `UPDATE_SIGNING_KEY`. Nothing was published.
- A release exists but the app does not offer it: open `https://github.com/hamdiRH/Repodeck/releases/latest/download/update.json` in a browser. It must show text with `payload` and `signature`. If it does, copy the engine message from the sidebar to Claude.
- A wrong release was published: on GitHub, delete that release and its tag `vX.Y.Z`, fix the problem, and release a higher version. Never reuse a version number.
