package main

import (
	"fmt"
	"os"
	"strings"
	"sync/atomic"
	"time"
)

// The tray icon of the desktop app. The Go engine shows it (patch 0056), so the app needs no extra Rust crate.
// Closing the window can keep Repodeck running here; Quit ends both.

// exitAlreadyRunning is the exit code of an engine that found the desktop app already running. The new app sees it and ends quietly.
const exitAlreadyRunning = 3

// wantsSingleInstance: only the real desktop app (it passes its own path) is limited to one copy.
func wantsSingleInstance(o serveOptions) bool { return o.nativeTray && o.appExe != "" }

// appWindowTitle is the title of the desktop window (tauri.conf.json).
const appWindowTitle = "Repodeck"

var (
	nativeMode  atomic.Bool  // the tray belongs to the desktop app, not to the old Edge window
	behindCount atomic.Int32 // projects that are behind their remote, from the last look
	appExePath  string       // the desktop program (--app-exe); empty when the engine runs on its own
)

func trayTitle() string {
	if nativeMode.Load() {
		return "Repodeck"
	}
	return "GitHub Account Manager"
}

// keepTray: closing the window keeps Repodeck in the tray. On unless the person switched it off.
func keepTray(c Config) bool { return c.KeepTray == nil || *c.KeepTray }

type trayText struct{ open, sync, behind, quit string }

var trayTexts = map[string]trayText{
	"en": {"Open Repodeck", "Sync all projects", "%d behind", "Quit"},
	"fr": {"Ouvrir Repodeck", "Synchroniser tous les projets", "%d en retard", "Quitter"},
	"ar": {"فتح Repodeck", "مزامنة كل المشاريع", "%d متأخر", "إنهاء"},
}

// trayModel is the menu as data: Repodeck and its version, the accounts (the default one checked), Open, Sync all with the number behind, Quit.
func trayModel(c Config, def string, behind int, open, quit, sync func(), pick func(id string)) (items []trayItem, rtl bool) {
	words, ok := trayTexts[c.Lang]
	if !ok {
		words = trayTexts["en"]
	}
	items = []trayItem{{Label: "Repodeck v" + version, Action: func() {}, Disabled: true}, {}}
	for _, p := range c.Profiles {
		id := p.ID
		items = append(items, trayItem{Label: p.Label + " (" + p.Username + ")", Checked: id == def, Action: func() { pick(id) }})
	}
	if len(c.Profiles) > 0 {
		items = append(items, trayItem{})
	}
	syncLabel := words.sync
	if behind > 0 {
		syncLabel += "  (" + fmt.Sprintf(words.behind, behind) + ")"
	}
	items = append(items, trayItem{Label: words.open, Action: open}, trayItem{Label: syncLabel, Action: sync}, trayItem{}, trayItem{Label: words.quit, Action: quit})
	return items, c.Lang == "ar"
}

// nativeTrayMenu is rebuilt each time the menu opens, so it is always current.
func nativeTrayMenu(open, quit func(), fail func(error)) ([]trayItem, bool) {
	mu.Lock()
	c, _ := loadConfig()
	mu.Unlock()
	def, _ := get("", "ghmanager.account")
	return trayModel(c, def, int(behindCount.Load()), open, quit, func() { syncFromTray(fail) }, func(id string) {
		if _, err := action("default", request{ID: id}); err != nil {
			fail(err)
		}
	})
}

// syncFromTray fetches every project (fetch only, nothing is merged), then counts again.
func syncFromTray(fail func(error)) {
	mu.Lock()
	c, err := loadConfig()
	mu.Unlock()
	if err != nil {
		fail(err)
		return
	}
	syncAll(c.Repos, false)
	refreshBehind()
}

// countBehind is how many of these projects are behind their remote.
func countBehind(st map[string]GitStatus) int {
	n := 0
	for _, s := range st {
		if !s.Error && s.Upstream && s.Behind > 0 {
			n++
		}
	}
	return n
}

// refreshBehind counts again from what Git already knows (no fetch) and puts the dot on the icon.
func refreshBehind() {
	mu.Lock()
	c, _ := loadConfig()
	mu.Unlock()
	n := countBehind(gitStatuses(c.Repos))
	behindCount.Store(int32(n))
	setTrayAlert(n > 0)
}

// startNativeTray shows the icon for the desktop app and keeps the "behind" count fresh. quit ends the engine,
// and the app ends with it.
func startNativeTray(quit func()) {
	nativeMode.Store(true)
	if !startTray(focusAppOrNothing, func() { time.AfterFunc(300*time.Millisecond, quit) }) {
		return
	}
	trayActive.Store(true)
	refreshBehind()
	for range time.Tick(5 * time.Minute) {
		refreshBehind()
	}
}

func focusAppOrNothing() { focusApp() }

// autostartExe is the program Windows starts at sign-in: the desktop app when we know it, else this program.
func autostartExe() (string, error) {
	if appExePath != "" {
		return appExePath, nil
	}
	return os.Executable()
}

// autostartCommand is the line saved in the Run key. --tray starts it quietly, in the tray.
func autostartCommand(exe string) string {
	return `"` + strings.ReplaceAll(exe, `"`, "") + `" --tray`
}
