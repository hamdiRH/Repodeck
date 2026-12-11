package main

import (
	"path/filepath"
	"testing"
	"time"
)

func token(t *testing.T, r string) string {
	t.Helper()
	res, err := pulse(r)
	if err != nil {
		t.Fatal(err)
	}
	tok, _ := res["token"].(string)
	if len(tok) != 40 {
		t.Fatalf("token %q", tok)
	}
	if _, ok := res["ms"].(int64); !ok {
		t.Fatalf("ms missing: %v", res)
	}
	return tok
}

func TestPulseChangesWhenGitOrFilesChange(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	base := token(t, r)
	if token(t, r) != base {
		t.Fatal("nothing changed but the token did")
	}
	steps := []struct {
		name string
		do   func()
	}{
		{"edit a file", func() { write(t, r, "f", "changed\n") }},
		{"edit it again", func() { write(t, r, "f", "changed again\n") }},
		{"new file", func() { write(t, r, "new.txt", "x\n") }},
		{"stage", func() { mustGit(t, "-C", r, "add", "-A") }},
		{"commit", func() { mustGit(t, "-C", r, "commit", "-m", "two") }},
		{"branch", func() { mustGit(t, "-C", r, "branch", "topic") }},
		{"tag", func() { mustGit(t, "-C", r, "tag", "v1") }},
		{"switch", func() { mustGit(t, "-C", r, "switch", "topic") }},
		{"stash", func() { write(t, r, "f", "wip\n"); mustGit(t, "-C", r, "stash") }},
	}
	seen := map[string]string{base: "start"}
	for _, s := range steps {
		s.do()
		tok := token(t, r)
		if prev, dup := seen[tok]; dup {
			t.Fatalf("%s: token equals the one after %q", s.name, prev)
		}
		seen[tok] = s.name
	}
}

func TestPulseIsNotLoggedAndWorksInANewRepository(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	before := len(activityList(r))
	token(t, r)
	if len(activityList(r)) != before {
		t.Fatal("the pulse was written to the Activity log")
	}
	empty := filepath.Join(home, "empty")
	mustGit(t, "init", "-q", empty)
	token(t, empty) // no commit yet
	if _, err := pulse(filepath.Join(home, "missing")); err == nil {
		t.Fatal("a folder that is not a repository must fail")
	}
	res, _ := pulse(r)
	if ms := res["ms"].(int64); ms > int64(10*time.Second/time.Millisecond) {
		t.Fatalf("slow: %d ms", ms)
	}
}
