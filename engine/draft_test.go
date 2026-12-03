package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// fakeTools puts a fake ssh-keygen and a git wrapper first in PATH. The wrapper only records
// `git credential-manager ...` calls and passes everything else to the real git.
func fakeTools(t *testing.T) (log string) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("uses shell scripts")
	}
	realGit, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not installed")
	}
	bin := t.TempDir()
	log = filepath.Join(t.TempDir(), "calls.log")
	write := func(name, body string) {
		if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\n"+body), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	write("git", "if [ \"$1\" = credential-manager ]; then echo \"$@\" >> '"+log+"'; exit 0; fi\nexec '"+realGit+"' \"$@\"\n")
	// ssh-keygen -t ed25519 -f KEY -N "" -C COMMENT
	write("ssh-keygen", "while [ $# -gt 0 ]; do case \"$1\" in -f) k=\"$2\"; shift;; -C) c=\"$2\"; shift;; esac; shift; done\necho PRIVATE > \"$k\"\necho \"ssh-ed25519 AAAAFAKE $c\" > \"$k.pub\"\n")
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".c"))
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	return log
}

func profilesSaved(t *testing.T) int {
	t.Helper()
	c, err := loadConfig()
	if err != nil {
		t.Fatal(err)
	}
	return len(c.Profiles)
}

func TestDraftKeygenMakesAKeyWithoutSavingAnything(t *testing.T) {
	fakeTools(t)
	res, err := slow("keygen", request{Profile: Profile{Username: "bob", Email: "bob@example.com"}})
	if err != nil {
		t.Fatal(err)
	}
	key, _ := res["sshKey"].(string)
	if !strings.HasSuffix(key, "ghm_bob") {
		t.Fatalf("key path %q", key)
	}
	if pub, _ := res["publicKey"].(string); !strings.Contains(pub, "ssh-ed25519") || !strings.Contains(pub, "bob@example.com") {
		t.Fatalf("public key %q", pub)
	}
	if _, ok := res["profiles"]; ok {
		t.Fatal("a draft answer must not look like a full state")
	}
	if n := profilesSaved(t); n != 0 {
		t.Fatalf("%d accounts saved by a draft", n)
	}
	// asking again reuses the same key
	again, err := slow("keygen", request{Profile: Profile{Username: "bob"}})
	if err != nil || again["sshKey"] != key {
		t.Fatal(again, err)
	}
	if b, _ := os.ReadFile(key); !strings.Contains(string(b), "PRIVATE") {
		t.Fatal("key was not kept")
	}
}

func TestDraftLoginUsesOnlyTheUsername(t *testing.T) {
	log := fakeTools(t)
	if _, err := slow("login", request{Profile: Profile{Username: "bob"}}); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(log)
	if !strings.Contains(string(b), "github login --username bob --browser") {
		t.Fatalf("calls: %q", b)
	}
	if n := profilesSaved(t); n != 0 {
		t.Fatalf("%d accounts saved", n)
	}
}

func TestDraftRefusesBadInput(t *testing.T) {
	log := fakeTools(t)
	dir := t.TempDir()
	pubOnly := filepath.Join(dir, "id.pub")
	os.WriteFile(pubOnly, []byte("x"), 0o600)
	for _, c := range []struct {
		name string
		p    Profile
		want string
	}{
		{"login", Profile{Username: "not an@email.com"}, "GitHub username"},
		{"login", Profile{Username: "--force"}, "GitHub username"},
		{"keygen", Profile{Username: ""}, "GitHub username"},
		{"gh-login", Profile{Username: "bob;rm"}, "GitHub username"},
		{"test-ssh", Profile{Username: "bob", SSHKey: filepath.Join(dir, "missing")}, "not found"},
		{"test-ssh", Profile{Username: "bob", SSHKey: dir}, "not found"},
		{"test-ssh", Profile{Username: "bob", SSHKey: pubOnly}, "private key"},
		{"keygen", Profile{Username: "bob", Email: "a@b.c\nx"}, "line breaks"},
	} {
		_, err := slow(c.name, request{Profile: c.p})
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s %+v: err=%v, want %q", c.name, c.p, err, c.want)
		}
	}
	if b, _ := os.ReadFile(log); len(b) != 0 {
		t.Fatalf("a refused request still ran a tool: %q", b)
	}
}

func TestOnlySignInStepsWorkWithoutAnAccount(t *testing.T) {
	fakeTools(t)
	for _, name := range []string{"logout", "gh-logout"} {
		if _, err := slow(name, request{Profile: Profile{Username: "bob"}}); err == nil || !strings.Contains(err.Error(), "account not found") {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := slow("login", request{ID: "nope", Profile: Profile{Username: "bob"}}); err == nil || !strings.Contains(err.Error(), "account not found") {
		t.Errorf("an unknown id must not fall back to a draft: %v", err)
	}
}
