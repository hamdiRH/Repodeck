package main

import "testing"

func TestWelcomeIsRememberedOnceDone(t *testing.T) {
	gitEnv(t)
	res, err := action("state", request{})
	if err != nil || res["welcome"] != false {
		t.Fatalf("a new install has not finished the welcome: %v %v", res["welcome"], err)
	}
	res, err = action("welcome-done", request{})
	if err != nil || res["welcome"] != true {
		t.Fatalf("after welcome-done: %v %v", res["welcome"], err)
	}
	res, err = action("state", request{})
	if err != nil || res["welcome"] != true {
		t.Fatalf("it stays done: %v %v", res["welcome"], err)
	}
}

func TestToolInfoSaysWhereGitIs(t *testing.T) {
	gitEnv(t)
	for _, x := range toolInfo() {
		if x.ID == "git" && x.OK && x.Path == "" {
			t.Fatalf("git was found but has no path: %+v", x)
		}
	}
}
