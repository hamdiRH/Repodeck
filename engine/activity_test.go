package main

import (
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestCommandText(t *testing.T) {
	if got := commandText([]string{"commit", "-m", "two words"}); got != `git commit -m "two words"` {
		t.Fatalf("got %q", got)
	}
	if got := commandText([]string{"remote", "add", "o", "https://user:tok@github.com/a/b"}); strings.Contains(got, "tok") {
		t.Fatalf("a token was shown: %q", got)
	}
}

func TestTailKeepsWholeCharacters(t *testing.T) {
	s := strings.Repeat("é", 100)
	got := tail(s, 51)
	if !strings.HasPrefix(got, "…\n") || strings.ContainsRune(got, '�') {
		t.Fatalf("cut a character: %q", got)
	}
	if tail("short", 50) != "short" {
		t.Fatal("short text must stay")
	}
}

func TestActivityRecordsWritesNotReads(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	before := len(activityList(r))
	if _, err := read(r, "status"); err != nil {
		t.Fatal(err)
	}
	if len(activityList(r)) != before {
		t.Fatal("a read was logged")
	}
	if _, err := gitIn(r, time.Minute, "", "branch", "topic"); err != nil {
		t.Fatal(err)
	}
	list := activityList(r)
	last := list[len(list)-1]
	if len(list) != before+1 || last.Command != "git branch topic" || last.Status != "ok" || last.ID == 0 {
		t.Fatalf("unexpected %+v", last)
	}
	if _, err := gitIn(r, time.Minute, "", "checkout", "no-such-branch"); err == nil {
		t.Fatal("expected a failure")
	}
	list = activityList(r)
	bad := list[len(list)-1]
	if bad.Status != "failed" || bad.ID <= last.ID {
		t.Fatalf("unexpected %+v", bad)
	}
	text, err := activityOutputOf(r, bad.ID)
	if err != nil || !strings.Contains(text, "no-such-branch") {
		t.Fatalf("output %q, %v", text, err)
	}
	if bad.Bytes != len(text) {
		t.Fatalf("size %d, text %d", bad.Bytes, len(text))
	}
}

func TestActivityKeepsTheLastOnes(t *testing.T) {
	l := &activityLog{}
	var first, last int
	for i := 0; i < activityKeep+50; i++ {
		a := l.begin([]string{"x"}, func() {}, &lockedBuf{}, &lockedBuf{})
		if i == 0 {
			first = a.ID
		}
		last = a.ID
		l.finish(a, nil, false, 0)
	}
	if len(l.list) != activityKeep || l.list[0].ID != first+50 || l.list[len(l.list)-1].ID != last {
		t.Fatalf("kept %d, from %d to %d", len(l.list), l.list[0].ID, l.list[len(l.list)-1].ID)
	}
}

func slowArgs(seconds string) []string { return []string{"-c", "alias.slow=!sleep " + seconds, "slow"} }

func TestActivityStopAndTimeout(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses sleep through a Git alias")
	}
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	done := make(chan error, 1)
	go func() { _, err := gitIn(r, time.Minute, "", slowArgs("20")...); done <- err }()
	var id int
	for i := 0; i < 100 && id == 0; i++ {
		for _, a := range activityList(r) {
			if a.Status == "running" {
				id = a.ID
			}
		}
		time.Sleep(50 * time.Millisecond)
	}
	if id == 0 {
		t.Fatal("never saw the running command")
	}
	if _, err := activityOutputOf(r, id); err != nil {
		t.Fatal(err)
	}
	if err := activityStop(r, id); err != nil {
		t.Fatal(err)
	}
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("the command was not stopped")
	}
	var got Activity
	for _, a := range activityList(r) {
		if a.ID == id {
			got = a
		}
	}
	if got.Status != "stopped" {
		t.Fatalf("unexpected %+v", got)
	}
	if text, _ := activityOutputOf(r, id); !strings.Contains(text, "Stopped by you.") {
		t.Fatalf("output %q", text)
	}
	if err := activityStop(r, id); err == nil {
		t.Fatal("stopping an ended command must fail")
	}
	if err := activityStop(r, 99999); err == nil {
		t.Fatal("an unknown command must fail")
	}
	// a command that takes too long fails and says why
	if _, err := gitIn(r, 300*time.Millisecond, "", slowArgs("20")...); err == nil {
		t.Fatal("expected the time limit")
	}
	list := activityList(r)
	slow := list[len(list)-1]
	if text, _ := activityOutputOf(r, slow.ID); slow.Status != "failed" || !strings.Contains(text, "Took longer than") {
		t.Fatalf("unexpected %+v %q", slow, text)
	}
}

func TestActivityClearKeepsRunning(t *testing.T) {
	l := &activityLog{}
	run := l.begin([]string{"fetch"}, func() {}, &lockedBuf{}, &lockedBuf{})
	done := l.begin([]string{"branch"}, func() {}, &lockedBuf{}, &lockedBuf{})
	l.finish(done, nil, false, 0)
	activities.Store("clear-test", l)
	activityClear("clear-test")
	if len(l.list) != 1 || l.list[0].ID != run.ID {
		t.Fatalf("kept %+v", l.list)
	}
}

func TestActivityQueryOps(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	if _, err := gitIn(r, time.Minute, "", "branch", "q1"); err != nil {
		t.Fatal(err)
	}
	res, err := query(r, gitRequest{Op: "activity"})
	if err != nil {
		t.Fatal(err)
	}
	list, _ := res["activity"].([]Activity)
	if len(list) == 0 {
		t.Fatalf("no list: %+v", res)
	}
	res, err = query(r, gitRequest{Op: "activity-output", Entry: list[len(list)-1].ID})
	if err != nil || res["output"] == nil {
		t.Fatalf("%v %v", res, err)
	}
	if _, err = query(r, gitRequest{Op: "activity-output", Entry: 424242}); err == nil {
		t.Fatal("unknown command must fail")
	}
	if _, err = query(r, gitRequest{Op: "activity-clear"}); err != nil {
		t.Fatal(err)
	}
	if list, _ := mustQuery(t, r, "activity")["activity"].([]Activity); len(list) != 0 {
		t.Fatalf("not cleared: %+v", list)
	}
}

func mustQuery(t *testing.T, r, op string) map[string]any {
	t.Helper()
	res, err := query(r, gitRequest{Op: op})
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestActivityText(t *testing.T) {
	home := gitEnv(t)
	r := newRepo(t, filepath.Join(home, "r"), "f")
	if _, err := gitIn(r, time.Minute, "", "branch", "txt1"); err != nil {
		t.Fatal(err)
	}
	_, _ = gitIn(r, time.Minute, "", "checkout", "missing-branch")
	text, _ := mustQuery(t, r, "activity-log")["text"].(string)
	i, j := strings.Index(text, "$ git branch txt1  [ok,"), strings.Index(text, "$ git checkout missing-branch  [failed,")
	if i < 0 || j < i || !strings.Contains(text[j:], "missing-branch") {
		t.Fatalf("log text:\n%s", text)
	}
}
