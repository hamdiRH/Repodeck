package main

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// fakeGitProgram writes a tiny program that answers "git version 9.9.9" (a script on Linux, a batch file on Windows).
func fakeGitProgram(t *testing.T, answer string) string {
	t.Helper()
	dir := t.TempDir()
	if runtime.GOOS == "windows" {
		p := filepath.Join(dir, "git.cmd")
		os.WriteFile(p, []byte("@echo "+answer+"\r\n"), 0o755)
		return p
	}
	p := filepath.Join(dir, "git")
	os.WriteFile(p, []byte("#!/bin/sh\necho '"+answer+"'\n"), 0o755)
	return p
}

func TestGitExeIsCheckedSavedAndPutInFrontOfThePath(t *testing.T) {
	twoProjects(t)
	oldBase := basePath
	empty := t.TempDir()
	basePath = empty // a PATH where Git cannot be found
	t.Setenv("PATH", empty)
	appliedG = "?"
	defer func() { basePath = oldBase; applyGitExe("") }()
	applyGitExe("")
	res, err := action("state", request{})
	if err != nil {
		t.Fatal(err)
	}
	if res["gitFound"] != false || res["gitExe"] != "" {
		t.Fatalf("gitFound %v gitExe %v", res["gitFound"], res["gitExe"])
	}
	notGit := fakeGitProgram(t, "hello")
	for _, bad := range []string{"git.exe", filepath.Join(t.TempDir(), "missing"), notGit} {
		if _, err := action("git-exe", request{Exe: bad}); err == nil {
			t.Fatalf("%q was accepted", bad)
		}
	}
	good := fakeGitProgram(t, "git version 9.9.9")
	res, err = action("git-exe", request{Exe: `"` + good + `"`})
	if err != nil {
		t.Fatal(err)
	}
	if res["gitFound"] != true || res["gitExe"] != good {
		t.Fatalf("after choosing: gitFound %v gitExe %v", res["gitFound"], res["gitExe"])
	}
	res, _ = action("state", request{}) // a later answer still has it: it is in the config
	if res["gitFound"] != true {
		t.Fatal("the choice was not kept")
	}
	res, err = action("git-exe", request{Exe: ""})
	if err != nil {
		t.Fatal(err)
	}
	if res["gitFound"] != false || res["gitExe"] != "" {
		t.Fatalf("after clearing: gitFound %v gitExe %v", res["gitFound"], res["gitExe"])
	}
}
