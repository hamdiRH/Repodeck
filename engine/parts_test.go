package main

import (
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func hunksOf(t *testing.T, r, file string) []string {
	t.Helper()
	cur, err := diffOf(r, "", file)
	if err != nil {
		t.Fatal(err)
	}
	_, hunks := splitHunks(cur)
	return hunks
}

func committedText(t *testing.T, r, file string) string {
	t.Helper()
	out, err := read(r, "show", "HEAD:"+file)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestForwardHunkLines(t *testing.T) {
	h := "@@ -1,4 +1,5 @@ sec\n one\n-two\n-three\n+TWO\n+THREE\n+THREE B\n four"
	// the whole hunk is the same change
	all, d, err := forwardHunk(h, nil, 0)
	if err != nil || d != 1 || !strings.HasPrefix(all, "@@ -1,4 +1,5 @@ sec\n") || strings.Count(all, "\n+") != 3 {
		t.Fatalf("%q %d %v", all, d, err)
	}
	// only "two -> TWO": "-three" stays as it was, "+THREE" lines are dropped
	one, d, err := forwardHunk(h, []int{1, 3}, 0)
	if err != nil || d != 0 || one != "@@ -1,4 +1,4 @@ sec\n one\n-two\n three\n+TWO\n four" {
		t.Fatalf("%q %d %v", one, d, err)
	}
	// the later hunk's new start follows what the earlier hunks changed
	later, _, err := forwardHunk("@@ -20,3 +21,3 @@\n a\n-b\n+B\n c", nil, 3)
	if err != nil || !strings.HasPrefix(later, "@@ -20,3 +23,3 @@") {
		t.Fatalf("%q %v", later, err)
	}
	// refusals
	if _, _, err := forwardHunk(h, []int{0}, 0); err == nil {
		t.Fatal("a context line is not a change")
	}
	if _, _, err := forwardHunk(h, []int{99}, 0); err == nil {
		t.Fatal("out of range")
	}
	if _, _, err := forwardHunk("@@ -1,2 +1,2 @@\n a\n b", nil, 0); err == nil {
		t.Fatal("a hunk without a change")
	}
	if _, _, err := forwardHunk("@@ -1,2 +1,2 @@\n-a\n+b\n\\ No newline at end of file", []int{1}, 0); err == nil {
		t.Fatal("a split at a missing final newline must be refused")
	}
}

func TestCommitOneHunkOfTwo(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "x")
	commitFile(t, r, "f.txt", numbered(nil, nil, nil), "numbers")
	edited := numbered(map[int]string{3: "line 03 CHANGED", 18: "line 18 CHANGED"}, nil, nil)
	write(t, r, "f.txt", edited)
	hunks := hunksOf(t, r, "f.txt")
	if len(hunks) != 2 {
		t.Fatalf("expected two hunks")
	}
	err := commitFiles(r, []string{"f.txt"}, "only the second", "", false, []Part{{File: "f.txt", Hunks: []HunkPick{{Body: hunks[1]}}}})
	if err != nil {
		t.Fatal(err)
	}
	got := committedText(t, r, "f.txt")
	if strings.Contains(got, "03 CHANGED") || !strings.Contains(got, "18 CHANGED") {
		t.Fatalf("the commit holds the wrong change:\n%s", got)
	}
	if readText(t, r, "f.txt") != edited {
		t.Fatal("the working folder must not change")
	}
	left := hunksOf(t, r, "f.txt")
	if len(left) != 1 || !strings.Contains(left[0], "03 CHANGED") {
		t.Fatalf("the first change must still be there: %v", left)
	}
	if out, _ := read(r, "diff", "--cached", "--name-only"); strings.TrimSpace(out) != "" {
		t.Fatalf("nothing should stay staged, got %q", out)
	}
	list, _ := changes(r)
	if len(list) != 1 || list[0].Path != "f.txt" || list[0].Code != "M" {
		t.Fatalf("%+v", list)
	}
}

func TestCommitFirstHunkAfterSecondMoved(t *testing.T) {
	// an earlier hunk that adds lines moves the later one; both orders must give the right commit
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "x")
	commitFile(t, r, "f.txt", numbered(nil, nil, nil), "numbers")
	write(t, r, "f.txt", numbered(map[int]string{18: "line 18 CHANGED"}, nil, map[int][]string{3: {"added A", "added B"}}))
	hunks := hunksOf(t, r, "f.txt")
	if len(hunks) != 2 {
		t.Fatalf("expected two hunks")
	}
	pick := []HunkPick{{Body: hunks[1]}, {Body: hunks[0]}} // given in the "wrong" order on purpose
	if err := commitFiles(r, []string{"f.txt"}, "both", "", false, []Part{{File: "f.txt", Hunks: pick}}); err != nil {
		t.Fatal(err)
	}
	if got := committedText(t, r, "f.txt"); got != readText(t, r, "f.txt") {
		t.Fatalf("both hunks chosen must equal the file:\n%s", got)
	}
	if left, _ := changes(r); len(left) != 0 {
		t.Fatalf("nothing should be left: %v", left)
	}
}

func TestCommitChosenLinesOfAHunk(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "x")
	commitFile(t, r, "f.txt", numbered(nil, nil, nil), "numbers")
	// one hunk: line 10 changed, a new line after 11, line 12 removed
	write(t, r, "f.txt", numbered(map[int]string{10: "line 10 CHANGED"}, map[int]bool{12: true}, map[int][]string{12: {"line 11b NEW"}}))
	hunks := hunksOf(t, r, "f.txt")
	if len(hunks) != 1 {
		t.Fatalf("expected one hunk: %v", hunks)
	}
	body := strings.Split(hunks[0], "\n")[1:]
	var added int
	for i, l := range body {
		if l == "+line 11b NEW" {
			added = i
		}
	}
	if added == 0 {
		t.Fatalf("no new line in %v", body)
	}
	if err := commitFiles(r, []string{"f.txt"}, "just the new line", "", false, []Part{{File: "f.txt", Hunks: []HunkPick{{Body: hunks[0], Lines: []int{added}}}}}); err != nil {
		t.Fatal(err)
	}
	got := committedText(t, r, "f.txt")
	if !strings.Contains(got, "line 11b NEW") || strings.Contains(got, "10 CHANGED") || !strings.Contains(got, "line 12\n") {
		t.Fatalf("only the new line belongs in the commit:\n%s", got)
	}
	rest := readText(t, r, "f.txt")
	if !strings.Contains(rest, "10 CHANGED") || strings.Contains(rest, "line 12\n") {
		t.Fatal("the folder must keep every change")
	}
	left := strings.Join(hunksOf(t, r, "f.txt"), "\n")
	if !strings.Contains(left, "+line 10 CHANGED") || !strings.Contains(left, "-line 12") || strings.Contains(left, "+line 11b NEW") {
		t.Fatalf("the rest must still be a change:\n%s", left)
	}
}

func TestPartsDoNotDragOtherStagedFiles(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "x")
	commitFile(t, r, "f.txt", numbered(nil, nil, nil), "numbers")
	commitFile(t, r, "g.txt", "g\n", "g")
	write(t, r, "f.txt", numbered(map[int]string{3: "line 03 CHANGED", 18: "line 18 CHANGED"}, nil, nil))
	write(t, r, "g.txt", "g changed\n")
	write(t, r, "new.txt", "brand new\n")
	if _, err := gitIn(r, time.Second*30, "", "add", "g.txt"); err != nil { // staged, but not ticked
		t.Fatal(err)
	}
	hunks := hunksOf(t, r, "f.txt")
	err := commitFiles(r, []string{"f.txt", "new.txt"}, "mixed", "", false, []Part{{File: "f.txt", Hunks: []HunkPick{{Body: hunks[0]}}}})
	if err != nil {
		t.Fatal(err)
	}
	names, _ := read(r, "show", "--name-only", "--format=", "HEAD")
	if got := strings.Fields(names); len(got) != 2 || got[0] != "f.txt" || got[1] != "new.txt" {
		t.Fatalf("files in the commit: %v", got)
	}
	if committedText(t, r, "g.txt") != "g\n" {
		t.Fatal("the unticked file was committed")
	}
	if out, _ := read(r, "diff", "--cached", "--name-only"); strings.TrimSpace(out) != "g.txt" {
		t.Fatalf("the unticked file must stay staged, got %q", out)
	}
	if got := committedText(t, r, "f.txt"); !strings.Contains(got, "03 CHANGED") || strings.Contains(got, "18 CHANGED") {
		t.Fatalf("wrong part:\n%s", got)
	}
}

func TestPartsRefusals(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "x")
	commitFile(t, r, "f.txt", numbered(nil, nil, nil), "numbers")
	write(t, r, "f.txt", numbered(map[int]string{3: "line 03 CHANGED", 18: "line 18 CHANGED"}, nil, nil))
	write(t, r, "new.txt", "n\n")
	hunks := hunksOf(t, r, "f.txt")
	before := head(t, r)
	good := HunkPick{Body: hunks[0]}
	cases := []struct {
		name   string
		files  []string
		parts  []Part
		amend  bool
		expect string
	}{
		{"not ticked", []string{"new.txt"}, []Part{{File: "f.txt", Hunks: []HunkPick{good}}}, false, "not ticked"},
		{"listed twice", []string{"f.txt"}, []Part{{File: "f.txt", Hunks: []HunkPick{good}}, {File: "f.txt", Hunks: []HunkPick{good}}}, false, "twice"},
		{"nothing chosen", []string{"f.txt"}, []Part{{File: "f.txt"}}, false, "no change"},
		{"amend", []string{"f.txt"}, []Part{{File: "f.txt", Hunks: []HunkPick{good}}}, true, "same time"},
		{"a new file", []string{"new.txt"}, []Part{{File: "new.txt", Hunks: []HunkPick{good}}}, false, "already committed"},
		{"stale hunk", []string{"f.txt"}, []Part{{File: "f.txt", Hunks: []HunkPick{{Body: "@@ -1,1 +1,1 @@\n-x\n+y"}}}}, false, "changed since"},
		{"same hunk twice", []string{"f.txt"}, []Part{{File: "f.txt", Hunks: []HunkPick{good, good}}}, false, "changed since"},
		{"bad line", []string{"f.txt"}, []Part{{File: "f.txt", Hunks: []HunkPick{{Body: hunks[0], Lines: []int{0}}}}}, false, "not a change"},
		{"outside the project", []string{"../x"}, []Part{{File: "../x", Hunks: []HunkPick{good}}}, false, ""},
	}
	for _, c := range cases {
		err := commitFiles(r, c.files, "t", "", c.amend, c.parts)
		if err == nil || !strings.Contains(err.Error(), c.expect) {
			t.Errorf("%s: got %v, want %q", c.name, err, c.expect)
		}
		if head(t, r) != before {
			t.Fatalf("%s: a commit was made", c.name)
		}
	}
	if out, _ := read(r, "diff", "--cached", "--name-only"); strings.TrimSpace(out) != "" {
		t.Fatalf("a refused commit left something staged: %q", out)
	}
}
