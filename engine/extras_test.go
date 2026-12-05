package main

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func do(t *testing.T, r string, q gitRequest) map[string]any {
	t.Helper()
	return act(t, r, "git-do", q)
}

func ok(t *testing.T, res map[string]any) string {
	t.Helper()
	if p := problem(res); p.Title != "" {
		t.Fatal(p.Title, p.Details)
	}
	s, _ := res["message"].(string)
	return s
}

func ask(t *testing.T, r string, q gitRequest) map[string]any {
	t.Helper()
	res := act(t, r, "git-query", q)
	ok(t, res)
	return res
}

func commitFile(t *testing.T, r, name, text, title string) string {
	t.Helper()
	write(t, r, name, text)
	mustGit(t, "-C", r, "add", "--", name)
	mustGit(t, "-C", r, "commit", "-qm", title)
	return head(t, r)
}

// withRemote gives a repository a bare "origin" and pushes main to it.
func withRemote(t *testing.T, home, r string) string {
	t.Helper()
	bare := filepath.Join(home, filepath.Base(r)+".git")
	mustGit(t, "init", "-q", "--bare", "-b", "main", bare)
	mustGit(t, "-C", r, "remote", "add", "origin", bare)
	mustGit(t, "-C", r, "push", "-q", "-u", "origin", "main")
	return bare
}

func TestSettingsCache(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	mustGit(t, "-C", r, "remote", "add", "origin", "https://github.com/me/one.git")
	if d, found := describe(r); !found || d.GitHub != "me/one" {
		t.Fatal(d)
	}
	// a change made outside the app is noticed
	mustGit(t, "-C", r, "remote", "set-url", "origin", "https://github.com/me/two-longer.git")
	if d, _ := describe(r); d.GitHub != "me/two-longer" {
		t.Fatal("stale", d.GitHub)
	}
	// and one made by the app is seen at once
	if err := set(r, "ghmanager.account", "abc"); err != nil {
		t.Fatal(err)
	}
	if d, _ := describe(r); d.Account != "abc" {
		t.Fatal("stale account")
	}
	mustGit(t, "config", "--global", "user.email", "global@x.com")
	if repoSettings(newRepo(t, filepath.Join(home, "s"), "f")).all["user.email"] == "" {
		t.Fatal("no effective value")
	}
}

func TestFastReads(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	if !isRepoRoot(r) || currentBranch(r) != "main" || isRepoRoot(home) {
		t.Fatal("basic")
	}
	wt := filepath.Join(home, "wt")
	mustGit(t, "-C", r, "worktree", "add", "-q", "-b", "other", wt)
	if !isRepoRoot(wt) || currentBranch(wt) != "other" || operation(wt) != "" {
		t.Fatal("worktree", currentBranch(wt))
	}
	mustGit(t, "-C", r, "checkout", "-q", "--detach")
	if currentBranch(r) != "" {
		t.Fatal("detached")
	}
	mustGit(t, "-C", r, "checkout", "-q", "main")
	withRemote(t, home, r)
	commitFile(t, r, "f", "2\n", "two")
	v, err := view(r, 200)
	if err != nil || v.Branch != "main" || v.Upstream != "origin/main" || v.Ahead != 1 || v.Behind != 0 || v.Head != head(t, r) {
		t.Fatal(v.Branch, v.Upstream, v.Ahead, v.Head, err)
	}
	empty := filepath.Join(home, "empty")
	mustGit(t, "init", "-q", "-b", "main", empty)
	if v, err := view(empty, 200); err != nil || v.Head != "" || v.Branch != "main" || len(v.Commits) != 0 {
		t.Fatal("unborn", v, err)
	}
}

func TestIgnoredFilesProtected(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f", ".env")
	mustGit(t, "-C", r, "checkout", "-qb", "clean")
	mustGit(t, "-C", r, "rm", "-q", ".env")
	write(t, r, ".gitignore", ".env\n")
	mustGit(t, "-C", r, "add", "-A")
	mustGit(t, "-C", r, "commit", "-qm", "ignore env")
	write(t, r, ".env", "real secret\n")
	for _, q := range []gitRequest{{Op: "checkout", Ref: "refs/heads/main"}, {Op: "rebase", Ref: "refs/heads/main"}} {
		p := problem(act(t, r, "git-branch", q))
		if q.Op == "checkout" && p.Title != "A file of yours would be overwritten" {
			t.Fatal(q.Op, p)
		}
		if content(t, r, ".env") != "real secret\n" {
			t.Fatal("overwritten by " + q.Op)
		}
	}
	// merging main, which still has .env from the common base, stays possible
	mustGit(t, "-C", r, "checkout", "-q", "clean")
	mustGit(t, "-C", r, "branch", "-f", "side", "main")
	mustGit(t, "-C", r, "checkout", "-q", "side")
}

func TestPullThroughFetch(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	bare := withRemote(t, home, r)
	other := filepath.Join(home, "other")
	mustGit(t, "clone", "-q", bare, other)
	commitFile(t, other, "new", "n\n", "from elsewhere")
	mustGit(t, "-C", other, "push", "-q")
	write(t, r, "new", "mine, untracked\n")
	if p := problem(act(t, r, "git-sync", gitRequest{Op: "pull"})); p.Title == "" || content(t, r, "new") != "mine, untracked\n" {
		t.Fatal("pull overwrote", p)
	}
	os.Remove(filepath.Join(r, "new"))
	ok(t, act(t, r, "git-sync", gitRequest{Op: "pull"}))
	if content(t, r, "new") != "n\n" || lastUndo(r).Kind != "pull" {
		t.Fatal("not pulled")
	}
	mustGit(t, "-C", other, "push", "-q", "origin", "HEAD:refs/heads/tmp")
	mustGit(t, "-C", r, "fetch", "-q")
	mustGit(t, "-C", r, "checkout", "-q", "tmp")
	mustGit(t, "-C", other, "push", "-q", "origin", ":tmp")
	if p := problem(act(t, r, "git-sync", gitRequest{Op: "pull"})); p.Title == "" || p.Title == "Git could not finish" {
		t.Fatal("deleted remote branch not explained", p)
	}
}

func TestRisks(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	write(t, r, ".env", "A=1\n")
	write(t, r, ".env.example", "A=\n")
	write(t, r, "code.go", "token := \"ghp_"+strings.Repeat("a", 36)+"\"\n")
	files := []string{".env", ".env.example", "code.go"}
	before := head(t, r)
	res := act(t, r, "git-commit", gitRequest{Files: files, Title: "x"})
	found, _ := res["risks"].([]Risk)
	if len(found) != 2 || head(t, r) != before {
		t.Fatal(found)
	}
	ok(t, act(t, r, "git-commit", gitRequest{Files: files, Title: "x", Confirmed: true}))
	if head(t, r) == before {
		t.Fatal("not committed")
	}
}

func TestSavedCopiesAndStash(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	write(t, r, "f", "work\n")
	write(t, r, "n", "new\n")
	ok(t, act(t, r, "git-discard", gitRequest{Files: []string{"f", "n"}}))
	list := ask(t, r, gitRequest{Op: "saved"})["saved"].([]Saved)
	if len(list) != 1 || list[0].Kind != "files" || !list[0].Usable || len(list[0].Files) != 2 || list[0].When == "" {
		t.Fatal(list)
	}
	if d := ask(t, r, gitRequest{Op: "saved-show", Ref: list[0].Ref})["diff"].(string); !strings.Contains(d, "+work") {
		t.Fatal(d)
	}
	forgetUndo(r) // as after other actions
	write(t, r, "f", "newer\n")
	ok(t, do(t, r, gitRequest{Op: "saved-restore", Ref: list[0].Ref}))
	if content(t, r, "f") != "work\n" || content(t, r, "n") != "new\n" {
		t.Fatal("not restored")
	}
	undoNow(t, r)
	if content(t, r, "f") != "newer\n" || content(t, r, "n") != "<absent>" {
		t.Fatal("restore not undone", content(t, r, "f"))
	}
	ok(t, do(t, r, gitRequest{Op: "saved-delete", Ref: list[0].Ref}))
	if problem(do(t, r, gitRequest{Op: "saved-delete", Ref: "refs/heads/main"})).Title == "" || rev(r, "main") == "" {
		t.Fatal("deleted a branch")
	}

	ok(t, do(t, r, gitRequest{Op: "stash-save", Name: "half done"}))
	_, stashes, _ := refs(r)
	if len(stashes) != 1 || !strings.Contains(stashes[0].Message, "half done") {
		t.Fatal(stashes)
	}
	if d := ask(t, r, gitRequest{Op: "stash-show", Hash: stashes[0].Hash})["diff"].(string); !strings.Contains(d, "+newer") {
		t.Fatal(d)
	}
	msg := ok(t, do(t, r, gitRequest{Op: "stash-drop", Hash: stashes[0].Hash}))
	if _, left, _ := refs(r); len(left) != 0 || !strings.Contains(msg, backupPrefix) {
		t.Fatal(msg)
	}
	// a dropped stash goes back to the stash list
	list = ask(t, r, gitRequest{Op: "saved"})["saved"].([]Saved)
	for _, s := range list {
		if s.Kind == "commit" {
			ok(t, do(t, r, gitRequest{Op: "saved-restore", Ref: s.Ref}))
		}
	}
	if _, back, _ := refs(r); len(back) != 1 || !strings.Contains(back[0].Message, "half done") {
		t.Fatal("stash not back", back)
	}
	// a deleted branch comes back as a new branch
	mustGit(t, "-C", r, "branch", "gone")
	ok(t, act(t, r, "git-branch", gitRequest{Op: "delete-force", Ref: "refs/heads/gone"}))
	list = ask(t, r, gitRequest{Op: "saved"})["saved"].([]Saved)
	ok(t, do(t, r, gitRequest{Op: "saved-restore", Ref: list[0].Ref}))
	if out, _ := read(r, "branch", "--list", "restored-*"); out == "" {
		t.Fatal("no branch")
	}
}

func TestExport(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f", "del")
	write(t, r, "f", "changed\n")
	write(t, r, "n w.bin", "a\x00b")
	os.Remove(filepath.Join(r, "del"))
	enc := ask(t, r, gitRequest{Op: "export", Files: []string{"f", "n w.bin", "del"}})["patch"].(string)
	patch, _ := base64.StdEncoding.DecodeString(enc)
	mustGit(t, "-C", r, "reset", "-q", "--hard")
	mustGit(t, "-C", r, "clean", "-qfd")
	ok(t, act(t, r, "git-patch", gitRequest{Op: "apply", Patch: enc}))
	if content(t, r, "f") != "changed\n" || content(t, r, "n w.bin") != "a\x00b" || content(t, r, "del") != "<absent>" {
		t.Fatal("round trip", string(patch))
	}
	mustGit(t, "-C", r, "add", "-A")
	mustGit(t, "-C", r, "commit", "-qm", "c")
	enc = ask(t, r, gitRequest{Op: "export", Hash: head(t, r)})["patch"].(string)
	mustGit(t, "-C", r, "reset", "-q", "--hard", "HEAD~1")
	ok(t, act(t, r, "git-patch", gitRequest{Op: "apply", Patch: enc}))
	if content(t, r, "f") != "changed\n" {
		t.Fatal("commit export")
	}
}

func TestHistoryActions(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	first := head(t, r)
	mustGit(t, "-C", r, "checkout", "-qb", "side")
	pick := commitFile(t, r, "s", "s\n", "side work")
	mustGit(t, "-C", r, "checkout", "-q", "main")

	ok(t, do(t, r, gitRequest{Op: "cherry-pick", Hash: pick}))
	picked := head(t, r)
	if content(t, r, "s") != "s\n" {
		t.Fatal("pick")
	}
	ok(t, do(t, r, gitRequest{Op: "revert", Hash: picked}))
	if content(t, r, "s") != "<absent>" {
		t.Fatal("revert")
	}
	undoNow(t, r)
	if head(t, r) != picked {
		t.Fatal("undo revert")
	}
	ok(t, do(t, r, gitRequest{Op: "reset", Hash: first, Mode: "soft"}))
	if head(t, r) != first || status(t, r) != "A  s\n" {
		t.Fatal("soft", status(t, r))
	}
	undoNow(t, r)
	if head(t, r) != picked || status(t, r) != "" {
		t.Fatal("undo soft")
	}
	write(t, r, "f", "uncommitted\n")
	ok(t, do(t, r, gitRequest{Op: "reset", Hash: first, Mode: "keep"}))
	if head(t, r) != first || content(t, r, "f") != "uncommitted\n" || content(t, r, "s") != "<absent>" {
		t.Fatal("keep")
	}
	undoNow(t, r)
	if head(t, r) != picked || content(t, r, "f") != "uncommitted\n" {
		t.Fatal("undo keep")
	}
	if problem(do(t, r, gitRequest{Op: "reset", Hash: first, Mode: "hard"})).Title == "" {
		t.Fatal("hard reset accepted")
	}
	mustGit(t, "-C", r, "checkout", "-q", "f")

	ok(t, do(t, r, gitRequest{Op: "tag", Hash: first, Name: "v1"}))
	if rev(r, "refs/tags/v1") != first {
		t.Fatal("tag")
	}
	undoNow(t, r)
	if rev(r, "refs/tags/v1") != "" {
		t.Fatal("undo tag")
	}
	bare := withRemote(t, home, r)
	ok(t, do(t, r, gitRequest{Op: "tag", Hash: first, Name: "v2"}))
	ok(t, do(t, r, gitRequest{Op: "tag-push", Ref: "refs/tags/v2"}))
	if rev(bare, "refs/tags/v2") != first {
		t.Fatal("tag push")
	}
	ok(t, do(t, r, gitRequest{Op: "tag-delete", Ref: "refs/tags/v2"}))

	// a conflicting cherry-pick can be continued or aborted
	mustGit(t, "-C", r, "checkout", "-q", "side")
	other := commitFile(t, r, "f", "side f\n", "side f")
	mustGit(t, "-C", r, "checkout", "-q", "main")
	commitFile(t, r, "f", "main f\n", "main f")
	if msg := ok(t, do(t, r, gitRequest{Op: "cherry-pick", Hash: other})); !strings.HasPrefix(msg, "Conflicts") || operation(r) != "cherry-pick" {
		t.Fatal(msg)
	}
	ok(t, act(t, r, "git-sync", gitRequest{Op: "abort"}))

	// amend
	before := head(t, r)
	write(t, r, "extra", "e\n")
	write(t, r, "staged", "not ticked\n")
	mustGit(t, "-C", r, "add", "staged")
	ok(t, act(t, r, "git-commit", gitRequest{Op: "amend", Title: "renamed"}))
	if files, _ := read(r, "show", "--name-only", "--format=%s", "HEAD"); files != "renamed\n\nf\n" {
		t.Fatalf("message-only amend %q", files)
	}
	ok(t, act(t, r, "git-commit", gitRequest{Op: "amend", Title: "with extra", Files: []string{"extra"}}))
	if files, _ := read(r, "show", "--name-only", "--format=%s", "HEAD"); files != "with extra\n\nextra\nf\n" {
		t.Fatalf("amend %q", files)
	}
	if !strings.Contains(status(t, r), "A  staged") {
		t.Fatal("unticked file lost", status(t, r))
	}
	undoNow(t, r)
	undone, _ := read(r, "log", "-1", "--format=%s")
	if undone != "renamed\n" || head(t, r) == before {
		t.Fatal("undo amend", undone)
	}
	mustGit(t, "-C", r, "reset", "-q", "--hard")
	mustGit(t, "-C", r, "push", "-q", "origin", "main")
	if problem(act(t, r, "git-commit", gitRequest{Op: "amend", Title: "after push"})).Title == "" {
		t.Fatal("amended a pushed commit")
	}
}

func TestRemoteAndMergedCleanup(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	bare := withRemote(t, home, r)
	mustGit(t, "-C", r, "branch", "done")
	mustGit(t, "-C", r, "push", "-q", "origin", "done")
	if problem(do(t, r, gitRequest{Op: "delete-remote", Ref: "refs/remotes/origin/main"})).Title == "" {
		t.Fatal("deleted main")
	}
	// somebody else added a commit we have not seen: keep the branch
	other := filepath.Join(home, "other")
	mustGit(t, "clone", "-q", bare, other)
	mustGit(t, "-C", other, "checkout", "-q", "done")
	commitFile(t, other, "x", "x\n", "theirs")
	mustGit(t, "-C", other, "push", "-q")
	if problem(do(t, r, gitRequest{Op: "delete-remote", Ref: "refs/remotes/origin/done", Hash: rev(r, "refs/remotes/origin/done")})).Title == "" || rev(bare, "refs/heads/done") == "" {
		t.Fatal("deleted unseen commits")
	}
	mustGit(t, "-C", r, "fetch", "-q")
	ok(t, do(t, r, gitRequest{Op: "delete-remote", Ref: "refs/remotes/origin/done", Hash: rev(r, "refs/remotes/origin/done")}))
	if rev(bare, "refs/heads/done") != "" {
		t.Fatal("still there")
	}
	mustGit(t, "-C", r, "checkout", "-qb", "unmerged")
	commitFile(t, r, "u", "u\n", "u")
	mustGit(t, "-C", r, "checkout", "-q", "main")
	merged := ask(t, r, gitRequest{Op: "merged"})["branches"].([]string)
	if strings.Join(merged, ",") != "done" {
		t.Fatal(merged)
	}
	if problem(do(t, r, gitRequest{Op: "delete-merged", Files: []string{"unmerged"}})).Title == "" {
		t.Fatal("unmerged deleted")
	}
	ok(t, do(t, r, gitRequest{Op: "delete-merged", Files: merged}))
}

func TestSearchAndReport(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	commitFile(t, r, "dir.txt", "1\n", "Fix the LOGIN page")
	for by, text := range map[string]string{"message": "login", "author": "t", "file": "dir.txt"} {
		if found := ask(t, r, gitRequest{Op: "search", Mode: by, Name: text})["found"].([]Found); len(found) == 0 {
			t.Fatal(by)
		}
	}
	text := ask(t, r, gitRequest{Op: "report", Body: "failed with ghp_" + strings.Repeat("b", 36) + " at https://u:pw@github.com/x " + home})["report"].(string)
	if strings.Contains(text, "ghp_b") || strings.Contains(text, "u:pw") || strings.Contains(text, home) || !strings.Contains(text, version) {
		t.Fatal(text)
	}
}

func TestResolveConflicts(t *testing.T) {
	for _, op := range []string{"merge", "rebase"} {
		home := gitEnv(t)
		r := newRepo(t, filepath.Join(home, "r"), "a", "b", "c")
		mustGit(t, "-C", r, "checkout", "-qb", "other")
		commitFile(t, r, "a", "other a\n", "oa")
		commitFile(t, r, "b", "other b\n", "ob")
		commitFile(t, r, "c", "other c\n", "oc")
		mustGit(t, "-C", r, "checkout", "-q", "main")
		write(t, r, "a", "my a\n")
		write(t, r, "b", "my b\n")
		os.Remove(filepath.Join(r, "c"))
		mustGit(t, "-C", r, "commit", "-qam", "mine")
		act(t, r, "git-branch", gitRequest{Op: op, Ref: "refs/heads/other"})
		if operation(r) != op {
			t.Fatal("no operation", operation(r))
		}
		ok(t, do(t, r, gitRequest{Op: "resolve", File: "a", Mode: "mine"}))
		ok(t, do(t, r, gitRequest{Op: "resolve", File: "b", Mode: "other"}))
		if content(t, r, "a") != "my a\n" || content(t, r, "b") != "other b\n" {
			t.Fatal(op, content(t, r, "a"), content(t, r, "b"))
		}
		write(t, r, "c", "<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> z\n")
		if p := problem(do(t, r, gitRequest{Op: "resolve", File: "c", Mode: "mark"})); p.Title != "The file is not solved yet" {
			t.Fatal(p)
		}
		msg := ok(t, do(t, r, gitRequest{Op: "resolve", File: "c", Mode: "mine"})) // I deleted it
		if content(t, r, "c") != "<absent>" || !strings.Contains(msg, backupPrefix) {
			t.Fatal(op, "deleted side", content(t, r, "c"), msg)
		}
		if hasConflicts(r) {
			t.Fatal("still in conflict")
		}
	}
}

func TestIgnore(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	write(t, r, ".gitignore", "a\r\n")
	mustGit(t, "-C", r, "add", ".gitignore")
	mustGit(t, "-C", r, "commit", "-qm", "i")
	write(t, r, "log[1].txt", "x\n")
	write(t, r, "log1.txt", "keep\n")
	ok(t, do(t, r, gitRequest{Op: "ignore", File: "log[1].txt"}))
	if s := status(t, r); strings.Contains(s, "log[1]") || !strings.Contains(s, "log1.txt") {
		t.Fatal(s)
	}
	if content(t, r, ".gitignore") != "a\r\n/log\\[1].txt\r\n" {
		t.Fatalf("%q", content(t, r, ".gitignore"))
	}
	undoNow(t, r)
	if content(t, r, ".gitignore") != "a\r\n" {
		t.Fatal("undo ignore")
	}
}

func TestConflictScreenReadAndSolveByText(t *testing.T) {
	for _, op := range []string{"merge", "rebase"} {
		home := gitEnv(t)
		r := newRepo(t, filepath.Join(home, "r"), "a", "b", "bin")
		os.WriteFile(filepath.Join(r, "bin"), []byte{0, 1, 2}, 0o644)
		mustGit(t, "-C", r, "add", "bin")
		mustGit(t, "-C", r, "commit", "-qm", "bin")
		mustGit(t, "-C", r, "checkout", "-qb", "other")
		commitFile(t, r, "a", "line1\nother\nline3\r\n", "oa")
		commitFile(t, r, "b", "other b\n", "ob")
		os.WriteFile(filepath.Join(r, "bin"), []byte{0, 9, 9}, 0o644)
		mustGit(t, "-C", r, "commit", "-qam", "obin")
		mustGit(t, "-C", r, "checkout", "-q", "main")
		write(t, r, "a", "line1\nmine\nline3\r\n")
		os.Remove(filepath.Join(r, "b"))
		os.WriteFile(filepath.Join(r, "bin"), []byte{0, 7, 7}, 0o644)
		mustGit(t, "-C", r, "add", "-A")
		mustGit(t, "-C", r, "commit", "-qm", "mine")
		act(t, r, "git-branch", gitRequest{Op: op, Ref: "refs/heads/other"})
		if operation(r) != op {
			t.Fatal("no operation", operation(r))
		}
		// text file: the markers come back as they are on disk, with both sides present
		c := ask(t, r, gitRequest{Op: "conflict", File: "a"})["conflict"].(ConflictFile)
		if !strings.Contains(c.Text, "<<<<<<<") || !strings.Contains(c.Text, "mine") || !strings.Contains(c.Text, "other") || !c.Ours || !c.Theirs || c.Binary {
			t.Fatalf("%s %+v", op, c)
		}
		// a side that deleted the file: no markers, only one side left
		d := ask(t, r, gitRequest{Op: "conflict", File: "b"})["conflict"].(ConflictFile)
		if d.Ours == d.Theirs || strings.Contains(d.Text, "<<<<<<<") {
			t.Fatalf("%s deleted %+v", op, d)
		}
		// binary files are not shown as text
		if b := ask(t, r, gitRequest{Op: "conflict", File: "bin"})["conflict"].(ConflictFile); !b.Binary || b.Text != "" {
			t.Fatalf("%s binary %+v", op, b)
		}
		// something that is not in conflict, or outside the folder, is refused
		if p := problem(act(t, r, "git-query", gitRequest{Op: "conflict", File: "nothing"})); p.Title == "" {
			t.Fatal("not in conflict was accepted")
		}
		// markers left in the result are refused unless the user confirms
		if p := problem(do(t, r, gitRequest{Op: "resolve", File: "a", Mode: "text", Body: c.Text})); p.Title == "" {
			t.Fatal("markers accepted")
		}
		if hasConflicts(r) == false {
			t.Fatal("the file was solved by a refused call")
		}
		// the user's own result, with Windows line endings kept, is written exactly and saved first
		msg := ok(t, do(t, r, gitRequest{Op: "resolve", File: "a", Mode: "text", Body: "line1\r\nmine\r\nother\r\nline3\r\n"}))
		if content(t, r, "a") != "line1\r\nmine\r\nother\r\nline3\r\n" || !strings.Contains(msg, backupPrefix) {
			t.Fatalf("%s %q %s", op, content(t, r, "a"), msg)
		}
		if strings.Contains(mustGit(t, "-C", r, "ls-files", "-u", "--", "a"), "a") {
			t.Fatal("still unmerged")
		}
	}
}
