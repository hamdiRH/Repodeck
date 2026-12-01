package main

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func newRepo(t *testing.T, path string, files ...string) string {
	mustGit(t, "init", "-q", path)
	for _, f := range files {
		write(t, path, f, f+" original content long enough for rename detection\n")
	}
	mustGit(t, "-C", path, "add", "-A")
	mustGit(t, "-C", path, "commit", "-qm", "base")
	return path
}

func head(t *testing.T, repo string) string { return mustGit(t, "-C", repo, "rev-parse", "HEAD") }

func TestNeverCommitsMoreThanTicked(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), ".env", "a")
	before := head(t, r)

	mustGit(t, "-C", r, "rm", "-q", "--cached", ".env")
	write(t, r, ".env", "NEW SECRET\n")
	if commit(r, []string{".env"}, "x", "") == nil || head(t, r) != before {
		t.Fatal("untracked file committed again")
	}
	write(t, r, ".gitignore", ".env\n")
	if commit(r, []string{".env", ".gitignore"}, "x", "") == nil || head(t, r) != before {
		t.Fatal("ignored secret committed")
	}
	mustGit(t, "-C", r, "reset", "-q")
	os.Remove(filepath.Join(r, ".gitignore"))
	mustGit(t, "-C", r, "checkout", "-q", "--", ".env")

	mustGit(t, "-C", r, "mv", "a", "b")
	write(t, r, "a", "unrelated\n")
	if commit(r, []string{"b"}, "x", "") == nil || head(t, r) != before {
		t.Fatal("unticked file committed with a rename")
	}

	mustGit(t, "-C", r, "reset", "-q", "--hard")
	os.Remove(filepath.Join(r, "b"))
	mustGit(t, "-C", r, "config", "status.renames", "copies")
	text, _ := os.ReadFile(filepath.Join(r, "a"))
	write(t, r, "copy", string(text))
	write(t, r, "a", string(text)+"edit\n")
	mustGit(t, "-C", r, "add", "-A")
	list, _ := changes(r)
	if err := commit(r, []string{"copy"}, "x", ""); err != nil {
		t.Fatal(names(list), err)
	}
	if left, _ := changes(r); !slices.Equal(names(left), []string{"M a"}) {
		t.Fatal("the original of a copy was committed", names(left))
	}
}

func TestPushTargetAndGuards(t *testing.T) {
	home := gitEnv(t)
	origin, up := filepath.Join(home, "origin.git"), filepath.Join(home, "up.git")
	mustGit(t, "init", "-q", "--bare", origin)
	mustGit(t, "init", "-q", "--bare", up)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	mustGit(t, "-C", r, "remote", "add", "origin", origin)
	mustGit(t, "-C", r, "remote", "add", "up", up)
	mustGit(t, "-C", r, "config", "push.default", "matching")
	mustGit(t, "-C", r, "push", "-q", "origin", "main")
	mustGit(t, "-C", r, "branch", "-q", "--set-upstream-to=origin/main")
	mustGit(t, "-C", r, "checkout", "-q", "-b", "other")
	mustGit(t, "-C", r, "push", "-q", "origin", "other")
	mustGit(t, "-C", r, "commit", "-q", "--allow-empty", "-m", "private")
	mustGit(t, "-C", r, "checkout", "-q", "main")
	published := mustGit(t, "-C", origin, "rev-parse", "other")
	if err := push(r); err != nil || mustGit(t, "-C", origin, "rev-parse", "other") != published {
		t.Fatal("another branch was pushed", err)
	}

	mustGit(t, "-C", r, "checkout", "-q", "-b", "feat")
	mustGit(t, "-C", r, "push", "-q", "-u", "up", "feat")
	mustGit(t, "-C", up, "branch", "-q", "-D", "feat")
	mustGit(t, "-C", r, "fetch", "-q", "--all", "--prune")
	if err := push(r); err != nil {
		t.Fatal(err)
	}
	if mustGit(t, "-C", up, "branch", "--list", "feat") == "" || mustGit(t, "-C", origin, "branch", "--list", "feat") != "" {
		t.Fatal("pushed to the wrong remote")
	}

	mustGit(t, "-C", r, "checkout", "-q", "-b", "side", "--track", "origin/main")
	if err := push(r); err == nil || !strings.Contains(err.Error(), "another name") {
		t.Fatal("pushed a branch into a differently named one", err)
	}

	// a stale view must not act
	if _, err := gitAction("git-sync", r, gitRequest{Op: "pull", Branch: "main"}); err == nil || !strings.Contains(err.Error(), "changed") {
		t.Fatal(err)
	}
	if _, err := gitAction("git-sync", r, gitRequest{Op: "abort", Branch: "side", Operation: "merge"}); err == nil {
		t.Fatal("stale abort")
	}
	// a plain folder inside a repository is not that repository
	inner := filepath.Join(r, "inner")
	os.Mkdir(inner, 0o700)
	if _, err := gitAction("git-view", inner, gitRequest{}); err == nil {
		t.Fatal("used the parent repository")
	}
	if _, ok := describe(inner); ok {
		t.Fatal("described the parent repository")
	}

	// autostash settings must not hide a conflict behind "Pulled"
	other := filepath.Join(home, "clone")
	mustGit(t, "clone", "-q", origin, other)
	mustGit(t, "-C", r, "checkout", "-q", "main")
	write(t, other, "f", "theirs\n")
	mustGit(t, "-C", other, "commit", "-qam", "theirs")
	mustGit(t, "-C", other, "push", "-q")
	mustGit(t, "-C", r, "config", "merge.autoStash", "true")
	mustGit(t, "-C", r, "config", "rebase.autoStash", "true")
	write(t, r, "f", "my unsaved work\n")
	if _, err := syncRepo(r, "pull"); err == nil {
		t.Fatal("pull over unsaved work must stop")
	}
	if b, _ := os.ReadFile(filepath.Join(r, "f")); string(b) != "my unsaved work\n" || mustGit(t, "-C", r, "stash", "list") != "" {
		t.Fatal("unsaved work was moved")
	}
}
