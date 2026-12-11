package main

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func byPath(t *testing.T, r string) map[string]Change {
	t.Helper()
	list, err := changes(r)
	if err != nil {
		t.Fatal(err)
	}
	m := map[string]Change{}
	for _, c := range list {
		m[c.Path] = c
	}
	return m
}

func TestChangesTellStagedFromUnstaged(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "both", "staged", "plain", "gone", "moved")
	write(t, r, "both", "one\n")
	mustGit(t, "-C", r, "add", "both")
	write(t, r, "both", "one\ntwo\n") // staged AND changed again
	write(t, r, "staged", "s\n")
	mustGit(t, "-C", r, "add", "staged")
	write(t, r, "plain", "p\n")
	write(t, r, "fresh.txt", "new\n")
	os.Remove(filepath.Join(r, "gone"))
	mustGit(t, "-C", r, "mv", "moved", "moved2")
	m := byPath(t, r)
	if c := m["both"]; !c.Staged || !c.Unstaged || c.X != "M" || c.Y != "M" {
		t.Fatalf("both: %+v", c)
	}
	if c := m["staged"]; !c.Staged || c.Unstaged || c.X != "M" || c.Y != "" || c.Code != "M" {
		t.Fatalf("staged: %+v", c)
	}
	if c := m["plain"]; c.Staged || !c.Unstaged || c.Y != "M" || c.Code != "M" {
		t.Fatalf("plain: %+v", c)
	}
	if c := m["fresh.txt"]; c.Staged || !c.Unstaged || c.Y != "?" || c.Code != "?" {
		t.Fatalf("new: %+v", c)
	}
	if c := m["gone"]; c.Staged || !c.Unstaged || c.Y != "D" {
		t.Fatalf("gone: %+v", c)
	}
	if c := m["moved2"]; !c.Staged || c.X != "R" || c.Orig != "moved" {
		t.Fatalf("moved: %+v", c)
	}
}

func TestStageAndUnstageRoundTrip(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a", "b", "moved")
	write(t, r, "a", "changed\n")
	write(t, r, "new.txt", "n\n")
	os.Remove(filepath.Join(r, "b"))
	if _, err := stagePaths(r, true, []string{"a", "new.txt", "b"}); err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{"a", "new.txt", "b"} {
		if c := byPath(t, r)[p]; !c.Staged || c.Unstaged {
			t.Fatalf("%s after staging: %+v", p, c)
		}
	}
	// the same again does nothing and is not an error
	if msg, err := stagePaths(r, true, []string{"a"}); err != nil || msg != "Nothing to do" {
		t.Fatalf("%q %v", msg, err)
	}
	if _, err := stagePaths(r, false, []string{"a", "new.txt", "b"}); err != nil {
		t.Fatal(err)
	}
	m := byPath(t, r)
	if c := m["a"]; c.Staged || !c.Unstaged || c.Y != "M" {
		t.Fatalf("a after unstaging: %+v", c)
	}
	if c := m["new.txt"]; c.Staged || c.Y != "?" {
		t.Fatalf("new after unstaging: %+v", c)
	}
	if c := m["b"]; c.Staged || c.Y != "D" {
		t.Fatalf("b after unstaging: %+v", c)
	}
	// a staged rename is unstaged as a whole: both paths go back
	mustGit(t, "-C", r, "mv", "moved", "moved2")
	if _, err := stagePaths(r, false, []string{"moved2"}); err != nil {
		t.Fatal(err)
	}
	m = byPath(t, r)
	if m["moved2"].Staged || m["moved"].Staged || m["moved"].Y != "D" || m["moved2"].Y != "?" {
		t.Fatalf("rename after unstaging: %+v %+v", m["moved"], m["moved2"])
	}
}

func TestStagingRefusals(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a")
	write(t, r, "a", "x\n")
	if _, err := stagePaths(r, true, nil); err == nil {
		t.Fatal("no file chosen must fail")
	}
	if _, err := stagePaths(r, true, []string{"a", "unknown"}); err == nil || !strings.Contains(err.Error(), "changed in the meantime") {
		t.Fatalf("unknown file: %v", err)
	}
	if byPath(t, r)["a"].Staged {
		t.Fatal("a refused request staged something")
	}
	if _, err := stagePaths(r, true, []string{"-A"}); err == nil {
		t.Fatal("an option must not pass as a file name")
	}
}

func TestUnstageInARepositoryWithoutCommits(t *testing.T) {
	home := gitEnv(t)
	r := filepath.Join(home, "empty")
	mustGit(t, "init", "-q", r)
	write(t, r, "a", "x\n")
	if _, err := stagePaths(r, true, []string{"a"}); err != nil {
		t.Fatal(err)
	}
	if !byPath(t, r)["a"].Staged {
		t.Fatal("not staged")
	}
	if _, err := stagePaths(r, false, []string{"a"}); err != nil {
		t.Fatal(err)
	}
	if c := byPath(t, r)["a"]; c.Staged || c.Y != "?" {
		t.Fatalf("%+v", c)
	}
}

func TestStagingNamesWithSpacesAndManyFiles(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a")
	var files []string
	for i := 0; i < 300; i++ {
		name := "dir with space/file " + strings.Repeat("x", 40) + string(rune('a'+i%26)) + "-" + strings.Repeat("y", i%7) + ".txt"
		name = strings.ReplaceAll(name, "/", "/") + string(rune('0'+i/26%10)) + string(rune('0'+i%10))
		write(t, r, name, "n\n")
		files = append(files, name)
	}
	if _, err := stagePaths(r, true, files); err != nil {
		t.Fatal(err)
	}
	if got := len(stagedPaths(r)); got != 300 {
		t.Fatalf("staged %d", got)
	}
}

func TestCommitStagedRecordsOnlyWhatIsStaged(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a", "b")
	write(t, r, "a", "in the commit\n")
	write(t, r, "b", "stays a change\n")
	write(t, r, "c.txt", "stays new\n")
	if err := commitStaged(r, "one", "", false); err == nil || !strings.Contains(err.Error(), "nothing is staged") {
		t.Fatalf("nothing staged: %v", err)
	}
	mustGit(t, "-C", r, "add", "a")
	write(t, r, "a", "in the commit\nand more after staging\n")
	if err := commitStaged(r, "  one  ", "details", false); err != nil {
		t.Fatal(err)
	}
	if got := strings.Fields(mustGit(t, "-C", r, "show", "--name-only", "--format=%s", "HEAD")); !slices.Equal(got, []string{"one", "a"}) {
		t.Fatalf("commit holds %v", got)
	}
	if mustGit(t, "-C", r, "show", "HEAD:a") != "in the commit" {
		t.Fatal("the commit has the later edit of a")
	}
	m := byPath(t, r)
	if !m["a"].Unstaged || m["a"].Staged || !m["b"].Unstaged || m["c.txt"].Y != "?" {
		t.Fatalf("what was not staged must stay: %+v", m)
	}
	if err := commitStaged(r, "", "", false); err == nil {
		t.Fatal("empty title must fail")
	}
	if err := commitStaged(r, "two\nlines", "", false); err == nil {
		t.Fatal("title with a line break must fail")
	}
}

func TestCommitStagedAmendKeepsOrChangesTheMessageOnly(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a")
	before := head(t, r)
	write(t, r, "a", "unstaged edit\n")
	if err := commitStaged(r, "better message", "", true); err != nil { // nothing staged: only the message
		t.Fatal(err)
	}
	if head(t, r) == before || mustGit(t, "-C", r, "log", "-1", "--format=%s") != "better message" {
		t.Fatal("message not changed")
	}
	if !byPath(t, r)["a"].Unstaged {
		t.Fatal("the unstaged edit must stay")
	}
	mustGit(t, "-C", r, "add", "a")
	if err := commitStaged(r, "with the file", "", true); err != nil { // staged file joins the last commit
		t.Fatal(err)
	}
	if mustGit(t, "-C", r, "show", "HEAD:a") != "unstaged edit" {
		t.Fatal("staged file did not join the amended commit")
	}
}

func TestCommitStagedRefusesAmendWhenPushed(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a")
	mustGit(t, "-C", r, "update-ref", "refs/remotes/origin/main", "HEAD")
	if err := commitStaged(r, "x", "", true); err == nil || !strings.Contains(err.Error(), "already on the remote") {
		t.Fatalf("%v", err)
	}
}

func TestDiffSideShowsEachSideOfAPartlyStagedFile(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a")
	write(t, r, "a", "staged line\n")
	mustGit(t, "-C", r, "add", "a")
	write(t, r, "a", "staged line\nunstaged line\n")
	write(t, r, "fresh.txt", "brand new\n")
	st, err := diffSide(r, "a", "staged")
	if err != nil || !strings.Contains(st, "+staged line") || strings.Contains(st, "unstaged line") {
		t.Fatalf("staged side: %v\n%s", err, st)
	}
	un, err := diffSide(r, "a", "unstaged")
	if err != nil || !strings.Contains(un, "+unstaged line") || strings.Contains(un, "+staged line") {
		t.Fatalf("unstaged side: %v\n%s", err, un)
	}
	fresh, err := diffSide(r, "fresh.txt", "unstaged")
	if err != nil || !strings.Contains(fresh, "+brand new") {
		t.Fatalf("new file: %v\n%s", err, fresh)
	}
	if _, err := diffSide(r, "fresh.txt", "staged"); err == nil {
		t.Fatal("an unstaged new file has no staged side")
	}
	if _, err := diffSide(r, "a", "other"); err == nil {
		t.Fatal("unknown side")
	}
	if _, err := diffSide(r, "nothing", "staged"); err == nil {
		t.Fatal("unknown file")
	}
}

func TestGitCommitWithIndexAsksAboutRisksOfStagedFilesOnly(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a")
	write(t, r, ".env", "SECRET=1\n")
	write(t, r, "a", "fine\n")
	mustGit(t, "-C", r, "add", "a")
	res := act(t, r, "git-commit", gitRequest{Index: true, Title: "ok"}) // .env is not staged: no question
	if res["committed"] != true {
		t.Fatalf("%v", res)
	}
	mustGit(t, "-C", r, "add", ".env")
	write(t, r, "a", "again\n")
	mustGit(t, "-C", r, "add", "a")
	res = act(t, r, "git-commit", gitRequest{Index: true, Title: "with secret"})
	if _, asked := res["risks"]; !asked {
		t.Fatalf("expected a question: %v", res)
	}
	res = act(t, r, "git-commit", gitRequest{Index: true, Title: "with secret", Confirmed: true})
	if res["committed"] != true || !strings.Contains(mustGit(t, "-C", r, "show", "--name-only", "--format=", "HEAD"), ".env") {
		t.Fatalf("%v", res)
	}
}

func TestStageThroughTheAction(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a")
	write(t, r, "a", "x\n")
	act(t, r, "git-do", gitRequest{Op: "stage", Files: []string{"a"}})
	if !byPath(t, r)["a"].Staged {
		t.Fatal("not staged")
	}
	act(t, r, "git-do", gitRequest{Op: "unstage", Files: []string{"a"}})
	if byPath(t, r)["a"].Staged {
		t.Fatal("still staged")
	}
	res := act(t, r, "git-diff", gitRequest{File: "a", Mode: "unstaged"})
	if !strings.Contains(res["diff"].(string), "+x") {
		t.Fatalf("%v", res)
	}
}

func TestRevertLinesWorksOnTheUnstagedSide(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a")
	write(t, r, "a", "line one\n")
	mustGit(t, "-C", r, "add", "a")
	write(t, r, "a", "line one\nline two\n")
	d, err := diffSide(r, "a", "unstaged")
	if err != nil {
		t.Fatal(err)
	}
	_, hunks := splitHunks(d)
	if len(hunks) != 1 {
		t.Fatalf("hunks %d", len(hunks))
	}
	if _, err := revertLines(r, "a", hunks[0], nil); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(filepath.Join(r, "a"))
	if string(b) != "line one\n" { // back to the staged version, not to the last commit
		t.Fatalf("file is %q", b)
	}
	if !byPath(t, r)["a"].Staged {
		t.Fatal("the staged change must stay")
	}
}

func sideHunks(t *testing.T, r, file, side string) []string {
	t.Helper()
	d, err := diffSide(r, file, side)
	if err != nil {
		t.Fatal(err)
	}
	_, h := splitHunks(d)
	return h
}

func twoHunkFile(t *testing.T, home string) string {
	r := newRepo(t, filepath.Join(home, "r"), "a")
	var base, edited strings.Builder
	for i := 1; i <= 40; i++ {
		fmt.Fprintf(&base, "line %d\n", i)
		switch i {
		case 3:
			edited.WriteString("line 3 changed\n")
		case 38:
			edited.WriteString("line 38 changed\n")
		default:
			fmt.Fprintf(&edited, "line %d\n", i)
		}
	}
	write(t, r, "a", base.String())
	mustGit(t, "-C", r, "add", "a")
	mustGit(t, "-C", r, "commit", "-q", "-m", "base")
	write(t, r, "a", edited.String())
	return r
}

func TestStageHunkMovesOnlyThatHunkAndUnstageBringsItBack(t *testing.T) {
	home := gitEnv(t)
	r := twoHunkFile(t, home)
	h := sideHunks(t, r, "a", "unstaged")
	if len(h) != 2 {
		t.Fatalf("hunks %d", len(h))
	}
	before, _ := os.ReadFile(filepath.Join(r, "a"))
	if _, err := stageLines(r, "a", h[1], nil, true); err != nil {
		t.Fatal(err)
	}
	after, _ := os.ReadFile(filepath.Join(r, "a"))
	if string(before) != string(after) {
		t.Fatal("the folder must not change")
	}
	c := byPath(t, r)["a"]
	if !c.Staged || !c.Unstaged {
		t.Fatalf("expected both sides, got %+v", c)
	}
	if got := sideHunks(t, r, "a", "staged"); len(got) != 1 || !strings.Contains(got[0], "line 38 changed") {
		t.Fatalf("staged %v", got)
	}
	if got := sideHunks(t, r, "a", "unstaged"); len(got) != 1 || !strings.Contains(got[0], "line 3 changed") {
		t.Fatalf("unstaged %v", got)
	}
	staged := sideHunks(t, r, "a", "staged")
	if _, err := stageLines(r, "a", staged[0], nil, false); err != nil {
		t.Fatal(err)
	}
	if c := byPath(t, r)["a"]; c.Staged {
		t.Fatalf("nothing should be staged now: %+v", c)
	}
	if got := sideHunks(t, r, "a", "unstaged"); len(got) != 2 {
		t.Fatalf("unstaged %d", len(got))
	}
}

func TestStageChosenLinesOfAHunk(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a")
	write(t, r, "a", "one\ntwo\nthree\n")
	mustGit(t, "-C", r, "add", "a")
	mustGit(t, "-C", r, "commit", "-q", "-m", "base")
	write(t, r, "a", "one\ntwo\nthree\nfour\nfive\n")
	h := sideHunks(t, r, "a", "unstaged")
	lines := strings.Split(h[0], "\n")[1:]
	pick := -1
	for i, l := range lines {
		if l == "+four" {
			pick = i
		}
	}
	if pick < 0 {
		t.Fatalf("no +four in %q", h[0])
	}
	if _, err := stageLines(r, "a", h[0], []int{pick}, true); err != nil {
		t.Fatal(err)
	}
	out := mustGit(t, "-C", r, "show", ":a")
	if out != "one\ntwo\nthree\nfour" {
		t.Fatalf("index has %q", out)
	}
	staged := sideHunks(t, r, "a", "staged")
	if _, err := stageLines(r, "a", staged[0], nil, false); err != nil {
		t.Fatal(err)
	}
	if out := mustGit(t, "-C", r, "show", ":a"); out != "one\ntwo\nthree" {
		t.Fatalf("index has %q after unstage", out)
	}
}

func TestStageHunkRefusals(t *testing.T) {
	home := gitEnv(t)
	r := twoHunkFile(t, home)
	h := sideHunks(t, r, "a", "unstaged")
	if _, err := stageLines(r, "a", "@@ -1 +1 @@\n-x\n+y", nil, true); err == nil {
		t.Fatal("a hunk that is not there must be refused")
	}
	if _, err := stageLines(r, "a", h[0], nil, false); err == nil {
		t.Fatal("nothing is staged: unstaging must be refused")
	}
	write(t, r, "new.txt", "x\n")
	if _, err := stageLines(r, "new.txt", "@@ -0,0 +1 @@\n+x", nil, true); err == nil {
		t.Fatal("a new file has no hunks to move")
	}
	if _, err := stageLines(r, "../a", h[0], nil, true); err == nil {
		t.Fatal("bad path")
	}
}

func TestStageHunkThroughTheAction(t *testing.T) {
	home := gitEnv(t)
	r := twoHunkFile(t, home)
	h := sideHunks(t, r, "a", "unstaged")
	if _, err := change(r, gitRequest{Op: "stage-lines", File: "a", Body: h[0]}); err != nil {
		t.Fatal(err)
	}
	if _, err := change(r, gitRequest{Op: "unstage-lines", File: "a", Body: sideHunks(t, r, "a", "staged")[0]}); err != nil {
		t.Fatal(err)
	}
}
