package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// The Accounts screen reads these texts to tell "expired" from "no login" from "offline"
// (ui/src/health.ts classifyVerifyError). If a text changes here, that function must change with it.
func TestVerifyErrorTextsTheScreenDependsOn(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses a shell credential helper")
	}
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".c"))
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_CONFIG_GLOBAL", filepath.Join(home, ".gitconfig"))

	// no saved login at all
	if err := verify("bob"); err == nil || !strings.Contains(strings.ToLower(err.Error()), "no saved login") {
		t.Fatalf("no login: %v", err)
	}

	// a saved login that GitHub no longer accepts
	helper := filepath.Join(home, "helper.sh")
	os.WriteFile(helper, []byte("#!/bin/sh\necho username=bob\necho password=old-token\n"), 0o755)
	mustGit(t, "config", "--global", "credential.helper", helper)

	status := http.StatusUnauthorized
	gh := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer old-token" {
			t.Error("the saved token was not sent")
		}
		w.WriteHeader(status)
		if status == http.StatusOK {
			w.Write([]byte(`{"login":"bob"}`))
		}
	}))
	defer gh.Close()
	old := apiURL
	apiURL = gh.URL
	defer func() { apiURL = old }()

	if err := verify("bob"); err == nil || !strings.Contains(strings.ToLower(err.Error()), "expired") {
		t.Fatalf("expired: %v", err)
	}
	status = http.StatusOK
	if err := verify("bob"); err != nil {
		t.Fatalf("good login: %v", err)
	}
	// GitHub cannot be reached
	gh.Close()
	if err := verify("bob"); err == nil || !strings.Contains(strings.ToLower(err.Error()), "could not reach") {
		t.Fatalf("offline: %v", err)
	}
}
