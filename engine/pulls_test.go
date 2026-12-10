package main

import (
	"errors"
	"path/filepath"
	"testing"
)

func TestParsePulls(t *testing.T) {
	raw := []byte(`[{"number":7,"title":"Add login","headRefName":"feature/login","isDraft":true,"url":"https://github.com/bob/api/pull/7","author":{"login":"bob"}},
	{"number":0,"title":"bad","url":"https://github.com/bob/api/pull/0"},
	{"number":9,"title":"evil link","headRefName":"x","url":"javascript:alert(1)"}]`)
	got := parsePulls(raw)
	if len(got) != 1 || got[0].Number != 7 || got[0].Branch != "feature/login" || !got[0].Draft || got[0].Author != "bob" {
		t.Fatalf("unexpected %+v", got)
	}
	if len(parsePulls([]byte("not json"))) != 0 {
		t.Fatal("bad json must give an empty list")
	}
}

func TestPullListNotes(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	old := ghPulls
	defer func() { ghPulls = old }()
	ghPulls = func(repo, slug string) ([]byte, error) { t.Fatal("asked GitHub without a remote"); return nil, nil }
	if n := pullList(r)["note"]; n != "no-remote" {
		t.Fatalf("note %v", n)
	}
	mustGit(t, "-C", r, "remote", "add", "origin", "https://github.com/me/one.git")
	ghPulls = func(repo, slug string) ([]byte, error) {
		if slug != "me/one" {
			t.Fatal("wrong repository", slug)
		}
		return nil, errNoGh
	}
	if n := pullList(r)["note"]; n != "no-gh" {
		t.Fatalf("note %v", n)
	}
	ghPulls = func(repo, slug string) ([]byte, error) { return nil, errors.New("HTTP 401") }
	res := pullList(r)
	if res["note"] != "failed" || len(res["pulls"].([]Pull)) != 0 {
		t.Fatalf("failure %+v", res)
	}
	ghPulls = func(repo, slug string) ([]byte, error) {
		return []byte(`[{"number":3,"title":"T","headRefName":"b","url":"https://github.com/me/one/pull/3","author":{"login":"a"}}]`), nil
	}
	res = ask(t, r, gitRequest{Op: "pulls"})
	list, _ := res["pulls"].([]Pull)
	if res["note"] != "" || len(list) != 1 || list[0].Number != 3 {
		t.Fatalf("pulls %+v", res)
	}
}

func TestOwnPullURL(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	mustGit(t, "-C", r, "remote", "add", "origin", "https://github.com/me/one.git")
	if l, err := ownPullURL(r, "https://github.com/me/one/pull/12"); err != nil || l == "" {
		t.Fatal(err)
	}
	for _, bad := range []string{"https://github.com/me/other/pull/1", "https://evil.test/me/one/pull/1", "https://github.com/me/one/pull/1?x=1", "file:///c:/windows/system32/calc.exe", "https://github.com/me/one/issues/1", ""} {
		if _, err := ownPullURL(r, bad); err == nil {
			t.Fatal("opened", bad)
		}
	}
}

func TestCommitURL(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	if _, err := commitURL(r, head(t, r)); err == nil {
		t.Fatal("a project without a GitHub remote must not give a link")
	}
	mustGit(t, "-C", r, "remote", "add", "origin", "https://github.com/me/one.git")
	h := head(t, r)
	if l, err := commitURL(r, h); err != nil || l != "https://github.com/me/one/commit/"+h {
		t.Fatal(l, err)
	}
	for _, bad := range []string{"", "HEAD", "main", h[:10], h + "/../x", "--all"} {
		if _, err := commitURL(r, bad); err == nil {
			t.Fatal("made a link for", bad)
		}
	}
}

func TestHelpLink(t *testing.T) {
	for _, ok := range []string{
		"https://github.com/hamdiRH/saas-boilerplate/security/secret-scanning/unblock-secret/3NGzQSuMtFbjESUxOVGkT3YH7Qw",
		"https://docs.github.com/code-security/secret-scanning/working-with-push-protection",
	} {
		if got, err := helpLink(ok); err != nil || got == "" {
			t.Errorf("%s: %v", ok, err)
		}
	}
	for _, bad := range []string{"http://github.com/a", "https://evil.example/github.com", "https://github.com.evil.example/x", "https://user@github.com/a", "https://github.com:444/a", "file:///C:/x", "javascript:alert(1)", "", "github.com/a"} {
		if _, err := helpLink(bad); err == nil {
			t.Errorf("%q must be refused", bad)
		}
	}
}
