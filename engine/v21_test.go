package main

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestKeepRemoveRestore(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".c"))
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	mk := func(dir, name string) string {
		p := filepath.Join(home, dir, name)
		mustGit(t, "init", "-q", p)
		mustGit(t, "-C", p, "remote", "add", "origin", "https://github.com/me/"+name+".git")
		return p
	}
	a, b := mk("one", "a"), mk("two", "b")
	do := func(name string, q request) []Repo {
		res, err := action(name, q)
		if err != nil {
			t.Fatal(err)
		}
		return res["repos"].([]Repo)
	}
	paths := func(r []Repo) (s []string) {
		for _, x := range r {
			s = append(s, x.Path)
		}
		return
	}
	do("scan", request{Folders: []string{filepath.Join(home, "one")}})
	if got := paths(do("scan", request{Folders: []string{filepath.Join(home, "two")}})); !slices.Equal(got, []string{a, b}) {
		t.Fatal("old projects lost", got)
	}
	do("remove-project", request{Path: a})
	if got := paths(do("scan", request{Folders: []string{home}})); !slices.Equal(got, []string{b}) {
		t.Fatal("removed came back", got)
	}
	if _, err := os.Stat(a); err != nil {
		t.Fatal("files touched")
	}
	do("restore", request{})
	os.RemoveAll(b)
	r := do("state", request{})
	if len(r) != 2 || !r[1].Missing || r[0].Missing {
		t.Fatalf("%+v", r)
	}

	if s := ghScript("github-1"); strings.Contains(s, "USER") || !strings.Contains(s, "--user github-1')") {
		t.Fatal(s)
	}
	if w := wtArgs(`D:\a;b`, "s.cmd"); w[3] != `D:\a\;b` {
		t.Fatal(w)
	}
}
