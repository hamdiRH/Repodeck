package main

import (
	"path/filepath"
	"testing"
)

func TestRulesAndClone(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".c"))
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")

	rules := []Rule{{Type: "owner", Value: "Company-X", Account: "o"}, {Type: "folder", Value: "/w", Account: "f"}, {Type: "folder", Value: "/w/deep", Account: "d"}}
	for _, x := range []struct{ path, gh, want string }{
		{"/w/a", "company-x/a", "f"}, {"/w/deep/a", "me/a", "d"}, {"/work/a", "company-x/a", "o"}, {"/work/a", "me/a", ""},
	} {
		if got := matchRule(rules, x.path, x.gh); got != x.want {
			t.Fatal(x, got)
		}
	}

	for _, in := range []string{"me/r", "https://github.com/me/r.git", "git@github.com:me/r.git", "https://github.com/me/r/"} {
		if p, _, err := repoPath(in); err != nil || p != "me/r" {
			t.Fatal(in, p, err)
		}
	}
	for _, in := range []string{"me/..", "../x", "me/r/tree/main", "https://gitlab.com/me/r", "--upload-pack=x/y", "me/a b"} {
		if p, _, err := repoPath(in); err == nil {
			t.Fatal("accepted", in, p)
		}
	}

	// a local bare repository stands in for GitHub
	src := filepath.Join(home, "src.git")
	mustGit(t, "init", "-q", "--bare", src)
	mustGit(t, "config", "--global", "url."+src+".insteadOf", "https://github.com/me/r.git")
	p := Profile{ID: "1", Username: "github-1", Name: "One", Email: "1@x.com"}
	dest, err := clone(p, "me/r", home, "")
	if err != nil {
		t.Fatal(err)
	}
	if v := mustGit(t, "-C", dest, "config", "--local", "user.email"); v != "1@x.com" {
		t.Fatal(v)
	}
	if _, err := clone(p, "me/r", home, ""); err == nil {
		t.Fatal("overwrote an existing folder")
	}

	// rules assign only projects without an account, and bulk keeps going
	other := filepath.Join(home, "other")
	mustGit(t, "init", "-q", other)
	mustGit(t, "-C", other, "remote", "add", "origin", "https://github.com/company-x/o.git")
	c := Config{Profiles: []Profile{p}, Rules: []Rule{{Type: "folder", Value: home, Account: "1"}}}
	m := matches(c, []string{dest, other})
	if len(m) != 1 || m[0].Path != other {
		t.Fatal(m)
	}
	done, failed := assignMany(c, append([]Match{{filepath.Join(home, "gone"), "1"}}, m...))
	if done != 1 || len(failed) != 1 {
		t.Fatal(done, failed)
	}
	if err := addRule(&c, Rule{Type: "owner", Value: "bad name", Account: "1"}); err == nil {
		t.Fatal("bad owner accepted")
	}
}
