package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func act(t *testing.T, repo, name string, q gitRequest) map[string]any {
	t.Helper()
	q.Branch, q.Operation = currentBranch(repo), operation(repo)
	res, err := gitAction(name, repo, q)
	if err != nil {
		t.Fatal(name, q.Op, err)
	}
	return res
}

func problem(res map[string]any) (p Problem) {
	switch x := res["problem"].(type) {
	case Problem:
		p = x
	case *Problem:
		p = *x
	}
	return
}

func ids(p Problem) (s string) {
	for _, f := range p.Fixes {
		s += f.ID + " "
	}
	return strings.TrimSpace(s)
}

func TestExplain(t *testing.T) {
	for msg, want := range map[string]string{
		"There is no tracking information for the current branch.":                                                              "publish",
		"! [rejected] main -> main (fetch first)":                                                                               "pull",
		"error: Your local changes to the following files would be overwritten":                                                 "stash-retry",
		"fatal: Unable to create 'x/.git/index.lock': File exists.":                                                             "unlock",
		"remote: Repository not found.":                                                                                         "signin",
		"remote: Permission to a/b.git denied to c.":                                                                            "signin",
		"error: the branch 'x' is not fully merged":                                                                             "delete-force",
		"remote: error: GH006: Protected branch update failed. [remote rejected]":                                               "",
		"git@github.com: Permission denied (publickey).":                                                                        "",
		"remote: error: GH013: Repository rule violations found for refs/heads/staging.\nremote: - Push cannot contain secrets": "",
		"something nobody has seen before":                                                                                      "",
	} {
		if p := explain(errors.New(msg)); ids(p) != want || p.Title == "" {
			t.Error(msg, "->", p.Title, ids(p))
		}
	}
	sec := explain(errors.New("remote: error: GH013: Repository rule violations found for refs/heads/staging.\nremote: - Push cannot contain secrets\nremote:   path: .env.example:142"))
	if sec.Title != "GitHub found a secret in your commits" || !strings.Contains(sec.Details, ".env.example:142") {
		t.Fatalf("a blocked secret must not be called a protected branch: %q", sec.Title)
	}
	if p := explain(errors.New("remote: GH013: Repository rule violations found for refs/heads/main. - Changes must be made through a pull request")); p.Title != "The branch is protected" {
		t.Fatalf("a real rule violation stays a protected branch: %q", p.Title)
	}
	p := explain(errors.New("fatal: unable to access 'https://bob:ghp_secret@github.com/a/b.git/'"))
	if strings.Contains(p.Details, "ghp_secret") {
		t.Fatal("token shown")
	}
}

func TestBranchesAndFixes(t *testing.T) {
	home := gitEnv(t)
	origin := filepath.Join(home, "origin.git")
	mustGit(t, "init", "-q", "--bare", origin)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	mustGit(t, "-C", r, "remote", "add", "origin", origin)
	mustGit(t, "-C", r, "push", "-q", "-u", "origin", "main")

	// the reported case: a local branch with no tracking information
	act(t, r, "git-branch", gitRequest{Op: "create", Name: "v0.40-offline"})
	p := problem(act(t, r, "git-sync", gitRequest{Op: "pull"}))
	if ids(p) != "publish" {
		t.Fatal(p)
	}
	act(t, r, "git-branch", gitRequest{Op: "publish"})
	if res := act(t, r, "git-sync", gitRequest{Op: "pull"}); res["problem"] != nil {
		t.Fatal(res)
	}
	mustGit(t, "-C", r, "branch", "--unset-upstream")
	if p = problem(act(t, r, "git-sync", gitRequest{Op: "pull"})); ids(p) != "track-pull" {
		t.Fatal(p)
	}
	act(t, r, "git-branch", gitRequest{Op: "track-pull"})

	// checkout blocked by local changes, then stash and retry
	write(t, r, "f", "on branch\n")
	mustGit(t, "-C", r, "commit", "-qam", "branch work")
	write(t, r, "f", "unsaved\n")
	write(t, r, "brand new", "new\n")
	p = problem(act(t, r, "git-branch", gitRequest{Op: "checkout", Ref: "refs/heads/main"}))
	if ids(p) != "stash-retry" || currentBranch(r) != "v0.40-offline" {
		t.Fatal(p)
	}
	act(t, r, "git-branch", gitRequest{Op: "stash"})
	if left, _ := changes(r); len(left) != 0 {
		t.Fatal("stash left files behind", names(left))
	}
	act(t, r, "git-branch", gitRequest{Op: "checkout", Ref: "refs/heads/main"})
	v, err := view(r, 0)
	if err != nil || v.Branch != "main" || len(v.Stashes) != 1 || len(v.Refs) < 4 {
		t.Fatal(v.Branch, v.Stashes, v.Refs, err)
	}
	if p = problem(act(t, r, "git-branch", gitRequest{Op: "stash-pop", Ref: "stash@{0}"})); !strings.Contains(p.Details, "changed") {
		t.Fatal(p)
	}

	// merge and rebase conflicts, then continue
	write(t, r, "f", "on main\n")
	mustGit(t, "-C", r, "commit", "-qam", "main work")
	for _, op := range []string{"merge", "rebase"} {
		before := head(t, r)
		res := act(t, r, "git-branch", gitRequest{Op: op, Ref: "refs/heads/v0.40-offline"})
		if operation(r) != op || !strings.Contains(res["message"].(string), "Conflicts") {
			t.Fatal(op, res)
		}
		if p = problem(act(t, r, "git-branch", gitRequest{Op: "continue"})); !strings.Contains(p.Details, "resolve") {
			t.Fatal("continued with conflicts", p)
		}
		if op == "merge" {
			msg, _ := os.ReadFile(filepath.Join(r, ".git", "MERGE_MSG"))
			if !strings.HasPrefix(string(msg), "Merge branch 'v0.40-offline'") {
				t.Fatalf("merge message %q", msg)
			}
		}
		write(t, r, "f", "resolved by "+op+"\n")
		mustGit(t, "-C", r, "add", "f")
		if res = act(t, r, "git-branch", gitRequest{Op: "continue"}); res["problem"] != nil || operation(r) != "" {
			t.Fatal(op, res)
		}
		mustGit(t, "-C", r, "reset", "-q", "--hard", strings.TrimSpace(before))
	}

	// delete keeps a restore point; odd input is refused
	act(t, r, "git-branch", gitRequest{Op: "create", Name: "temp"})
	mustGit(t, "-C", r, "commit", "-q", "--allow-empty", "-m", "only here")
	act(t, r, "git-branch", gitRequest{Op: "checkout", Ref: "refs/heads/main"})
	if p = problem(act(t, r, "git-branch", gitRequest{Op: "delete", Ref: "refs/heads/temp"})); ids(p) != "delete-force" {
		t.Fatal(p)
	}
	res := act(t, r, "git-branch", gitRequest{Op: "delete-force", Ref: "refs/heads/temp"})
	backup := res["message"].(string)[strings.Index(res["message"].(string), "refs/"):]
	if !strings.Contains(mustGit(t, "-C", r, "log", "-1", "--format=%s", backup), "only here") {
		t.Fatal("no restore point")
	}
	for _, q := range []gitRequest{{Op: "create", Name: "--force"}, {Op: "create", Name: "a b"}, {Op: "checkout", Ref: "--orphan"},
		{Op: "delete", Ref: "refs/remotes/origin/main"}, {Op: "merge", Ref: "HEAD~1"}} {
		if problem(act(t, r, "git-branch", q)).Title == "" {
			t.Fatal("accepted", q)
		}
	}

	// a fresh lock is left alone, an old one can be removed
	lock := filepath.Join(r, ".git", "index.lock")
	os.WriteFile(lock, nil, 0o600)
	if problem(act(t, r, "git-branch", gitRequest{Op: "unlock"})).Title == "" {
		t.Fatal("removed a fresh lock")
	}
	old := time.Now().Add(-time.Hour)
	os.Chtimes(lock, old, old)
	act(t, r, "git-branch", gitRequest{Op: "unlock"})
	if _, err := os.Stat(lock); err == nil {
		t.Fatal("lock still there")
	}
}

func TestConsole(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	wait := func() string {
		for range 100 {
			s := shellFor(r).since(0)
			if !s["running"].(bool) {
				return s["text"].(string)
			}
			time.Sleep(50 * time.Millisecond)
		}
		t.Fatal("still running")
		return ""
	}
	if err := start(r, "git log --format=%s; echo done", os.Environ()); err != nil {
		t.Fatal(err)
	}
	if s := wait(); !strings.Contains(s, "base") || !strings.Contains(s, "done") {
		t.Fatal(s)
	}
	start(r, "git commit --allow-empty", os.Environ()) // would open an editor
	if s := wait(); !strings.Contains(s, "[exit status") {
		t.Fatal(s)
	}
	start(r, "sleep 30", os.Environ())
	if start(r, "echo two", os.Environ()) == nil {
		t.Fatal("two at once")
	}
	stop(r)
	wait()
}
