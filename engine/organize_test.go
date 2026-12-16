package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"
)

func twoProjects(t *testing.T) (a, b string) {
	t.Helper()
	isolatedGit(t)
	t.Setenv("APPDATA", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	root := t.TempDir()
	a, b = filepath.Join(root, "a"), filepath.Join(root, "b")
	fakeRepo(t, a, "https://github.com/o/a")
	fakeRepo(t, b, "https://github.com/o/b")
	if _, err := action("scan", request{Folders: []string{root}}); err != nil {
		t.Fatal(err)
	}
	return
}

func tagsOf(res map[string]any) map[string][]string {
	m, _ := res["tags"].(map[string][]string)
	return m
}
func collsOf(res map[string]any) []Collection { c, _ := res["collections"].([]Collection); return c }

func TestCleanTags(t *testing.T) {
	got, err := cleanTags([]string{" work ", "Work", "client  a", "", "  "})
	if err != nil || !reflect.DeepEqual(got, []string{"work", "client a"}) {
		t.Fatalf("%v %v", got, err)
	}
	for name, in := range map[string][]string{
		"too long": {strings.Repeat("x", 25)},
		"control":  {"a\x00b"},
		"too many": {"1", "2", "3", "4", "5", "6", "7", "8", "9"},
	} {
		if _, err := cleanTags(in); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
	// line breaks and runs of spaces become one space
	if got, err := cleanTags([]string{"a\n  b"}); err != nil || !reflect.DeepEqual(got, []string{"a b"}) {
		t.Errorf("white space: %v %v", got, err)
	}
	if got, err := cleanTags([]string{strings.Repeat("é", 24)}); err != nil || len(got) != 1 {
		t.Errorf("24 letters should be fine: %v %v", got, err)
	}
}

func TestTagsAreSavedPerProjectAndClearedWithNone(t *testing.T) {
	a, b := twoProjects(t)
	res, err := action("set-tags", request{Path: a, Tags: []string{"work", "Client A", "work"}})
	if err != nil {
		t.Fatal(err)
	}
	if got := tagsOf(res)[a]; !reflect.DeepEqual(got, []string{"work", "Client A"}) {
		t.Fatalf("tags %v", got)
	}
	if _, ok := tagsOf(res)[b]; ok {
		t.Fatal("the other project got tags")
	}
	res, err = action("set-tags", request{Path: a, Tags: nil})
	if err != nil || len(tagsOf(res)) != 0 {
		t.Fatalf("not cleared: %v %v", tagsOf(res), err)
	}
	if _, err := action("set-tags", request{Path: filepath.Join(a, "..", "zzz"), Tags: []string{"x"}}); err == nil || !strings.Contains(err.Error(), "unknown project") {
		t.Fatalf("unknown project: %v", err)
	}
	if _, err := action("set-tags", request{Path: a, Tags: []string{strings.Repeat("x", 30)}}); err == nil {
		t.Fatal("long tag accepted")
	}
}

func TestCollections(t *testing.T) {
	a, b := twoProjects(t)
	res, err := action("collection-save", request{Data: "  Client   A ", Paths: []string{a, a}})
	if err != nil {
		t.Fatal(err)
	}
	id, _ := res["collection"].(string)
	cols := collsOf(res)
	if len(cols) != 1 || cols[0].ID != id || cols[0].Name != "Client A" || !reflect.DeepEqual(cols[0].Paths, []string{a}) {
		t.Fatalf("collections %+v", cols)
	}
	// change it
	res, err = action("collection-save", request{ID: id, Data: "Client A", Paths: []string{a, b}})
	if err != nil || len(collsOf(res)[0].Paths) != 2 {
		t.Fatalf("update: %v %+v", err, collsOf(res))
	}
	// same name (any case) is refused, for a new one but not for itself
	if _, err := action("collection-save", request{Data: "client a"}); err == nil || !strings.Contains(err.Error(), "already exists") {
		t.Fatalf("duplicate: %v", err)
	}
	for name, q := range map[string]request{
		"empty name":      {Data: "  "},
		"long name":       {Data: strings.Repeat("x", 41)},
		"unknown project": {Data: "X", Paths: []string{"/no/such"}},
		"unknown id":      {ID: "nope", Data: "Y"},
	} {
		if _, err := action("collection-save", q); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
	// removing a project takes it out of the collection, tags and favourites
	action("set-tags", request{Path: b, Tags: []string{"t"}})
	action("favorite", request{Path: b})
	res, err = action("remove-project", request{Path: b})
	if err != nil {
		t.Fatal(err)
	}
	if got := collsOf(res)[0].Paths; !reflect.DeepEqual(got, []string{a}) {
		t.Fatalf("collection still has the removed project: %v", got)
	}
	if len(tagsOf(res)) != 0 || len(res["favorites"].([]string)) != 0 {
		t.Fatalf("tags %v favourites %v", tagsOf(res), res["favorites"])
	}
	// delete
	res, err = action("collection-delete", request{ID: id})
	if err != nil || len(collsOf(res)) != 0 {
		t.Fatalf("delete: %v %v", err, collsOf(res))
	}
	if _, err := action("collection-delete", request{ID: id}); err == nil {
		t.Fatal("deleting twice worked")
	}
}

func TestFavouritesToggle(t *testing.T) {
	a, _ := twoProjects(t)
	res, _ := action("favorite", request{Path: a})
	if f := res["favorites"].([]string); len(f) != 1 || f[0] != a {
		t.Fatalf("%v", f)
	}
	res, _ = action("favorite", request{Path: a})
	if f := res["favorites"].([]string); len(f) != 0 {
		t.Fatalf("%v", f)
	}
}

func TestStateOfOneHundredProjectsIsQuickWhenRepeated(t *testing.T) {
	isolatedGit(t)
	t.Setenv("APPDATA", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	root := t.TempDir()
	for i := range 100 {
		fakeRepo(t, filepath.Join(root, fmt.Sprintf("r%d", i)), fmt.Sprintf("https://github.com/o/r%d", i))
	}
	if _, err := action("scan", request{Folders: []string{root}}); err != nil {
		t.Fatal(err)
	}
	action("state", request{}) // first call fills the caches
	start := time.Now()
	res, err := action("state", request{})
	if err != nil || len(res["repos"].([]Repo)) != 100 {
		t.Fatalf("%v", err)
	}
	if d := time.Since(start); d > time.Second {
		t.Fatalf("a repeated state call with 100 projects took %v (limit 1 s)", d)
	}
}

func TestALocatedProjectKeepsItsTagsCollectionsAndStar(t *testing.T) {
	a, b := twoProjects(t)
	if _, err := action("set-tags", request{Path: a, Tags: []string{"work"}}); err != nil {
		t.Fatal(err)
	}
	if _, err := action("favorite", request{Path: a}); err != nil {
		t.Fatal(err)
	}
	if _, err := action("collection-save", request{Data: "Client", Paths: []string{a, b}}); err != nil {
		t.Fatal(err)
	}
	moved := filepath.Join(filepath.Dir(a), "moved-a")
	if err := os.Rename(a, moved); err != nil {
		t.Fatal(err)
	}
	res, err := action("relocate-project", request{Path: a, To: moved})
	if err != nil {
		t.Fatal(err)
	}
	if tg := tagsOf(res); len(tg[a]) != 0 || !reflect.DeepEqual(tg[moved], []string{"work"}) {
		t.Fatalf("tags %v", tg)
	}
	st, _ := action("state", request{})
	if fav, _ := st["favorites"].([]string); !reflect.DeepEqual(fav, []string{moved}) {
		t.Fatalf("favorites %v", st["favorites"])
	}
	cols, _ := st["collections"].([]Collection)
	if len(cols) != 1 || !reflect.DeepEqual(cols[0].Paths, []string{moved, b}) {
		t.Fatalf("collections %+v", cols)
	}
	if b, _ := json.Marshal(st["projects"]); strings.Contains(string(b), strconv.Quote(a)) {
		t.Fatal("the old path is gone from the list")
	}
}

func TestLocateRefusesWhatIsNotTheProjectFolder(t *testing.T) {
	a, b := twoProjects(t)
	plain := t.TempDir()
	for name, to := range map[string]string{"not a repository": plain, "already listed": b, "empty": "", "relative": "x/y"} {
		if _, err := action("relocate-project", request{Path: a, To: to}); err == nil {
			t.Fatalf("%s must be refused", name)
		}
	}
	if _, err := action("relocate-project", request{Path: "/nope", To: plain}); err == nil {
		t.Fatal("an unknown project is refused")
	}
}

func TestAnOpenedProjectIsRemembered(t *testing.T) {
	a, b := twoProjects(t)
	clock := int64(1_000_000)
	was := opening
	opening = func() int64 { return clock }
	defer func() { opening = was }()
	res, err := action("project-opened", request{Path: a})
	if err != nil {
		t.Fatal(err)
	}
	if got := res["opened"].(map[string]int64); !reflect.DeepEqual(got, map[string]int64{a: 1_000_000}) {
		t.Fatalf("opened %v", got)
	}
	// Again within a minute: nothing changes. After a minute: the new time is kept.
	clock += 30
	res, _ = action("project-opened", request{Path: a})
	if got := res["opened"].(map[string]int64)[a]; got != 1_000_000 {
		t.Fatalf("a second open within a minute changed the time to %d", got)
	}
	clock += 90
	_, _ = action("project-opened", request{Path: b})
	res, _ = action("project-opened", request{Path: a})
	if got := res["opened"].(map[string]int64); got[a] != 1_000_120 || got[b] != 1_000_120 {
		t.Fatalf("opened %v", got)
	}
}

func TestOpeningAnUnknownFolderIsRefused(t *testing.T) {
	twoProjects(t)
	if _, err := action("project-opened", request{Path: filepath.Join(t.TempDir(), "elsewhere")}); err == nil {
		t.Fatal("an unknown project was accepted")
	}
}

func TestLastOpenedFollowsAMovedProjectAndIsForgottenWithARemovedOne(t *testing.T) {
	a, b := twoProjects(t)
	for _, p := range []string{a, b} {
		if _, err := action("project-opened", request{Path: p}); err != nil {
			t.Fatal(err)
		}
	}
	moved := filepath.Join(filepath.Dir(a), "moved-a")
	if err := os.Rename(a, moved); err != nil {
		t.Fatal(err)
	}
	res, err := action("relocate-project", request{Path: a, To: moved})
	if err != nil {
		t.Fatal(err)
	}
	got := res["opened"].(map[string]int64)
	if _, old := got[a]; old || got[moved] == 0 || got[b] == 0 {
		t.Fatalf("opened after the move %v", got)
	}
	res, err = action("remove-project", request{Path: b})
	if err != nil {
		t.Fatal(err)
	}
	if _, still := res["opened"].(map[string]int64)[b]; still {
		t.Fatalf("a removed project is still in the list of opened ones: %v", res["opened"])
	}
}
