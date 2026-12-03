package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func mustGit(t *testing.T, a ...string) string {
	t.Helper()
	s, err := git(a...)
	if err != nil {
		t.Fatalf("git %v: %v", a, err)
	}
	return s
}

// credentialUser returns the user name git hands to the credential helper inside repo.
func credentialUser(t *testing.T, repo string) string {
	t.Helper()
	c := exec.Command("git", "-C", repo, "-c", `credential.helper=!f() { echo password=x; }; f`, "credential", "fill")
	c.Stdin = strings.NewReader("protocol=https\nhost=github.com\n\n")
	c.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0")
	out, _ := c.CombinedOutput()
	for _, l := range strings.Split(string(out), "\n") {
		if v, ok := strings.CutPrefix(l, "username="); ok {
			return v
		}
	}
	return ""
}

func TestFlow(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".xdg"))
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	mk := func(name, url string) string {
		p := filepath.Join(home, "code dir", name)
		mustGit(t, "init", "-q", p)
		mustGit(t, "-C", p, "remote", "add", "origin", url)
		return p
	}
	a := mk("project-A", "https://old:secret@github.com/me/a.git")
	b := mk("project-B", "git@github-work:me/b.git")
	mk("other", "https://gitlab.com/me/c.git")
	mustGit(t, "-C", a, "config", "user.email", "before@x.com")

	if got := scan([]string{home}, 0); len(got) != 2 {
		t.Fatalf("scan: %v", got)
	}
	key := filepath.Join(home, "it's a key")
	one := Profile{ID: "1", Username: "github-1", Name: "One", Email: "1@x.com", SSHKey: key}
	three := Profile{ID: "3", Username: "github-3", Name: "Three", Email: "3@x.com"}

	if err := assign("", one); err != nil {
		t.Fatal(err)
	}
	if u := credentialUser(t, b); u != "github-1" {
		t.Fatalf("default user = %q", u)
	}
	if err := assign(a, three); err != nil {
		t.Fatal(err)
	}
	if u := credentialUser(t, a); u != "github-3" {
		t.Fatalf("project user = %q", u)
	}
	if u := mustGit(t, "-C", a, "remote", "get-url", "origin"); u != "https://github.com/me/a.git" {
		t.Fatalf("url %q", u)
	}
	if s := mustGit(t, "-C", a, "config", "core.sshCommand"); s != "ssh" {
		t.Fatalf("keyless profile must not inherit default key: %q", s)
	}
	if err := assign(b, one); err != nil {
		t.Fatal(err)
	}
	if u := mustGit(t, "-C", b, "remote", "get-url", "origin"); u != "git@github.com:me/b.git" {
		t.Fatalf("url %q", u)
	}
	// the quoted key path must survive the shell git uses
	cmd := mustGit(t, "-C", b, "config", "core.sshCommand")
	out, err := exec.Command("sh", "-c", `printf '%s\n' `+strings.TrimPrefix(cmd, "ssh ")).Output()
	if err != nil || !strings.Contains(string(out), key+"\n") {
		t.Fatalf("quoting %q %v", out, err)
	}
	// switching accounts then going back to default restores the original values
	if err := assign(a, one); err != nil {
		t.Fatal(err)
	}
	if err := unassign(a); err != nil {
		t.Fatal(err)
	}
	if e := mustGit(t, "-C", a, "config", "user.email"); e != "before@x.com" {
		t.Fatalf("restore: %q", e)
	}
	if u := credentialUser(t, a); u != "github-1" {
		t.Fatalf("after unassign user = %q", u)
	}
	if err := assign("", three); err != nil {
		t.Fatal(err)
	}
	if u := credentialUser(t, a); u != "github-3" {
		t.Fatalf("switched default = %q", u)
	}
	if _, ok := get("", "core.sshCommand"); ok {
		t.Fatal("old default key left behind")
	}
	if _, err := os.Stat(filepath.Join(a, ".git", "config.ghm-backup")); err != nil {
		t.Fatal("no backup")
	}
}
