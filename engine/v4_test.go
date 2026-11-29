package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestStatusExportTray(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".c"))
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")

	remote, repo := filepath.Join(home, "r.git"), filepath.Join(home, "repo")
	mustGit(t, "init", "-q", "--bare", remote)
	mustGit(t, "clone", "-q", remote, repo)
	commit := func() {
		mustGit(t, "-C", repo, "-c", "user.name=a", "-c", "user.email=a@b", "commit", "-q", "--allow-empty", "-m", "x")
	}
	mustGit(t, "-C", repo, "checkout", "-q", "-b", "main")
	commit()
	mustGit(t, "-C", repo, "push", "-q", "-u", "origin", "main")
	commit()
	os.WriteFile(filepath.Join(repo, "new file.txt"), []byte("x"), 0o600)
	s := gitStatuses([]string{repo, filepath.Join(home, "missing")})
	if len(s) != 1 || s[repo] != (GitStatus{Branch: "main", Changed: 1, Ahead: 1, Upstream: true}) {
		t.Fatalf("%+v", s)
	}

	src := Config{
		Profiles: []Profile{{ID: "a", Username: "github-1", Name: "A", Email: "a@x.com", SSHKey: "/nope/key"}, {ID: "b", Username: "github-2", Name: "B", Email: "b@x.com"}},
		Rules:    []Rule{{Type: "owner", Value: "acme", Account: "a"}, {Type: "folder", Value: "/does/not/exist", Account: "b"}},
	}
	raw, _ := json.Marshal(exportData(src))
	dst := Config{Profiles: []Profile{{ID: "z", Username: "GitHub-2", Name: "Mine", Email: "m@x.com"}}}
	a, r, notes, err := importData(&dst, append([]byte("\xef\xbb\xbf"), raw...))
	if err != nil || a != 1 || r != 1 || len(notes) != 3 {
		t.Fatal(a, r, notes, err)
	}
	if dst.Profiles[0].Name != "Mine" || dst.Profiles[1].SSHKey != "" || dst.Rules[0].Account != dst.Profiles[1].ID {
		t.Fatalf("%+v", dst)
	}
	if _, _, _, err := importData(&dst, []byte(`{"profiles":[]}`)); err == nil {
		t.Fatal("accepted a foreign file")
	}

	if err := saveConfig(Config{Lang: "ar", Profiles: dst.Profiles}); err != nil {
		t.Fatal(err)
	}
	items, rtl := trayMenu(func() {}, func() {}, func(err error) { t.Fatal(err) })
	if !rtl || len(items) != 6 {
		t.Fatal(rtl, len(items))
	}
	items[3].Action() // switch the default from the tray
	if u, _ := get("", credKey); !strings.EqualFold(u, "github-1") {
		t.Fatal(u)
	}
}
