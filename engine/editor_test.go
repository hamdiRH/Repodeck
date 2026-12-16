package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestEditorIsVSCodeUntilChosen(t *testing.T) {
	twoProjects(t)
	res, err := action("state", request{})
	if err != nil {
		t.Fatal(err)
	}
	if res["editor"] != "code" || res["updateAuto"] != true {
		t.Fatalf("editor %v updateAuto %v", res["editor"], res["updateAuto"])
	}
}

func TestEditorChoiceIsCheckedAndSaved(t *testing.T) {
	twoProjects(t)
	exe := filepath.Join(t.TempDir(), "myedit.exe")
	if err := os.WriteFile(exe, []byte("x"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []request{
		{Editor: "vim"},
		{Editor: "custom"},
		{Editor: "custom", EditorExe: "myedit.exe"},
		{Editor: "custom", EditorExe: filepath.Join(t.TempDir(), "missing.exe")},
	} {
		if _, err := action("editor-choice", bad); err == nil {
			t.Fatalf("%+v was accepted", bad)
		}
	}
	res, err := action("editor-choice", request{Editor: "custom", EditorExe: `"` + exe + `"`})
	if err != nil {
		t.Fatal(err)
	}
	if res["editor"] != "custom" || res["editorPath"] != exe {
		t.Fatalf("saved %v %v", res["editor"], res["editorPath"])
	}
	// Choosing a program-less editor forgets the path.
	res, err = action("editor-choice", request{Editor: "cursor", EditorExe: exe})
	if err != nil || res["editor"] != "cursor" || res["editorPath"] != "" {
		t.Fatalf("cursor: %v %v", res, err)
	}
}

func TestUpdateAutoSwitch(t *testing.T) {
	twoProjects(t)
	res, _ := action("update-auto", request{All: false})
	if res["updateAuto"] != false {
		t.Fatalf("not off: %v", res["updateAuto"])
	}
	res, _ = action("update-auto", request{All: true})
	if res["updateAuto"] != true {
		t.Fatalf("not on: %v", res["updateAuto"])
	}
}
