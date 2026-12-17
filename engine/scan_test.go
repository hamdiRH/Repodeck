package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// fakeRepo makes a folder that Git accepts as a repository, with an optional "origin" remote.
func fakeRepo(t *testing.T, dir, remote string) {
	t.Helper()
	g := filepath.Join(dir, ".git")
	for _, d := range []string{g, filepath.Join(g, "objects"), filepath.Join(g, "refs")} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	cfg := "[core]\n\trepositoryformatversion = 0\n"
	if remote != "" {
		cfg += "[remote \"origin\"]\n\turl = " + remote + "\n"
	}
	os.WriteFile(filepath.Join(g, "HEAD"), []byte("ref: refs/heads/main\n"), 0o644)
	os.WriteFile(filepath.Join(g, "config"), []byte(cfg), 0o644)
}

func isolatedGit(t *testing.T) {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_CONFIG_GLOBAL", filepath.Join(home, ".gitconfig"))
}

func TestScanDepthOr(t *testing.T) {
	for _, c := range []struct{ want, saved, out int }{{0, 0, 5}, {3, 0, 3}, {0, 7, 7}, {2, 7, 2}, {99, 0, 12}, {0, 99, 12}, {-4, 0, 5}} {
		if got := scanDepthOr(c.want, c.saved); got != c.out {
			t.Errorf("scanDepthOr(%d,%d)=%d, want %d", c.want, c.saved, got, c.out)
		}
	}
}

func TestScanStopsAtTheDepthAndKeepsOnlyGitHubProjects(t *testing.T) {
	isolatedGit(t)
	root := t.TempDir()
	make := func(rel, remote string) string {
		p := filepath.Join(root, filepath.FromSlash(rel))
		fakeRepo(t, p, remote)
		return p
	}
	one := make("a", "https://github.com/o/a")                                // depth 1
	two := make("x/b", "git@github.com:o/b.git")                              // depth 2
	three := make("x/y/c", "https://github.com/o/c")                          // depth 3
	make("x/y/z/d", "https://github.com/o/d")                                 // depth 4
	make("nogh", "https://gitlab.com/o/nogh")                                 // not GitHub
	make("local", "")                                                         // no remote
	make("node_modules/pkg", "https://github.com/o/pkg")                      // skipped folder
	nested := make("x/e", "https://github.com/o/e")                           // repo...
	fakeRepo(t, filepath.Join(nested, "inner"), "https://github.com/o/inner") // ...with a repo inside: only the outer one counts

	got := scan([]string{root}, 3)
	want := []string{one, two, three, nested}
	if !sameSet(got, want) {
		t.Fatalf("depth 3: got %v\nwant %v", got, want)
	}
	if got := scan([]string{root}, 1); !sameSet(got, []string{one}) {
		t.Fatalf("depth 1: %v", got)
	}
	if got := scan([]string{root}, 4); len(got) != 5 {
		t.Fatalf("depth 4 should add d: %v", got)
	}
}

func sameSet(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for _, x := range a {
		if !hasPath(b, x) {
			return false
		}
	}
	return true
}

func TestScanNeverWritesAnything(t *testing.T) {
	isolatedGit(t)
	root := t.TempDir()
	for i := range 5 {
		fakeRepo(t, filepath.Join(root, fmt.Sprintf("r%d", i)), "https://github.com/o/r")
	}
	snap := func() string {
		var b strings.Builder
		filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
			if i, e := d.Info(); e == nil {
				fmt.Fprintf(&b, "%s %d %d\n", p, i.Size(), i.ModTime().UnixNano())
			}
			return nil
		})
		return b.String()
	}
	before := snap()
	scan([]string{root}, 5)
	if snap() != before {
		t.Fatal("scan changed files")
	}
}

func TestScanFindsOneHundredProjectsQuickly(t *testing.T) {
	isolatedGit(t)
	root := t.TempDir()
	for i := range 100 {
		fakeRepo(t, filepath.Join(root, fmt.Sprintf("group%d", i%10), fmt.Sprintf("repo%d", i)), fmt.Sprintf("https://github.com/o/repo%d", i))
	}
	start := time.Now()
	got := scan([]string{root}, 0)
	if len(got) != 100 {
		t.Fatalf("found %d, want 100", len(got))
	}
	if d := time.Since(start); d > 5*time.Second {
		t.Fatalf("100 projects took %v (limit 5 s)", d)
	}
}

func TestScanProgressCountsAndEnds(t *testing.T) {
	isolatedGit(t)
	root := t.TempDir()
	fakeRepo(t, filepath.Join(root, "a"), "https://github.com/o/a")
	fakeRepo(t, filepath.Join(root, "b"), "https://gitlab.com/o/b")
	os.MkdirAll(filepath.Join(root, "empty"), 0o755)
	scan([]string{root}, 0)
	p := scanProgress()
	if p["running"] != false {
		t.Fatal("still running after the scan")
	}
	if p["found"] != int64(2) { // counted before the GitHub filter
		t.Fatalf("found %v", p["found"])
	}
	if v := p["visited"].(int64); v < 4 { // root, a, b, empty
		t.Fatalf("visited %v", v)
	}
	if p["folder"] != filepath.Clean(root) {
		t.Fatalf("folder %v", p["folder"])
	}
}

func TestScanActionReportsNewProjectsAndSavesTheDepth(t *testing.T) {
	isolatedGit(t)
	t.Setenv("APPDATA", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	root := t.TempDir()
	fakeRepo(t, filepath.Join(root, "a"), "https://github.com/o/a")
	fakeRepo(t, filepath.Join(root, "g", "b"), "https://github.com/o/b")
	res, err := action("scan", request{Folders: []string{root}, Depth: 1})
	if err != nil {
		t.Fatal(err)
	}
	if res["added"] != 1 || res["scanDepth"] != 1 {
		t.Fatalf("added=%v depth=%v", res["added"], res["scanDepth"])
	}
	paths, _ := res["addedPaths"].([]string)
	if len(paths) != 1 || !samePath(paths[0], filepath.Join(root, "a")) {
		t.Fatalf("addedPaths %v", paths)
	}
	// a second scan with a deeper limit adds only the new one; the depth is remembered when none is sent
	res, err = action("scan", request{Folders: []string{root}, Depth: 2})
	if err != nil || res["added"] != 1 {
		t.Fatalf("second scan: %v %v", res["added"], err)
	}
	res, err = action("scan", request{Folders: []string{root}})
	if err != nil || res["added"] != 0 || res["scanDepth"] != 2 {
		t.Fatalf("third scan: added=%v depth=%v err=%v", res["added"], res["scanDepth"], err)
	}
	if _, err := action("scan", request{Folders: []string{filepath.Join(root, "nope")}}); err == nil || !strings.Contains(err.Error(), "folder not found") {
		t.Fatalf("missing folder: %v", err)
	}
}

func TestScanProgressHasOneRowPerFolderWithFoundCountsAndNewOnes(t *testing.T) {
	isolatedGit(t)
	a, b := t.TempDir(), t.TempDir()
	fakeRepo(t, filepath.Join(a, "one"), "https://github.com/o/one")
	fakeRepo(t, filepath.Join(a, "two"), "https://github.com/o/two")
	fakeRepo(t, filepath.Join(b, "three"), "https://github.com/o/three")
	progress.mu.Lock()
	progress.known = []string{filepath.Join(a, "one")}
	progress.mu.Unlock()
	scan([]string{a, b}, 0)
	p := scanProgress()
	rows := p["rows"].([]scanRow)
	if len(rows) != 2 || rows[0].Folder != filepath.Clean(a) || rows[0].Found != 2 || rows[1].Found != 1 {
		t.Fatalf("rows %+v", rows)
	}
	for _, r := range rows {
		if r.State != "done" {
			t.Fatalf("row not done: %+v", r)
		}
	}
	if p["found"] != int64(3) || p["new"] != int64(2) {
		t.Fatalf("found %v new %v", p["found"], p["new"])
	}
	if p["stopped"] != false {
		t.Fatal("stopped without a stop")
	}
}

func TestScanStopEndsTheWalkAndKeepsWhatWasFound(t *testing.T) {
	isolatedGit(t)
	a, b := t.TempDir(), t.TempDir()
	fakeRepo(t, filepath.Join(a, "one"), "https://github.com/o/one")
	fakeRepo(t, filepath.Join(b, "two"), "https://github.com/o/two")
	scanStop() // nothing runs: it must not leave a stop behind for the next scan
	if scanProgress()["stopped"] == true {
		t.Fatal("a stop with no scan running was kept")
	}
	scanStep = func(p string) {
		if filepath.Base(p) == "one" {
			scanStop() // the user presses Stop while the first folder is walked
		}
	}
	defer func() { scanStep = nil }()
	got := scan([]string{a, b}, 0)
	if len(got) != 1 || filepath.Base(got[0]) != "one" {
		t.Fatalf("kept %v, want only the project found before Stop", got)
	}
	p := scanProgress()
	rows := p["rows"].([]scanRow)
	if p["stopped"] != true || rows[0].State != "done" || rows[1].State != "waiting" {
		t.Fatalf("stopped %v rows %+v", p["stopped"], rows)
	}
	scanStep = nil
	scan([]string{a, b}, 0) // the next scan starts clean
	if scanProgress()["stopped"] != false {
		t.Fatal("the stop leaked into the next scan")
	}
}
