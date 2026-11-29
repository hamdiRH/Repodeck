package main

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func gitEnv(t *testing.T) string {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".c"))
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	mustGit(t, "config", "--global", "user.name", "T")
	mustGit(t, "config", "--global", "user.email", "t@x.com")
	mustGit(t, "config", "--global", "init.defaultBranch", "main")
	return home
}

func write(t *testing.T, repo, name, text string) {
	t.Helper()
	p := filepath.Join(repo, name)
	os.MkdirAll(filepath.Dir(p), 0o700)
	if err := os.WriteFile(p, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

func names(list []Change) (s []string) {
	for _, c := range list {
		s = append(s, c.Code+" "+c.Path)
	}
	slices.Sort(s)
	return
}

func TestSelectedCommit(t *testing.T) {
	home := gitEnv(t)
	repo := filepath.Join(home, "r")
	mustGit(t, "init", "-q", repo)
	write(t, repo, "first.txt", "1\n")
	v, err := view(repo, 0) // no commits yet
	if err != nil || len(v.Commits) != 0 || v.Branch != "main" {
		t.Fatal(v, err)
	}
	if err := commit(repo, []string{"first.txt"}, "first", ""); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{"gone.txt", "moved.txt", "keep.txt", "staged-gone.txt"} {
		write(t, repo, f, f+" content that is long enough to detect a rename\n")
	}
	mustGit(t, "-C", repo, "add", "-A")
	mustGit(t, "-C", repo, "commit", "-qm", "base")

	os.Remove(filepath.Join(repo, "gone.txt"))
	mustGit(t, "-C", repo, "mv", "moved.txt", "new name.txt")
	mustGit(t, "-C", repo, "rm", "-q", "staged-gone.txt")
	write(t, repo, "keep.txt", "changed\n")
	mustGit(t, "-C", repo, "add", "keep.txt") // staged but NOT chosen
	write(t, repo, "sub dir/*.txt é", "odd name\n")
	write(t, repo, "other.txt", "not chosen\n")

	chosen := []string{"gone.txt", "new name.txt", "staged-gone.txt", "sub dir/*.txt é"}
	if err := commit(repo, chosen, "# title", "line one\n\n# kept"); err != nil {
		t.Fatal(err)
	}
	left, _ := changes(repo)
	if got := names(left); !slices.Equal(got, []string{"? other.txt", "M keep.txt"}) {
		t.Fatal("left over", got)
	}
	log, _ := read(repo, "log", "-1", "--format=%B")
	if !strings.HasPrefix(log, "# title\n\nline one") || !strings.Contains(log, "# kept") {
		t.Fatalf("%q", log)
	}
	head := strings.TrimSpace(mustGit(t, "-C", repo, "rev-parse", "HEAD"))
	info, err := commitInfo(repo, head)
	if err != nil || !slices.Equal(names(info.Files), []string{"A sub dir/*.txt é", "D gone.txt", "D staged-gone.txt", "R new name.txt"}) {
		t.Fatal(names(info.Files), err)
	}
	if d, err := diffOf(repo, head, "sub dir/*.txt é"); err != nil || !strings.Contains(d, "+odd name") {
		t.Fatal(d, err)
	}
	if d, err := diffOf(repo, "", "other.txt"); err != nil || d != "+not chosen" {
		t.Fatal(d, err)
	}
	if d, err := diffOf(repo, "", "keep.txt"); err != nil || !strings.Contains(d, "+changed") {
		t.Fatal(d, err)
	}
	for _, bad := range []string{"../.gitconfig", "/etc/passwd", "first.txt"} {
		if _, err := diffOf(repo, "", bad); err == nil {
			t.Fatal("read", bad)
		}
	}
	if _, err := commitInfo(repo, "--all"); err == nil {
		t.Fatal("bad hash accepted")
	}
	if commit(repo, []string{"nope"}, "x", "") == nil || commit(repo, []string{"other.txt"}, "  ", "") == nil || commit(repo, nil, "x", "") == nil {
		t.Fatal("invalid commit accepted")
	}
}

func TestSyncDivergedAndConflict(t *testing.T) {
	home := gitEnv(t)
	remote, a, b := filepath.Join(home, "remote.git"), filepath.Join(home, "a"), filepath.Join(home, "b")
	mustGit(t, "init", "-q", "--bare", remote)
	mustGit(t, "clone", "-q", remote, a)
	write(t, a, "f.txt", "base\n")
	if err := commit(a, []string{"f.txt"}, "base", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := syncRepo(a, "push"); err != nil { // no upstream yet
		t.Fatal(err)
	}
	mustGit(t, "clone", "-q", remote, b)
	change := func(repo, file, text string) {
		write(t, repo, file, text)
		if err := commit(repo, []string{file}, "edit "+text, ""); err != nil {
			t.Fatal(err)
		}
	}
	change(b, "f.txt", "from b\n")
	if _, err := syncRepo(b, "push"); err != nil {
		t.Fatal(err)
	}
	change(a, "f.txt", "from a\n")
	if _, err := syncRepo(a, "push"); err == nil {
		t.Fatal("push should be rejected, not forced")
	}
	before := mustGit(t, "-C", a, "rev-parse", "HEAD")
	r, err := syncRepo(a, "pull")
	if err != nil || !r.Diverged || mustGit(t, "-C", a, "rev-parse", "HEAD") != before {
		t.Fatal("pull must stop when diverged", r, err)
	}
	for _, how := range []string{"pull-merge", "pull-rebase"} {
		r, err = syncRepo(a, how)
		if err != nil || !strings.Contains(r.Message, "Conflicts") {
			t.Fatal(how, r, err)
		}
		v, _ := view(a, 0)
		if v.Operation != strings.TrimPrefix(how, "pull-") || !slices.Equal(names(v.Changes), []string{"U f.txt"}) {
			t.Fatal(how, v.Operation, names(v.Changes))
		}
		if commit(a, []string{"f.txt"}, "x", "") == nil {
			t.Fatal("committed with conflicts")
		}
		if _, err := syncRepo(a, "abort"); err != nil || mustGit(t, "-C", a, "rev-parse", "HEAD") != before {
			t.Fatal(how, "abort", err)
		}
	}
	if refs := mustGit(t, "-C", a, "for-each-ref", "refs/ghm-backup"); strings.Count(refs, "\n") != 1 {
		t.Fatal("restore points", refs)
	}
	// resolve a merge and commit it
	syncRepo(a, "pull-merge")
	write(t, a, "f.txt", "both\n")
	mustGit(t, "-C", a, "add", "f.txt")
	if err := commit(a, []string{"f.txt"}, "merged", ""); err != nil {
		t.Fatal(err)
	}
	v, _ := view(a, 0)
	if v.Operation != "" || v.Ahead != 2 || v.Behind != 0 || len(v.Commits[0].Parents) != 2 || v.Width != 2 {
		t.Fatalf("%+v", v)
	}
	for _, c := range v.Commits {
		if strings.Contains(strings.Join(c.Refs, " "), "ghm-backup") {
			t.Fatal("restore points must stay out of the graph")
		}
	}
}

func TestLayout(t *testing.T) {
	c := []Commit{{Hash: "m", Parents: []string{"a", "b"}}, {Hash: "b", Parents: []string{"r"}}, {Hash: "a", Parents: []string{"r"}}, {Hash: "r"}}
	if w := layout(c); w != 2 || c[0].Col != 0 || c[1].Col != 1 || c[2].Col != 0 || c[3].Col != 0 {
		t.Fatal(w, c)
	}
	if !slices.Contains(c[3].Lines, [4]int{1, 0, 0, 1}) {
		t.Fatal("branch must join its parent", c[3].Lines)
	}
}
