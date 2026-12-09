package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFileTools(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a.txt")
	write(t, r, "a.txt", "one\ntwo\n")
	mustGit(t, "-C", r, "commit", "-qam", "second version")
	first := head(t, r)
	write(t, r, "a.txt", "one\ntwo\nthree\n")
	mustGit(t, "-C", r, "commit", "-qam", "add three")
	second := head(t, r)
	write(t, r, "a.txt", "one\ntwo\nthree\nfour uncommitted\n")
	write(t, r, "new.txt", "brand new\n")
	write(t, r, "bin.dat", "a\x00b")
	mustGit(t, "-C", r, "add", "-N", "bin.dat")

	// the whole file, as committed and as it is now
	res := ask(t, r, gitRequest{Op: "file-text", Hash: first, File: "a.txt"})
	if f := res["file"].(FileText); f.Text != "one\ntwo\n" || f.Binary {
		t.Fatalf("committed text %+v", f)
	}
	if f := ask(t, r, gitRequest{Op: "file-text", File: "a.txt"})["file"].(FileText); !strings.Contains(f.Text, "four uncommitted") {
		t.Fatalf("working text %+v", f)
	}
	if f := ask(t, r, gitRequest{Op: "file-text", File: "new.txt"})["file"].(FileText); f.Text != "brand new\n" { // a new file that is listed as a change
		t.Fatalf("new file %+v", f)
	}
	if f := ask(t, r, gitRequest{Op: "file-text", File: "bin.dat"})["file"].(FileText); !f.Binary || f.Text != "" {
		t.Fatalf("binary %+v", f)
	}

	// who wrote each line
	lines, cut, err := blame(r, "", "a.txt")
	if err != nil || cut || len(lines) != 4 {
		t.Fatal(err, cut, lines)
	}
	if lines[0].Hash == "" || lines[0].Summary != "second version" || lines[1].Summary != "second version" || lines[2].Hash != second || lines[2].Summary != "add three" {
		t.Fatalf("blame %+v", lines)
	}
	if lines[3].Hash != "" || lines[3].Author != "" || lines[3].Text != "four uncommitted" || lines[0].Date == "" || lines[0].Author == "" {
		t.Fatalf("uncommitted line %+v", lines[3])
	}
	old, _, err := blame(r, first, "a.txt")
	if err != nil || len(old) != 2 {
		t.Fatal(err, old)
	}
	if _, _, err := blame(r, "", "new.txt"); err == nil || !strings.Contains(err.Error(), "not committed yet") {
		t.Fatal("blame of an uncommitted file", err)
	}

	// the commits that touched it, newest first, from a chosen commit or from HEAD
	log, err := fileLog(r, "", "a.txt")
	if err != nil || len(log) != 3 || log[0].Subject != "add three" || log[2].Subject != "base" {
		t.Fatal(err, log)
	}
	if log, _ := fileLog(r, first, "a.txt"); len(log) != 2 {
		t.Fatal("log from an older commit", log)
	}
}

func TestFileToolsRefuseOtherPaths(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a.txt")
	write(t, home, "secret.txt", "outside\n")
	h := head(t, r)
	for _, bad := range []string{"", "../secret.txt", "a/../../secret.txt", "/etc/passwd", "-p", "C:\\x", "a.txt:b", "nope.txt", "dir//a.txt"} {
		if _, err := fileText(r, "", bad); err == nil {
			t.Fatal("read", bad)
		}
		if _, _, err := blame(r, h, bad); err == nil {
			t.Fatal("blamed", bad)
		}
		if _, err := fileLog(r, "", bad); err == nil {
			t.Fatal("logged", bad)
		}
	}
	for _, bad := range []string{"HEAD", "main", "zzzz", "--all", h[:10]} {
		if _, err := fileText(r, bad, "a.txt"); err == nil {
			t.Fatal("accepted commit", bad)
		}
	}
	// a path the working folder reaches only through a link out of the repository is not a tracked file
	if err := osSymlink(filepath.Join(home, "secret.txt"), filepath.Join(r, "link.txt")); err == nil {
		if _, err := fileText(r, "", "link.txt"); err == nil {
			t.Fatal("followed a link out of the repository")
		}
	}
}

func osSymlink(target, link string) error { return os.Symlink(target, link) }
