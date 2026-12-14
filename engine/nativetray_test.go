package main

import (
	"bytes"
	"image/png"
	"strings"
	"testing"
)

func cfgWith(lang string) Config {
	return Config{Lang: lang, Profiles: []Profile{{ID: "a1", Label: "Personal", Username: "bob"}, {ID: "a2", Label: "Work", Username: "acme-work"}}}
}

func labels(items []trayItem) []string {
	out := []string{}
	for _, it := range items {
		if it.Action == nil {
			out = append(out, "-")
		} else {
			out = append(out, it.Label)
		}
	}
	return out
}

func TestTrayModelListsAccountsOpenSyncAndQuit(t *testing.T) {
	called := ""
	items, rtl := trayModel(cfgWith("en"), "a2", 3, trayNotes{}, func() { called = "open" }, func() { called = "quit" }, func() { called = "sync" }, func(id string) { called = "pick " + id })
	want := []string{"Repodeck v" + version, "-", "Personal (bob)", "Work (acme-work)", "-", "Open Repodeck", "Sync all projects  (3 behind)", "-", "Pause notifications", "-", "Quit"}
	got := labels(items)
	if strings.Join(got, "|") != strings.Join(want, "|") || rtl {
		t.Fatalf("menu: %q rtl=%v", got, rtl)
	}
	if !items[0].Disabled || items[2].Checked || !items[3].Checked {
		t.Fatalf("the title is grayed and only the default account is checked: %+v", items)
	}
	for i, w := range map[int]string{2: "pick a1", 3: "pick a2", 5: "open", 6: "sync", 10: "quit"} {
		items[i].Action()
		if called != w {
			t.Fatalf("item %d did %q, want %q", i, called, w)
		}
	}
}

func TestTrayModelWithoutAccountsOrBehind(t *testing.T) {
	items, _ := trayModel(Config{}, "", 0, trayNotes{}, func() {}, func() {}, func() {}, func(string) {})
	if strings.Join(labels(items), "|") != "Repodeck v"+version+"|-|Open Repodeck|Sync all projects|-|Pause notifications|-|Quit" {
		t.Fatalf("%q", labels(items))
	}
}

func TestTrayModelSpeaksFrenchAndArabic(t *testing.T) {
	fr, rtl := trayModel(cfgWith("fr"), "", 2, trayNotes{}, func() {}, func() {}, func() {}, func(string) {})
	if rtl || !strings.Contains(strings.Join(labels(fr), "|"), "2 en retard") {
		t.Fatalf("%q", labels(fr))
	}
	ar, rtl := trayModel(cfgWith("ar"), "", 0, trayNotes{}, func() {}, func() {}, func() {}, func(string) {})
	if !rtl || !strings.Contains(strings.Join(labels(ar), "|"), "إنهاء") {
		t.Fatalf("%q rtl=%v", labels(ar), rtl)
	}
}

func TestOnlyProjectsWithAnUpstreamThatAreBehindCount(t *testing.T) {
	n := countBehind(map[string]GitStatus{
		"a": {Upstream: true, Behind: 2},
		"b": {Upstream: true, Behind: 0},
		"c": {Upstream: false, Behind: 5}, // no upstream: nothing to be behind
		"d": {Upstream: true, Behind: 1, Error: true},
		"e": {Upstream: true, Behind: 9},
	})
	if n != 2 {
		t.Fatalf("got %d, want 2", n)
	}
}

func TestKeepTrayIsOnUntilSwitchedOff(t *testing.T) {
	gitEnv(t)
	res, err := action("state", request{})
	if err != nil || res["trayKeep"] != true {
		t.Fatalf("default: %v %v", res["trayKeep"], err)
	}
	res, err = action("tray-keep", request{All: false})
	if err != nil || res["trayKeep"] != false {
		t.Fatalf("off: %v %v", res["trayKeep"], err)
	}
	res, _ = action("state", request{})
	if res["trayKeep"] != false {
		t.Fatal("it stays off")
	}
	res, _ = action("tray-keep", request{All: true})
	if res["trayKeep"] != true {
		t.Fatal("and can be turned on again")
	}
}

func TestStartWithWindowsStartsTheAppQuietly(t *testing.T) {
	if got := autostartCommand(`C:\Program Files\Repodeck\Repodeck.exe`); got != `"C:\Program Files\Repodeck\Repodeck.exe" --tray` {
		t.Fatal(got)
	}
	if strings.Contains(autostartCommand(`C:\a"b.exe`), `a"b`) {
		t.Fatal("a quote in the path must not break out of the command")
	}
	appExePath = ""
	defer func() { appExePath = "" }()
	if p, err := autostartExe(); err != nil || p == "" {
		t.Fatal("without --app-exe it falls back to this program", p, err)
	}
	appExePath = `C:\Repodeck\Repodeck.exe`
	if p, _ := autostartExe(); p != `C:\Repodeck\Repodeck.exe` {
		t.Fatal(p)
	}
}

func TestNativeTrayFlags(t *testing.T) {
	o, err := parseServeFlags([]string{"--serve", "--native-tray", "--app-exe", absPath(t)})
	if err != nil || !o.nativeTray || o.appExe == "" {
		t.Fatal(o, err)
	}
	if _, err := parseServeFlags([]string{"--native-tray"}); err == nil {
		t.Fatal("--native-tray needs --serve")
	}
	if _, err := parseServeFlags([]string{"--serve", "--app-exe", "relative.exe"}); err == nil {
		t.Fatal("--app-exe must be a full path")
	}
}

func TestTrayIconWithAndWithoutTheAlertDot(t *testing.T) {
	plain, alert := iconPNG(false), iconPNG(true)
	if bytes.Equal(plain, alert) {
		t.Fatal("the alert icon must look different")
	}
	for _, b := range [][]byte{plain, alert} {
		img, err := png.Decode(bytes.NewReader(b))
		if err != nil || img.Bounds().Dx() != 32 {
			t.Fatal("not a 32 pixel png", err)
		}
	}
}

func absPath(t *testing.T) string {
	t.Helper()
	if strings.HasPrefix(t.TempDir(), "/") {
		return t.TempDir() + "/Repodeck"
	}
	return t.TempDir() + `\Repodeck.exe`
}

func TestOnlyTheDesktopAppIsLimitedToOneCopy(t *testing.T) {
	if wantsSingleInstance(serveOptions{nativeTray: true}) {
		t.Fatal("an engine started on its own (tests, tools) must not be limited")
	}
	if wantsSingleInstance(serveOptions{appExe: "C:\\Repodeck\\Repodeck.exe"}) {
		t.Fatal("no tray, no limit")
	}
	if !wantsSingleInstance(serveOptions{nativeTray: true, appExe: "C:\\Repodeck\\Repodeck.exe"}) {
		t.Fatal("the desktop app is limited to one copy")
	}
	if exitAlreadyRunning != 3 {
		t.Fatal("the Rust side waits for exit code 3")
	}
}

func TestTrayMenuShowsAReadyUpdateAndTheCheckedPauseSwitch(t *testing.T) {
	toggled := false
	items, _ := trayModel(Config{}, "", 0, trayNotes{paused: true, update: "0.6.0", toggle: func() { toggled = true }}, func() {}, func() {}, func() {}, func(string) {})
	got := strings.Join(labels(items), "|")
	if !strings.Contains(got, "Update 0.6.0 ready|-|Pause notifications|-|Quit") {
		t.Fatalf("%q", got)
	}
	for _, it := range items {
		if it.Label == "Pause notifications" {
			if !it.Checked {
				t.Fatal("the pause switch shows it is on")
			}
			it.Action()
		}
	}
	if !toggled {
		t.Fatal("the pause item switches the pause")
	}
}

func TestBehindNamesAreFolderNamesOfProjectsBehind(t *testing.T) {
	got := behindNames(map[string]GitStatus{
		`/x/b`: {Upstream: true, Behind: 1}, `/x/a`: {Upstream: true, Behind: 3},
		`/x/c`: {Upstream: true, Behind: 0}, `/x/d`: {Upstream: true, Behind: 2, Error: true},
	})
	if strings.Join(got, ",") != "a,b" {
		t.Fatalf("%v", got)
	}
}
