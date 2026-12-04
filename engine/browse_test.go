package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestBrowseListsFoldersFirstAndFilesOnlyWhenAsked(t *testing.T) {
	root := t.TempDir()
	os.Mkdir(filepath.Join(root, "b-dir"), 0o755)
	os.Mkdir(filepath.Join(root, "A-dir"), 0o755)
	os.WriteFile(filepath.Join(root, "key"), []byte("x"), 0o600)
	os.WriteFile(filepath.Join(root, "Another"), []byte("x"), 0o600)

	r, err := browse(root, false)
	if err != nil {
		t.Fatal(err)
	}
	es := r["entries"].([]browseEntry)
	if len(es) != 2 || es[0].Name != "A-dir" || es[1].Name != "b-dir" || !es[0].Dir {
		t.Fatalf("folders only, sorted: %+v", es)
	}
	if r["parent"] != filepath.Dir(root) {
		t.Fatalf("parent %v", r["parent"])
	}
	r, _ = browse(root, true)
	es = r["entries"].([]browseEntry)
	if len(es) != 4 || es[2].Name != "Another" || es[2].Dir || es[3].Name != "key" {
		t.Fatalf("folders then files: %+v", es)
	}
	if es[3].Path != filepath.Join(root, "key") {
		t.Fatalf("path %s", es[3].Path)
	}
}

func TestBrowseStartingPlacesAndErrors(t *testing.T) {
	r, err := browse("", false)
	if err != nil || r["roots"] != true || len(r["entries"].([]browseEntry)) == 0 {
		t.Fatalf("roots: %v %v", r, err)
	}
	if _, err := browse("relative/dir", false); err == nil {
		t.Fatal("relative path accepted")
	}
	root := t.TempDir()
	if _, err := browse(filepath.Join(root, "nope"), false); err == nil {
		t.Fatal("missing folder accepted")
	}
	f := filepath.Join(root, "f")
	os.WriteFile(f, nil, 0o600)
	if _, err := browse(f, false); err == nil {
		t.Fatal("a file is not a folder")
	}
	// quotes around a pasted path are ignored
	if _, err := browse(`"`+root+`"`, false); err != nil {
		t.Fatal(err)
	}
}

func TestBrowseTruncatesHugeFolders(t *testing.T) {
	root := t.TempDir()
	for i := 0; i < browseLimit+5; i++ {
		os.Mkdir(filepath.Join(root, "d"+string(rune('a'+i%26))+string(rune('a'+i/26%26))+string(rune('a'+i/676))), 0o755)
	}
	r, _ := browse(root, false)
	if r["truncated"] != true || len(r["entries"].([]browseEntry)) != browseLimit {
		t.Fatalf("truncated=%v n=%d", r["truncated"], len(r["entries"].([]browseEntry)))
	}
}
