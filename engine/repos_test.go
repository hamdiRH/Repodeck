package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func isolatedHome(t *testing.T) string {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".c"))
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_CONFIG_GLOBAL", filepath.Join(home, ".gitconfig"))
	return home
}

func TestListReposPagesAndKeepsTokenPrivate(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses a shell credential helper")
	}
	home := isolatedHome(t)
	helper := filepath.Join(home, "helper.sh")
	os.WriteFile(helper, []byte("#!/bin/sh\necho username=bob\necho password=secret-token\n"), 0o755)
	mustGit(t, "config", "--global", "credential.helper", helper)

	mode := "ok"
	gh := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer secret-token" {
			t.Error("token not sent")
		}
		switch mode {
		case "expired":
			w.WriteHeader(401)
			return
		case "down":
			w.WriteHeader(500)
			return
		}
		page := r.URL.Query().Get("page")
		if page == "1" {
			fmt.Fprint(w, "[")
			for i := 0; i < repoPageSize; i++ {
				if i > 0 {
					fmt.Fprint(w, ",")
				}
				fmt.Fprintf(w, `{"full_name":"bob/r%d","private":%v,"description":"d\u0007  x","updated_at":"2026-12-16T10:00:00Z"}`, i, i == 0)
			}
			fmt.Fprint(w, "]")
			return
		}
		fmt.Fprint(w, `[{"full_name":"org/last","private":false,"description":null},{"full_name":"bad name/x","private":false}]`)
	}))
	defer gh.Close()
	old := apiURL
	apiURL = gh.URL
	defer func() { apiURL = old }()

	list, err := listRepos("bob")
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != repoPageSize+1 || list[0].Name != "bob/r0" || !list[0].Private || list[len(list)-1].Name != "org/last" {
		t.Fatalf("unexpected list: %d items, first %+v", len(list), list[0])
	}
	if list[0].Updated != "2026-12-16T10:00:00Z" || list[len(list)-1].Updated != "" {
		t.Fatalf("updated time not passed on: %q / %q", list[0].Updated, list[len(list)-1].Updated)
	}
	if list[0].Description != "d x" {
		t.Fatalf("description not cleaned: %q", list[0].Description)
	}
	mode = "expired"
	if _, err := listRepos("bob"); err == nil || !strings.Contains(err.Error(), "expired") {
		t.Fatalf("expired: %v", err)
	}
	mode = "down"
	if _, err := listRepos("bob"); err == nil || strings.Contains(err.Error(), "secret-token") {
		t.Fatalf("server error: %v", err)
	}
	gh.Close()
	if _, err := listRepos("bob"); err == nil || !strings.Contains(err.Error(), "could not reach") || strings.Contains(err.Error(), "secret-token") {
		t.Fatalf("offline: %v", err)
	}
}

func TestCloneSetsAccountAndRefusesExistingFolder(t *testing.T) {
	isolatedHome(t)
	mustGit(t, "config", "--global", "user.name", "Someone")
	mustGit(t, "config", "--global", "user.email", "someone@example.com")
	mustGit(t, "config", "--global", "protocol.file.allow", "always")
	src := t.TempDir()
	mustGit(t, "-C", src, "init", "-q")
	os.WriteFile(filepath.Join(src, "a.txt"), []byte("x"), 0o644)
	mustGit(t, "-C", src, "add", ".")
	mustGit(t, "-C", src, "commit", "-q", "-m", "first")

	old := cloneURL
	cloneURL = func(path string, ssh bool) string { return src }
	defer func() { cloneURL = old }()

	parent := t.TempDir()
	p := Profile{ID: "w", Username: "work", Name: "Work Me", Email: "work@example.com"}
	dest, err := clone(p, "work/proj", parent, "https")
	if err != nil {
		t.Fatal(err)
	}
	if dest != filepath.Join(parent, "proj") {
		t.Fatalf("dest %s", dest)
	}
	if got := mustGit(t, "-C", dest, "config", "user.email"); strings.TrimSpace(got) != "work@example.com" {
		t.Fatalf("email %q", got)
	}
	if _, err := clone(p, "work/proj", parent, "https"); err == nil || !strings.Contains(err.Error(), "already exists") {
		t.Fatalf("second clone: %v", err)
	}
	if _, err := clone(p, "not a repo", parent, ""); err == nil {
		t.Fatal("bad name accepted")
	}
	if _, err := clone(p, "work/other", "relative/dir", ""); err == nil {
		t.Fatal("relative destination accepted")
	}
}
