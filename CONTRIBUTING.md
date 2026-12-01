# Working on Repodeck

## Apply a patch
```
git switch staging && git pull
git switch -c patch/NNNN-short-name
git am < NNNN-short-name.patch
git push -u origin patch/NNNN-short-name
```
Open a pull request into `staging`. CI must be green. After each sprint, `staging` is merged into `main` once the build has been checked on Windows.

## Rules
- Every change ships with its tests (see docs/TEST-PLAN.md).
- Every change adds one line to CHANGELOG.md.
- Commit messages: `type(scope): text` with type feat, fix, docs, test, ci, chore.
- Source files use LF line endings (.gitattributes handles this).
