package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// secretRepo: main tracks "cfg"; the user then stops tracking it and keeps a real one.
func secretRepo(t *testing.T, dir string) (r, removal string) {
	r = newRepo(t, dir, "f", "cfg")
	mustGit(t, "-C", r, "rm", "-q", "--cached", "cfg")
	write(t, r, ".gitignore", "cfg\n")
	mustGit(t, "-C", r, "add", ".gitignore")
	mustGit(t, "-C", r, "commit", "-qm", "stop tracking")
	write(t, r, "cfg", "REAL SECRET\n")
	return r, head(t, r)
}

func TestIgnoredSurvives(t *testing.T) {
	home := gitEnv(t)
	check := func(r, what string, res map[string]any) {
		t.Helper()
		if problem(res).Title != "A file of yours would be overwritten" || content(t, r, "cfg") != "REAL SECRET\n" {
			t.Fatal(what, problem(res), content(t, r, "cfg"))
		}
	}
	r, removal := secretRepo(t, filepath.Join(home, "revert"))
	check(r, "revert", do(t, r, gitRequest{Op: "revert", Hash: removal}))

	// stash restore
	r = newRepo(t, filepath.Join(home, "stash"), "f", "cfg")
	write(t, r, "cfg", "stashed\n")
	mustGit(t, "-C", r, "stash")
	mustGit(t, "-C", r, "rm", "-q", "cfg")
	write(t, r, ".gitignore", "cfg\n")
	mustGit(t, "-C", r, "add", ".gitignore")
	mustGit(t, "-C", r, "commit", "-qm", "stop")
	write(t, r, "cfg", "REAL SECRET\n")
	_, stashes, _ := refs(r)
	check(r, "stash", act(t, r, "git-branch", gitRequest{Op: "stash-pop", Ref: stashes[0].Hash}))

	// pull with merge and with rebase
	for _, how := range []string{"pull-merge", "pull-rebase"} {
		r = newRepo(t, filepath.Join(home, how), "f")
		bare := withRemote(t, home, r)
		other := filepath.Join(home, how+"-other")
		mustGit(t, "clone", "-q", bare, other)
		commitFile(t, other, "cfg", "theirs\n", "add cfg")
		mustGit(t, "-C", other, "push", "-q")
		write(t, r, ".gitignore", "cfg\n")
		mustGit(t, "-C", r, "add", ".gitignore")
		mustGit(t, "-C", r, "commit", "-qm", "ignore")
		write(t, r, "cfg", "REAL SECRET\n")
		check(r, how, act(t, r, "git-sync", gitRequest{Op: how}))
		os.Remove(filepath.Join(r, "cfg"))
		ok(t, act(t, r, "git-sync", gitRequest{Op: how}))
		if content(t, r, "cfg") != "theirs\n" || operation(r) != "" {
			t.Fatal(how, "did not pull")
		}
	}
}

func TestRedact(t *testing.T) {
	key := "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\nQyNTUxOQAAACD\n-----END OPENSSH PRIVATE KEY-----"
	for _, in := range []string{key, key[:70], "glpat-" + strings.Repeat("x", 20), "Authorization: Bearer abc.def", "API_KEY=hunter2value", `"password": "hunter2value"`} {
		out := redact("before\n" + in)
		for _, leak := range []string{"b3Blbn", "QyNTUx", "glpat-x", "abc.def", "hunter2"} {
			if strings.Contains(out, leak) {
				t.Fatalf("%q leaked in %q", leak, out)
			}
		}
		if !strings.HasPrefix(out, "before\n") {
			t.Fatal(out)
		}
	}
}

func TestStashConflictAndCopies(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	write(t, r, "f", "my stashed work\n")
	mustGit(t, "-C", r, "stash")
	commitFile(t, r, "f", "branch version\n", "b")
	_, stashes, _ := refs(r)
	act(t, r, "git-branch", gitRequest{Op: "stash-pop", Ref: stashes[0].Hash})
	if !hasConflicts(r) {
		t.Fatal("expected a conflict")
	}
	ok(t, do(t, r, gitRequest{Op: "resolve", File: "f", Mode: "mine"}))
	if content(t, r, "f") != "my stashed work\n" {
		t.Fatal("kept the wrong side", content(t, r, "f"))
	}
	// restoring the copy made while solving does not stage a deletion
	mustGit(t, "-C", r, "reset", "-q", "--hard")
	list := ask(t, r, gitRequest{Op: "saved"})["saved"].([]Saved)
	for _, s := range list {
		if s.Kind == "files" {
			ok(t, do(t, r, gitRequest{Op: "saved-restore", Ref: s.Ref}))
			break
		}
	}
	if status(t, r) != " M f\n" {
		t.Fatalf("%q", status(t, r))
	}

	// an annotated tag comes back as a tag
	mustGit(t, "-C", r, "tag", "-a", "v1", "-m", "release")
	ok(t, do(t, r, gitRequest{Op: "tag-delete", Ref: "refs/tags/v1"}))
	list = ask(t, r, gitRequest{Op: "saved"})["saved"].([]Saved)
	ok(t, do(t, r, gitRequest{Op: "saved-restore", Ref: list[0].Ref}))
	if kind, _ := read(r, "cat-file", "-t", "refs/tags/v1"); strings.TrimSpace(kind) != "tag" {
		t.Fatal("tag not back", kind)
	}

	// .gitignore pointing elsewhere is left alone
	outside := filepath.Join(home, "outside")
	os.WriteFile(outside, []byte("keep\n"), 0o600)
	os.Symlink(outside, filepath.Join(r, ".gitignore"))
	write(t, r, "junk", "j\n")
	res := do(t, r, gitRequest{Op: "ignore", File: "junk"})
	if b, _ := os.ReadFile(outside); problem(res).Title == "" || string(b) != "keep\n" {
		t.Fatal("wrote through the link")
	}
}

func TestMergedAheadOfUpstream(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	withRemote(t, home, r)
	mustGit(t, "-C", r, "branch", "a")
	mustGit(t, "-C", r, "checkout", "-qb", "b")
	mustGit(t, "-C", r, "push", "-q", "-u", "origin", "b")
	commitFile(t, r, "x", "x\n", "x")
	mustGit(t, "-C", r, "checkout", "-q", "main")
	mustGit(t, "-C", r, "merge", "-q", "b")
	ok(t, do(t, r, gitRequest{Op: "delete-merged", Files: []string{"a", "b"}}))
	if refExists(r, "refs/heads/a") || refExists(r, "refs/heads/b") {
		t.Fatal("left over")
	}
	// the server branch is deleted only if it is the commit shown
	if problem(do(t, r, gitRequest{Op: "delete-remote", Ref: "refs/remotes/origin/b", Hash: head(t, r)})).Title == "" {
		t.Fatal("deleted something not shown")
	}
}
