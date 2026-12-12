package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseToolVersion(t *testing.T) {
	for in, want := range map[string]string{
		"git version 2.47.0.windows.1":                  "2.47.0",
		"gh version 2.76.0 (2025-06-01)\nhttps://x.y/z": "2.76.0",
		"git version 2.9":                               "2.9",
		"":                                              "",
		"nothing here":                                  "",
	} {
		if got := parseToolVersion(in); got != want {
			t.Errorf("%q: got %q want %q", in, got, want)
		}
	}
}

func TestAgentStateReadsTheExitCode(t *testing.T) {
	if ok, note := agentState("256 SHA256:a x (ED25519)\n", nil); !ok || note != "1 key" {
		t.Fatalf("one key: %v %q", ok, note)
	}
	if ok, note := agentState("a\nb\n\nc\n", nil); !ok || note != "3 keys" {
		t.Fatalf("three keys: %v %q", ok, note)
	}
	one := exec.Command("git", "config", "--get", "no.such.key")
	err := one.Run()
	var ee *exec.ExitError
	if !errors.As(err, &ee) || ee.ExitCode() != 1 {
		t.Skip("this Git does not exit with 1 for a missing key")
	}
	if ok, note := agentState("", err); !ok || note != "no keys" {
		t.Fatalf("exit 1 is an agent without keys: %v %q", ok, note)
	}
	if ok, note := agentState("", exec.ErrNotFound); ok || note != "not running" {
		t.Fatalf("any other failure is no agent: %v %q", ok, note)
	}
}

func commitAt(t *testing.T, r, name, text, title, date string) {
	t.Helper()
	write(t, r, name, text)
	mustGit(t, "-C", r, "add", "--", name)
	mustGit(t, "-C", r, "-c", "user.name=Ann Author", "-c", "user.email=ann@example.com", "commit", "-q", "-m", title, "--date="+date)
}

func TestRecentCommitsAcrossProjectsNewestFirst(t *testing.T) {
	home := gitEnv(t)
	a := newRepo(t, filepath.Join(home, "alpha"), "a")
	b := newRepo(t, filepath.Join(home, "beta"), "b")
	commitAt(t, a, "a", "1\n", "alpha old", "2030-01-01T10:00:00Z")
	commitAt(t, b, "b", "1\n", "beta middle", "2030-06-01T10:00:00Z")
	commitAt(t, a, "a", "2\n", "alpha newest", "2030-12-01T10:00:00Z")
	empty := filepath.Join(home, "empty")
	mustGit(t, "init", "-q", empty)
	notGit := filepath.Join(home, "plain")
	os.MkdirAll(notGit, 0o700)

	got := recentCommits([]string{a, b, empty, notGit, filepath.Join(home, "gone")}, 3, 3)
	if len(got) != 3 {
		t.Fatalf("limit 3, got %d: %+v", len(got), got)
	}
	if got[0].Subject != "alpha newest" || got[0].Name != "alpha" || got[0].Author != "Ann Author" || got[0].Email != "ann@example.com" || got[0].Path != a || len(got[0].Hash) != 40 {
		t.Fatalf("first: %+v", got[0])
	}
	if got[1].Subject != "beta middle" || got[2].Subject != "alpha old" {
		t.Fatalf("order: %+v", got)
	}
	for i := 1; i < len(got); i++ {
		if got[i].At > got[i-1].At {
			t.Fatalf("not newest first: %+v", got)
		}
	}
}

func TestRecentCommitsTakesOnlyTheNewestPerProject(t *testing.T) {
	home := gitEnv(t)
	a := newRepo(t, filepath.Join(home, "alpha"), "a")
	for i, d := range []string{"2030-02-01T10:00:00Z", "2030-03-01T10:00:00Z", "2030-04-01T10:00:00Z"} {
		commitAt(t, a, "a", strings.Repeat("x", i+1)+"\n", "c"+d[5:7], d)
	}
	got := recentCommits([]string{a}, 2, 10)
	if len(got) != 2 || got[0].Subject != "c04" || got[1].Subject != "c03" {
		t.Fatalf("%+v", got)
	}
}

func TestDashboardInfoHasGitAndTheFourTools(t *testing.T) {
	gitEnv(t)
	info := dashboardInfo(nil)
	tools, ok := info["tools"].([]Tool)
	if !ok || len(tools) != 4 {
		t.Fatalf("%+v", info["tools"])
	}
	ids := []string{}
	for _, x := range tools {
		ids = append(ids, x.ID)
	}
	if strings.Join(ids, ",") != "git,gh,ssh-agent,credential-helper" {
		t.Fatalf("ids %v", ids)
	}
	if !tools[0].OK || tools[0].Version == "" {
		t.Fatalf("git: %+v", tools[0])
	}
	if recent, ok := info["recent"].([]Recent); !ok || len(recent) != 0 {
		t.Fatalf("recent: %+v", info["recent"])
	}
}

func TestDashboardInfoThroughTheActionKnowsOnlyRegisteredProjects(t *testing.T) {
	home := gitEnv(t)
	a := newRepo(t, filepath.Join(home, "alpha"), "a")
	other := newRepo(t, filepath.Join(home, "other"), "o")
	if err := saveConfig(Config{Repos: []string{a}}); err != nil {
		t.Fatal(err)
	}
	res, err := slow("dashboard-info", request{})
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range res["recent"].([]Recent) {
		if r.Path == other {
			t.Fatal("a project that is not registered must not be read")
		}
	}
	if len(res["recent"].([]Recent)) != 1 {
		t.Fatalf("%+v", res["recent"])
	}
}
