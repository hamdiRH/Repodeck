package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestGhStatus(t *testing.T) {
	u, a := parseGhStatus(`github.com
  ✓ Logged in to github.com account Github-1 (keyring)
  - Active account: true
  X Failed to log in to github.com account github-2 (keyring)
  - Active account: false`)
	if a != "github-1" || !u["github-1"] || u["github-2"] || len(u) != 2 {
		t.Fatal(u, a)
	}
}

func TestVerifyWarningsEnv(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	mustGit(t, "config", "--global", "credential.helper", "!f() { echo password=tok; }; f")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer tok" {
			w.WriteHeader(401)
			return
		}
		w.Write([]byte(`{"login":"GitHub-1"}`))
	}))
	defer srv.Close()
	apiURL = srv.URL
	if err := verify("github-1"); err != nil {
		t.Fatal(err)
	}
	if err := verify("github-2"); err == nil || !strings.Contains(err.Error(), "belongs to") {
		t.Fatal(err)
	}

	repo := filepath.Join(home, "r")
	mustGit(t, "init", "-q", repo)
	mustGit(t, "-C", repo, "config", "user.email", "x@y.com")
	c := Config{Profiles: []Profile{{ID: "1", Username: "github-1", Email: "1@x.com"}, {ID: "2", Username: "github-2", Email: "2@x.com"}}}
	if w := warnings(c, Repo{Path: repo, GitHub: "github-2/r"}, "1"); len(w) != 2 {
		t.Fatal(w)
	}

	env := terminalEnv(append(os.Environ(), "GITHUB_TOKEN=old", "Gh_Token=old"), "new")
	if s := strings.Join(env, "\n"); strings.Contains(s, "=old") || !strings.Contains(s, "GH_TOKEN=new") {
		t.Fatal("env")
	}
}
