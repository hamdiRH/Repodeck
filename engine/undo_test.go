package main

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func content(t *testing.T, r, name string) string {
	b, err := os.ReadFile(filepath.Join(r, name))
	if err != nil {
		return "<absent>"
	}
	return string(b)
}

func undoNow(t *testing.T, r string) map[string]any {
	t.Helper()
	u := lastUndo(r)
	if u == nil {
		t.Fatal("nothing to undo")
	}
	return act(t, r, "git-undo", gitRequest{Ref: u.ID})
}

func status(t *testing.T, r string) string {
	s, err := read(r, "status", "--porcelain", "--untracked-files=all")
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestDiscardAndUndo(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f", "g", "old name", "gone")
	write(t, r, "f", "staged\n")
	mustGit(t, "-C", r, "add", "f")
	write(t, r, "f", "later\r\n") // staged and folder content differ
	mustGit(t, "-C", r, "mv", "old name", "new name")
	os.Remove(filepath.Join(r, "gone"))
	os.MkdirAll(filepath.Join(r, "sub"), 0o755)
	write(t, r, "sub/new [1].txt", "untracked\x00binary")
	write(t, r, "g", "keep me\n")
	before := status(t, r)

	list, _ := changes(r)
	var all []string
	for _, c := range list {
		if c.Path != "g" {
			all = append(all, c.Path)
		}
	}
	act(t, r, "git-discard", gitRequest{Files: all})
	if s := status(t, r); s != " M g\n" {
		t.Fatalf("after discard: %q", s)
	}
	if content(t, r, "sub/new [1].txt") != "<absent>" || content(t, r, "gone") == "<absent>" || content(t, r, "g") != "keep me\n" {
		t.Fatal("wrong files")
	}
	undoNow(t, r)
	if s := status(t, r); s != before {
		t.Fatalf("after undo:\n%q\n%q", s, before)
	}
	staged, _ := read(r, "show", ":f")
	if content(t, r, "f") != "later\r\n" || staged != "staged\n" || content(t, r, "sub/new [1].txt") != "untracked\x00binary" {
		t.Fatal("content not exact")
	}

	// undo refuses to overwrite later work
	act(t, r, "git-discard", gitRequest{Files: []string{"g"}})
	write(t, r, "g", "new work\n")
	if p := problem(undoNow(t, r)); p.Title != "This cannot be undone" || content(t, r, "g") != "new work\n" {
		t.Fatal(p)
	}
	// a stale list is refused
	if problem(act(t, r, "git-discard", gitRequest{Files: []string{"nope"}})).Title == "" {
		t.Fatal("accepted")
	}
}

func TestUndoActions(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	first := head(t, r)

	write(t, r, "f", "two\n")
	act(t, r, "git-commit", gitRequest{Files: []string{"f"}, Title: "two"})
	undoNow(t, r)
	if head(t, r) != first || status(t, r) != "M  f\n" || lastUndo(r) != nil {
		t.Fatal("commit", status(t, r))
	}
	mustGit(t, "-C", r, "commit", "-qm", "two")
	main := head(t, r)

	act(t, r, "git-branch", gitRequest{Op: "create", Name: "side"})
	undoNow(t, r)
	if currentBranch(r) != "main" || refExists(r, "refs/heads/side") {
		t.Fatal("create")
	}
	act(t, r, "git-branch", gitRequest{Op: "create", Name: "side"})
	write(t, r, "s", "s\n")
	act(t, r, "git-commit", gitRequest{Files: []string{"s"}, Title: "side"})
	side := head(t, r)
	act(t, r, "git-branch", gitRequest{Op: "checkout", Ref: "refs/heads/main"})
	undoNow(t, r)
	if currentBranch(r) != "side" {
		t.Fatal("checkout")
	}
	mustGit(t, "-C", r, "checkout", "-q", "main")

	act(t, r, "git-branch", gitRequest{Op: "merge", Ref: "refs/heads/side"})
	if head(t, r) != side {
		t.Fatal("merge")
	}
	write(t, r, "f", "uncommitted\n")
	undoNow(t, r)
	if head(t, r) != main || content(t, r, "f") != "uncommitted\n" {
		t.Fatal("undo merge")
	}
	mustGit(t, "-C", r, "checkout", "-q", "f")

	act(t, r, "git-branch", gitRequest{Op: "rename", Ref: "refs/heads/side", Name: "other"})
	undoNow(t, r)
	if !refExists(r, "refs/heads/side") || refExists(r, "refs/heads/other") {
		t.Fatal("rename")
	}
	act(t, r, "git-branch", gitRequest{Op: "delete-force", Ref: "refs/heads/side"})
	undoNow(t, r)
	if h, _ := read(r, "rev-parse", "side"); strings.TrimSpace(h) != side {
		t.Fatal("delete")
	}

	write(t, r, "f", "stash me\n")
	write(t, r, "n", "n\n")
	act(t, r, "git-branch", gitRequest{Op: "stash"})
	undoNow(t, r)
	if content(t, r, "f") != "stash me\n" || content(t, r, "n") != "n\n" {
		t.Fatal("stash")
	}

	// a commit that reached the remote is left alone
	bare := filepath.Join(home, "o.git")
	mustGit(t, "init", "-q", "--bare", bare)
	mustGit(t, "-C", r, "remote", "add", "origin", bare)
	act(t, r, "git-commit", gitRequest{Files: []string{"f", "n"}, Title: "shared"})
	shared := head(t, r)
	mustGit(t, "-C", r, "push", "-q", "-u", "origin", "main")
	if p := problem(undoNow(t, r)); p.Title != "This cannot be undone" || head(t, r) != shared {
		t.Fatal(p)
	}
}

func TestPatch(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f", "move me", "bye")
	write(t, r, "f", "patched\n")
	write(t, r, "added", "a\n")
	os.Remove(filepath.Join(r, "bye"))
	mustGit(t, "-C", r, "mv", "move me", "moved")
	mustGit(t, "-C", r, "add", "-A")
	diff, _ := read(r, "diff", "--cached", "-M", "--binary")
	mustGit(t, "-C", r, "reset", "-q", "--hard")
	enc := base64.StdEncoding.EncodeToString([]byte(diff))

	res := act(t, r, "git-patch", gitRequest{Op: "check", Patch: enc})
	if files := res["files"].([]string); len(files) != 5 || status(t, r) != "" {
		t.Fatal(files, status(t, r))
	}
	act(t, r, "git-patch", gitRequest{Op: "apply", Patch: enc, Name: "x.patch"})
	if content(t, r, "f") != "patched\n" || content(t, r, "bye") != "<absent>" || content(t, r, "moved") == "<absent>" {
		t.Fatal(status(t, r))
	}
	// applying twice changes nothing
	applied := status(t, r)
	if p := problem(act(t, r, "git-patch", gitRequest{Op: "apply", Patch: enc})); p.Title != "The patch does not apply" || status(t, r) != applied {
		t.Fatal(p)
	}
	undoNow(t, r)
	if s := status(t, r); s != "" {
		t.Fatal("undo patch", s)
	}
	for _, bad := range []string{"../outside", ".git/hooks/pre-commit"} {
		evil := "diff --git a/" + bad + " b/" + bad + "\nnew file mode 100755\n--- /dev/null\n+++ b/" + bad + "\n@@ -0,0 +1 @@\n+x\n"
		res := act(t, r, "git-patch", gitRequest{Op: "apply", Patch: base64.StdEncoding.EncodeToString([]byte(evil))})
		if problem(res).Title == "" || content(t, r, bad) != "<absent>" {
			t.Fatal("accepted", bad)
		}
	}
}

func TestUndoReview(t *testing.T) {
	home := gitEnv(t)
	// a file standing where a folder was is never destroyed
	r := newRepo(t, filepath.Join(home, "a"), "f")
	os.MkdirAll(filepath.Join(r, "d"), 0o755)
	write(t, r, "d/x", "x\n")
	mustGit(t, "-C", r, "add", "-A")
	mustGit(t, "-C", r, "commit", "-qm", "d")
	os.RemoveAll(filepath.Join(r, "d"))
	write(t, r, "d", "precious\n")
	p := problem(act(t, r, "git-discard", gitRequest{Files: []string{"d/x"}}))
	if p.Title == "" || content(t, r, "d") != "precious\n" {
		t.Fatal(p, content(t, r, "d"))
	}

	// discarding a rename does not overwrite a new file under the old name
	r = newRepo(t, filepath.Join(home, "b"), "old")
	mustGit(t, "-C", r, "mv", "old", "new")
	write(t, r, "old", "new work\n")
	if problem(act(t, r, "git-discard", gitRequest{Files: []string{"new"}})).Title == "" || content(t, r, "old") != "new work\n" {
		t.Fatal("rename")
	}

	// stashing nothing never offers to pop an older stash
	r = newRepo(t, filepath.Join(home, "c"), "f")
	write(t, r, "f", "old stash\n")
	mustGit(t, "-C", r, "stash")
	act(t, r, "git-branch", gitRequest{Op: "stash"})
	if lastUndo(r) != nil {
		t.Fatal("recorded")
	}

	// undoing a merge keeps ignored files and staged work
	r = newRepo(t, filepath.Join(home, "e"), "f", ".env")
	mustGit(t, "-C", r, "checkout", "-qb", "side")
	mustGit(t, "-C", r, "rm", "-q", ".env")
	write(t, r, ".gitignore", ".env\n")
	mustGit(t, "-C", r, "add", ".gitignore")
	mustGit(t, "-C", r, "commit", "-qm", "ignore")
	mustGit(t, "-C", r, "checkout", "-q", "main")
	act(t, r, "git-branch", gitRequest{Op: "merge", Ref: "refs/heads/side"})
	merged := head(t, r)
	write(t, r, ".env", "secret\n")
	if problem(undoNow(t, r)).Title == "" || content(t, r, ".env") != "secret\n" || head(t, r) != merged {
		t.Fatal("ignored")
	}
	os.Remove(filepath.Join(r, ".env"))
	write(t, r, "f", "staged\n")
	mustGit(t, "-C", r, "add", "f")
	if problem(undoNow(t, r)).Title == "" || head(t, r) != merged {
		t.Fatal("staged")
	}

	// a failed undo can be tried again
	r = newRepo(t, filepath.Join(home, "g"), "m")
	write(t, r, "m", "changed\n")
	os.MkdirAll(filepath.Join(r, "a"), 0o755)
	write(t, r, "a/new", "n\n")
	act(t, r, "git-discard", gitRequest{Files: []string{"m", "a/new"}})
	write(t, r, "a", "in the way\n")
	if problem(undoNow(t, r)).Title == "" || content(t, r, "m") == "<absent>" {
		t.Fatal("removed before failing", content(t, r, "m"))
	}
	os.Remove(filepath.Join(r, "a"))
	undoNow(t, r)
	if content(t, r, "m") != "changed\n" || content(t, r, "a/new") != "n\n" {
		t.Fatal("retry", status(t, r))
	}

	// "git add -N" files come back as they were
	r = newRepo(t, filepath.Join(home, "h"), "f")
	write(t, r, "n", "n\n")
	mustGit(t, "-C", r, "add", "-N", "n")
	before := status(t, r)
	act(t, r, "git-discard", gitRequest{Files: []string{"n"}})
	undoNow(t, r)
	if status(t, r) != before {
		t.Fatalf("%q %q", before, status(t, r))
	}
}
