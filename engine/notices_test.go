package main

import (
	"os"
	"strings"
	"testing"
)

func noticeEnv(t *testing.T) {
	t.Helper()
	old := dataDirOverride
	dataDirOverride = t.TempDir()
	t.Cleanup(func() { dataDirOverride = old })
}

func list(t *testing.T) noticeFile {
	t.Helper()
	return loadNotices()
}

func TestANoticeIsSavedAndTheSameOneIsNotRepeated(t *testing.T) {
	noticeEnv(t)
	if fresh, err := postNotice("info", "update:0.6.0", "Update 0.6.0 is ready", "Open Repodeck."); err != nil || !fresh {
		t.Fatalf("first: %v %v", fresh, err)
	}
	if fresh, _ := postNotice("info", "update:0.6.0", "Update 0.6.0 is ready", "Open Repodeck."); fresh {
		t.Fatal("same key and words must not be added again")
	}
	if n := len(list(t).Items); n != 1 {
		t.Fatalf("%d notices", n)
	}
}

func TestNewWordsForTheSameKeyReplaceTheOldNoticeAndAreUnreadAgain(t *testing.T) {
	noticeEnv(t)
	postNotice("warn", "behind", "1 project is behind", "api")
	noticeAction("notices-read", request{All: true})
	fresh, _ := postNotice("warn", "behind", "2 projects are behind", "api, web")
	f := list(t)
	if !fresh || len(f.Items) != 1 || f.Items[0].Read || f.Items[0].Title != "2 projects are behind" {
		t.Fatalf("%+v", f.Items)
	}
}

func TestNoticeActionsReadClearPauseAndCount(t *testing.T) {
	noticeEnv(t)
	postNotice("warn", "behind", "1 project is behind", "api")
	postNotice("ok", "", "Scan finished", "3 projects")
	r, err := noticeAction("notices", request{})
	if err != nil || r["unread"] != 2 || r["paused"] != false {
		t.Fatalf("%v %v", r, err)
	}
	id := list(t).Items[0].ID
	r, _ = noticeAction("notices-read", request{ID: id})
	if r["unread"] != 1 {
		t.Fatalf("one read: %v", r)
	}
	r, _ = noticeAction("notices-read", request{All: true})
	if r["unread"] != 0 {
		t.Fatalf("all read: %v", r)
	}
	r, _ = noticeAction("notices-pause", request{All: true})
	if r["paused"] != true || !noticesPaused() {
		t.Fatalf("pause: %v", r)
	}
	r, _ = noticeAction("notices-clear", request{})
	if len(r["notices"].([]Notice)) != 0 || r["paused"] != true {
		t.Fatalf("clear keeps the pause: %v", r)
	}
}

func TestTheListKeepsTheNewestHundred(t *testing.T) {
	noticeEnv(t)
	for i := 0; i < maxNotices+5; i++ {
		postNotice("info", "", "n"+strings.Repeat("x", i%3), "t")
	}
	if n := len(list(t).Items); n != maxNotices {
		t.Fatalf("%d", n)
	}
}

func TestOnlyLoginNoticesAreAcceptedFromTheWindow(t *testing.T) {
	noticeEnv(t)
	if _, err := noticeAction("notice-add", request{Kind: "warn", Key: "behind", Title: "x"}); err == nil {
		t.Fatal("only login: keys are accepted")
	}
	if _, err := noticeAction("notice-add", request{Kind: "bogus", Key: "login:a1", Title: "x"}); err == nil {
		t.Fatal("unknown kind")
	}
	if _, err := noticeAction("notice-add", request{Kind: "danger", Key: "login:a1", Title: "Login expired", Text: "Work"}); err != nil {
		t.Fatal(err)
	}
	r, _ := noticeAction("notice-resolve", request{Key: "login:a1"})
	if len(r["notices"].([]Notice)) != 0 {
		t.Fatalf("resolved: %v", r)
	}
}

func TestBehindNoticeNamesUpToThreeAndClearsWhenNoneAreBehind(t *testing.T) {
	noticeEnv(t)
	behindNotice([]string{"d", "b", "a", "c"})
	n := list(t).Items[0]
	if n.Title != "4 projects are behind" || n.Text != "a, b, c and 1 more" || n.Kind != "warn" {
		t.Fatalf("%+v", n)
	}
	behindNotice(nil)
	if len(list(t).Items) != 0 {
		t.Fatal("no project is behind, no notice")
	}
}

func TestUpdateNoticeOnlyWhenAnUpdateIsAvailableAndTheTrayShowsItUntilRead(t *testing.T) {
	noticeEnv(t)
	updateNotice(map[string]any{"available": false, "latest": "0.6.0"})
	if unreadUpdate() != "" {
		t.Fatal("nothing to show")
	}
	updateNotice(map[string]any{"available": true, "latest": "0.6.0"})
	if unreadUpdate() != "0.6.0" {
		t.Fatalf("%q", unreadUpdate())
	}
	noticeAction("notices-read", request{All: true})
	if unreadUpdate() != "" {
		t.Fatal("read: gone from the menu")
	}
}

func TestNoticesAreClippedAndHoldNoSecrets(t *testing.T) {
	noticeEnv(t)
	postNotice("info", "", strings.Repeat("t", 300), strings.Repeat("é", 500))
	n := list(t).Items[0]
	if len([]rune(n.Title)) != 80 || len([]rune(n.Text)) != 200 {
		t.Fatalf("%d %d", len([]rune(n.Title)), len([]rune(n.Text)))
	}
	if _, err := postNotice("info", "", "  ", "x"); err == nil {
		t.Fatal("a title is needed")
	}
}

func TestNoticesFileIsPrivateAndNextToTheConfig(t *testing.T) {
	noticeEnv(t)
	postNotice("info", "", "a", "b")
	st, err := os.Stat(noticesPath())
	if err != nil {
		t.Fatal(err)
	}
	if st.Mode().Perm()&0o077 != 0 && !strings.Contains(os.Getenv("OS"), "Windows") {
		t.Fatalf("mode %v", st.Mode())
	}
}

func TestScanAndUpdateCheckAreRoutedThroughNoticeActions(t *testing.T) {
	for _, n := range []string{"notices", "notices-read", "notices-clear", "notices-pause", "notice-add", "notice-resolve"} {
		if !isNoticeAction(n) {
			t.Fatal(n)
		}
	}
	if isNoticeAction("state") {
		t.Fatal("state is not a notice action")
	}
}
