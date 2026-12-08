package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// twenty numbered lines, so that changes far apart become separate hunks
func numbered(edit map[int]string, drop map[int]bool, extra map[int][]string) string {
	var b strings.Builder
	for i := 1; i <= 20; i++ {
		for _, e := range extra[i] {
			b.WriteString(e + "\n")
		}
		if drop[i] {
			continue
		}
		if v, ok := edit[i]; ok {
			b.WriteString(v + "\n")
		} else {
			b.WriteString("line " + strings.TrimSpace(strings.Repeat(" ", 0)) + itoa(i) + "\n")
		}
	}
	return b.String()
}

func itoa(n int) string {
	if n < 10 {
		return "0" + string(rune('0'+n))
	}
	return string(rune('0'+n/10)) + string(rune('0'+n%10))
}

func readText(t *testing.T, r, name string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(r, name))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestSplitHunksAndPartial(t *testing.T) {
	d := "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,4 +1,5 @@ sec\n one\n-two\n-three\n+TWO\n+THREE\n+THREE B\n four\n@@ -20 +21 @@\n-old\n+new\n"
	header, hunks := splitHunks(d)
	if !strings.HasPrefix(header, "diff --git") || len(hunks) != 2 || !strings.HasPrefix(hunks[1], "@@ -20 +21 @@") {
		t.Fatal(header, hunks)
	}
	if !sameHunk(hunks[0]+"  ", hunks[0]) {
		t.Fatal("trailing spaces must not matter")
	}
	// choose "-two" and "+TWO" (lines 1 and 3 after the header): the other changes stay as they are in the folder
	part, err := partialHunk(hunks[0], []int{1, 3})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(part, "-two\n") || strings.Contains(part, "-three") || !strings.HasPrefix(part, "@@ -1,") {
		t.Fatal(part)
	}
	if _, err := partialHunk(hunks[0], []int{0}); err == nil { // a context line is not a change
		t.Fatal("chose a context line")
	}
	if _, err := partialHunk(hunks[0], []int{99}); err == nil {
		t.Fatal("chose a line that is not there")
	}
	whole, err := partialHunk(hunks[0], nil)
	if err != nil || whole != hunks[0] {
		t.Fatal("empty choice must be the whole hunk")
	}
	if _, err := partialHunk("@@ -1 +1 @@\n-a\n+b\n\\ No newline at end of file", []int{1}); err == nil {
		t.Fatal("split a change without final newline")
	}
}

func TestRevertWholeHunkAndUndo(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "x")
	base := numbered(nil, nil, nil)
	commitFile(t, r, "f.txt", base, "numbers")
	write(t, r, "f.txt", numbered(map[int]string{3: "line 03 CHANGED", 18: "line 18 CHANGED"}, nil, nil))
	cur, err := diffOf(r, "", "f.txt")
	if err != nil {
		t.Fatal(err)
	}
	_, hunks := splitHunks(cur)
	if len(hunks) != 2 {
		t.Fatalf("expected two hunks: %s", cur)
	}
	msg, err := revertLines(r, "f.txt", hunks[0], nil)
	if err != nil || !strings.HasPrefix(msg, "Reverted.") {
		t.Fatal(msg, err)
	}
	got := readText(t, r, "f.txt")
	if strings.Contains(got, "03 CHANGED") || !strings.Contains(got, "18 CHANGED") {
		t.Fatalf("only the first hunk should be gone:\n%s", got)
	}
	// the screen still shows the old second hunk: it is still there, so it can be reverted next
	if _, err := revertLines(r, "f.txt", hunks[1], nil); err != nil {
		t.Fatal(err)
	}
	if readText(t, r, "f.txt") != base {
		t.Fatal("file should be as committed")
	}
	// Undo of the last revert brings the second change back
	u := lastUndo(r)
	if u == nil || u.Kind != "hunk" || u.Detail != "f.txt" {
		t.Fatalf("undo record %+v", u)
	}
	if res := act(t, r, "git-undo", gitRequest{Ref: u.ID}); res["problem"] != nil {
		t.Fatalf("undo: %+v", res)
	}
	if !strings.Contains(readText(t, r, "f.txt"), "18 CHANGED") {
		t.Fatal("undo did not bring the change back")
	}
}

func TestRevertChosenLines(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "x")
	commitFile(t, r, "f.txt", numbered(nil, nil, nil), "numbers")
	// one hunk with a replaced line, a removed line and two added lines
	write(t, r, "f.txt", numbered(map[int]string{5: "line 05 NEW"}, map[int]bool{7: true}, map[int][]string{9: {"added A", "added B"}}))
	cur, _ := diffOf(r, "", "f.txt")
	_, hunks := splitHunks(cur)
	if len(hunks) != 1 {
		t.Fatalf("expected one hunk: %s", cur)
	}
	body := strings.Split(hunks[0], "\n")[1:]
	index := func(prefix string) int {
		for i, l := range body {
			if l == prefix {
				return i
			}
		}
		t.Fatalf("no line %q in %v", prefix, body)
		return -1
	}
	// put back only the removed line 07 and drop only "added A"
	if _, err := revertLines(r, "f.txt", hunks[0], []int{index("-line 07"), index("+added A")}); err != nil {
		t.Fatal(err)
	}
	got := readText(t, r, "f.txt")
	if !strings.Contains(got, "line 07\n") || strings.Contains(got, "added A") {
		t.Fatalf("chosen lines were not reverted:\n%s", got)
	}
	if !strings.Contains(got, "line 05 NEW") || !strings.Contains(got, "added B") || strings.Contains(got, "line 05\n") {
		t.Fatalf("other changes must stay:\n%s", got)
	}
}

func TestRevertRefusals(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "x")
	commitFile(t, r, "f.txt", numbered(nil, nil, nil), "numbers")
	write(t, r, "f.txt", numbered(map[int]string{3: "line 03 CHANGED"}, nil, nil))
	write(t, r, "new.txt", "brand new\n")
	cur, _ := diffOf(r, "", "f.txt")
	_, hunks := splitHunks(cur)
	if _, err := revertLines(r, "f.txt", hunks[0]+"\n+something else", nil); err == nil || !strings.Contains(err.Error(), "changed since") {
		t.Fatal("stale hunk accepted", err)
	}
	if _, err := revertLines(r, "new.txt", "@@ -0,0 +1 @@\n+brand new", nil); err == nil {
		t.Fatal("reverted a new file")
	}
	for _, bad := range []string{"../x", "/etc/passwd", "-p", "nope.txt"} {
		if _, err := revertLines(r, bad, hunks[0], nil); err == nil {
			t.Fatal("accepted", bad)
		}
	}
	// the file changes again after it was shown: the check refuses instead of guessing
	write(t, r, "f.txt", numbered(map[int]string{3: "line 03 CHANGED AGAIN"}, nil, nil))
	if _, err := revertLines(r, "f.txt", hunks[0], nil); err == nil {
		t.Fatal("reverted a hunk that is not the shown one")
	}
	// nothing was changed by the refusals
	if !strings.Contains(readText(t, r, "f.txt"), "CHANGED AGAIN") {
		t.Fatal("a refused revert changed the file")
	}
}
