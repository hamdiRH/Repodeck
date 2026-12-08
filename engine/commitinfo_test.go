package main

import (
	"path/filepath"
	"testing"
)

func TestCoAuthors(t *testing.T) {
	msg := "Add login\n\nCo-authored-by: Amy Lee <amy@example.com>\nco-authored-by: <noname@example.com>\nCo-Authored-By: Amy Again <AMY@example.com>\nCo-authored-by: broken line\nSigned-off-by: Bob <b@x.dev>\n"
	got := coAuthors(msg)
	if len(got) != 2 || got[0].Name != "Amy Lee" || got[0].Email != "amy@example.com" || got[1].Name != "noname@example.com" {
		t.Fatalf("co-authors %+v", got)
	}
	if len(coAuthors("no trailers")) != 0 {
		t.Fatal("found people in a plain message")
	}
}

func TestCommitInfoPeopleAndParents(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "a")
	first := head(t, r)
	write(t, r, "b.txt", "b\n")
	mustGit(t, "-C", r, "add", "-A")
	mustGit(t, "-C", r, "-c", "user.name=Cora Committer", "-c", "user.email=cora@example.com", "commit", "-qm", "Second\n\nBody text\n\nCo-authored-by: Dan D <dan@example.com>", "--author=Ann Author <ann@users.noreply.github.com>")
	second := head(t, r)
	info, err := commitInfo(r, second)
	if err != nil {
		t.Fatal(err)
	}
	if info.AuthorP != (Person{"Ann Author", "ann@users.noreply.github.com"}) || info.Committer != (Person{"Cora Committer", "cora@example.com"}) {
		t.Fatalf("people %+v %+v", info.AuthorP, info.Committer)
	}
	if info.Author != "Ann Author <ann@users.noreply.github.com>" || info.CommittedDate == "" || info.Date == "" {
		t.Fatalf("old fields %+v", info)
	}
	if len(info.Parents) != 1 || info.Parents[0] != first {
		t.Fatalf("parents %v", info.Parents)
	}
	if len(info.CoAuthors) != 1 || info.CoAuthors[0].Name != "Dan D" {
		t.Fatalf("co-authors %+v", info.CoAuthors)
	}
	if len(info.Files) != 1 || info.Files[0].Path != "b.txt" {
		t.Fatalf("files %+v", info.Files)
	}
	root, err := commitInfo(r, first)
	if err != nil || len(root.Parents) != 0 {
		t.Fatal("root commit has no parents", err, root.Parents)
	}
}
