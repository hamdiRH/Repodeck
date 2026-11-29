package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSecondReview(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f", "g")

	// a restored stash is the one clicked, even after the list moved
	write(t, r, "f", "OLD\n")
	mustGit(t, "-C", r, "stash")
	_, stashes, _ := refs(r)
	oldStash := stashes[0].Hash
	write(t, r, "g", "NEWER\n")
	mustGit(t, "-C", r, "stash")
	act(t, r, "git-branch", gitRequest{Op: "stash-pop", Ref: oldStash})
	if b, _ := os.ReadFile(filepath.Join(r, "f")); string(b) != "OLD\n" {
		t.Fatalf("wrong stash %q", b)
	}
	mustGit(t, "-C", r, "checkout", "-q", "--", "f")

	// a conflicted merge: no stash allowed, and a clean message on continue
	mustGit(t, "-C", r, "checkout", "-q", "-b", "side")
	write(t, r, "f", "side\n")
	mustGit(t, "-C", r, "commit", "-qam", "side")
	mustGit(t, "-C", r, "checkout", "-q", "main")
	write(t, r, "f", "main\n")
	mustGit(t, "-C", r, "commit", "-qam", "main")
	act(t, r, "git-branch", gitRequest{Op: "merge", Ref: "refs/heads/side"})
	if problem(act(t, r, "git-branch", gitRequest{Op: "stash"})).Title == "" || operation(r) != "merge" {
		t.Fatal("stash ended the merge")
	}
	write(t, r, "f", "both\n")
	mustGit(t, "-C", r, "add", "f")
	act(t, r, "git-branch", gitRequest{Op: "continue"})
	if msg, _ := read(r, "log", "-1", "--format=%B"); strings.Contains(msg, "#") || operation(r) != "" {
		t.Fatalf("message %q", msg)
	}

	// a hook that refuses a merge is reported and the merge is not left to be committed
	mustGit(t, "-C", r, "checkout", "-q", "-b", "side2")
	write(t, r, "new", "x\n")
	mustGit(t, "-C", r, "add", "new")
	mustGit(t, "-C", r, "commit", "-qm", "side2")
	mustGit(t, "-C", r, "checkout", "-q", "main")
	mustGit(t, "-C", r, "commit", "-q", "--allow-empty", "-m", "ahead")
	hook := filepath.Join(r, ".git", "hooks", "pre-merge-commit")
	os.WriteFile(hook, []byte("#!/bin/sh\necho HOOK SAYS NO >&2\nexit 1\n"), 0o700)
	before := head(t, r)
	p := problem(act(t, r, "git-branch", gitRequest{Op: "merge", Ref: "refs/heads/side2"}))
	if !strings.Contains(p.Details, "HOOK SAYS NO") || operation(r) != "" || head(t, r) != before {
		t.Fatal(p, operation(r))
	}

	// publishing follows the branch's configured remote
	mustGit(t, "-C", r, "remote", "add", "origin", filepath.Join(home, "o.git"))
	mustGit(t, "-C", r, "remote", "add", "fork", filepath.Join(home, "k.git"))
	mustGit(t, "-C", r, "config", "branch.main.remote", "fork")
	mustGit(t, "-C", r, "config", "branch.main.merge", "refs/heads/main")
	if got := publishRemote(r, "main"); got != "fork" {
		t.Fatal(got)
	}
}
