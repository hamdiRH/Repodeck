package main

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestSyncAll(t *testing.T) {
	home := gitEnv(t)
	var paths []string
	for _, n := range []string{"clean", "dirty", "ahead", "current", "noremote-broken"} {
		r := newRepo(t, filepath.Join(home, n), "f")
		bare := withRemote(t, home, r)
		if n == "noremote-broken" {
			mustGit(t, "-C", r, "remote", "set-url", "origin", filepath.Join(home, "gone.git"))
		} else if n != "current" {
			other := filepath.Join(home, n+"-other")
			mustGit(t, "clone", "-q", bare, other)
			commitFile(t, other, "new", "n\n", "new")
			mustGit(t, "-C", other, "push", "-q")
		}
		if n == "dirty" {
			write(t, r, "f", "local\n")
		}
		if n == "ahead" {
			commitFile(t, r, "mine", "m\n", "mine")
		}
		paths = append(paths, r)
	}
	heads := head(t, paths[1]) + head(t, paths[2])
	got := map[string]SyncRow{}
	for _, row := range syncAll(paths, false) {
		got[row.Name] = row
	}
	if got["clean"].Text != "1 to pull" || content(t, paths[0], "new") != "<absent>" || !got["noremote-broken"].Bad {
		t.Fatal(got)
	}
	for _, row := range syncAll(paths, true) {
		got[row.Name] = row
	}
	if content(t, paths[0], "new") != "n\n" || got["current"].Text != "up to date" || !got["dirty"].Bad || !got["ahead"].Bad {
		t.Fatal(got)
	}
	if head(t, paths[1])+head(t, paths[2]) != heads || content(t, paths[1], "f") != "local\n" {
		t.Fatal("touched a project it should have skipped")
	}
}

func TestLinksAndEmail(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	mustGit(t, "-C", r, "remote", "add", "origin", "https://github.com/me/proj.git")
	mustGit(t, "-C", r, "checkout", "-qb", "feature/a#b")
	if _, err := pullRequestURL(r); err == nil {
		t.Fatal("unpublished branch")
	}
	mustGit(t, "-C", r, "update-ref", "refs/remotes/origin/feature/a#b", "HEAD")
	mustGit(t, "-C", r, "config", "branch.feature/a#b.remote", "origin")
	mustGit(t, "-C", r, "config", "branch.feature/a#b.merge", "refs/heads/feature/a#b")
	link, err := pullRequestURL(r)
	if err != nil || link != "https://github.com/me/proj/compare/feature/a%23b?expand=1" {
		t.Fatal(link, err)
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		if !strings.HasSuffix(q.URL.Path, "/octo") {
			w.WriteHeader(404)
			return
		}
		w.Write([]byte(`{"id":583231,"login":"Octo"}`))
	}))
	defer server.Close()
	old := githubAPI
	githubAPI = server.URL
	defer func() { githubAPI = old }()
	if email, err := noReplyEmail("octo"); err != nil || email != "583231+Octo@users.noreply.github.com" {
		t.Fatal(email, err)
	}
	for _, bad := range []string{"nobody", "../x", ""} {
		if _, err := noReplyEmail(bad); err == nil {
			t.Fatal("accepted", bad)
		}
	}
	p := Profile{Username: "me", Name: "n", Email: "a@b", Color: "red;}"}
	if validate(&p) == nil {
		t.Fatal("colour")
	}
}
