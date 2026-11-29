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
- Staging merge builds a pre-release (Staging channel) named `vX.Y.Z-staging.N`.
- Main merge builds the Stable release `vX.Y.Z` with: Setup .exe, Portable .exe, manifest, SHA-256 list, signature, release notes from the changelog.
- Auto-update reads these assets (ADR-003).

## Signing
Update packages are signed with our update key (secret in CI). No Windows certificate before 1.0 (D-05); the README and release page explain the SmartScreen warning.

## Rollback
A bad release is replaced by a higher patch version; the manifest is never edited to point backwards.
