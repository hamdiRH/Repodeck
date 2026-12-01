# Release policy

## Version numbers (SemVer)
`MAJOR.MINOR.PATCH`. Before 1.0 the MINOR number moves per sprint that adds features (0.2.0, 0.3.0), PATCH for fixes. Version lives in one `VERSION` file. The bump script refuses a number that is not higher.

## Build ID
`v0.2.0 · build 57 · a1b2c3d` = version, CI run number, first 7 characters of the commit. Shown right after the app title and in About. Staging builds show an amber `staging` tag. Local builds show `dev`.

## Branches
- `main`: released, always green. Only receives staging after a sprint check.
- `staging`: integration. Every patch arrives here by pull request.
- Patch branches: `patch/NNNN-short-name` from staging.

## Patch format
Made with `git format-patch --stdout`, one file per step, all commits inside. Apply:
```
git switch staging && git pull
git switch -c patch/0001-s2-docs-skeleton
git am < 0001-s2-docs-skeleton.patch
git push -u origin patch/0001-s2-docs-skeleton
```
Then open a pull request into staging. CI must be green before merge.

## Commit messages
`type(scope): short text` with type feat, fix, docs, test, ci, chore. Each patch adds one line to `CHANGELOG.md` under the next version.

## Releases
A release is made from a CI run on **main** that is green. It is never rebuilt: the Setup and Portable files you tested are the files that ship.

How to release (after staging is merged into main and the CI run on main is green):
1. Open GitHub > Actions > **Release** > Run workflow.
2. Paste the ID of the green CI run on main (the last number in that run's address).
3. The workflow signs `update.json`, checks it against the public key inside the app, and creates the release `vX.Y.Z` with Setup, Portable, `update.json` and the notes from the changelog section of that version.

Staging builds are not published as releases for now; you test them from the CI artifacts. A Staging update channel can come later.

## Signing and the update key
Updates are signed with our own Ed25519 key. No Windows certificate before 1.0 (D-05); the README and release page explain the SmartScreen warning.
- The **private** key is the GitHub secret `UPDATE_SIGNING_KEY`. It is never in the repository, never in a chat, never in a file. Keep a copy in your password manager: if it is lost, installed apps can never be updated automatically and a new app version with a new key must be installed by hand.
- The **public** key is the text in `engine/update-pubkey.txt` and is built into the app. It is safe to share.
- Make a key pair once: `cd engine && go run ./cmd/updatesign keygen`. It prints `PUBLIC=` and `PRIVATE=`.
- While `engine/update-pubkey.txt` is empty the app says "Updates are not switched on in this build yet", and the Release workflow refuses to publish.
- How the app trusts an update: it downloads `update.json`, checks the signature with the public key, accepts only files named for that version at `https://github.com/hamdiRH/Repodeck/releases/download/`, and keeps a downloaded file only if its size and SHA-256 equal the signed values. A higher version is required: the app never goes backwards.

## Rollback
A bad release is replaced by a higher patch version; the manifest is never edited to point backwards.
