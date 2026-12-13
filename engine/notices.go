package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
)

// Notices (patch 0057): one short list of things worth knowing (projects behind, an update ready, a scan that finished,
// a login that needs attention). The window shows it behind the bell, and Windows shows a small notice for the important ones.
// A notice never holds a token, a password or a private file name.

const maxNotices = 100

// Notice is one line in the list. Kind is info, ok, warn or danger.
type Notice struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"`
	Key   string `json:"key"`
	Title string `json:"title"`
	Text  string `json:"text"`
	At    int64  `json:"at"` // unix milliseconds
	Read  bool   `json:"read"`
}

type noticeFile struct {
	Paused bool     `json:"paused"`
	Items  []Notice `json:"items"`
}

var noticeMu sync.Mutex

func noticesPath() string { return filepath.Join(filepath.Dir(configPath()), "notices.json") }

func loadNotices() noticeFile {
	var f noticeFile
	if b, err := os.ReadFile(noticesPath()); err == nil {
		_ = json.Unmarshal(b, &f)
	}
	if f.Items == nil {
		f.Items = []Notice{}
	}
	return f
}

func saveNotices(f noticeFile) error {
	p := noticesPath()
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return err
	}
	b, _ := json.MarshalIndent(f, "", "  ")
	if err := os.WriteFile(p+".tmp", b, 0o600); err != nil {
		return err
	}
	return os.Rename(p+".tmp", p)
}

func validNoticeKind(k string) bool {
	return slices.Contains([]string{"info", "ok", "warn", "danger"}, k)
}

func clipText(s string, n int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) > n {
		r = r[:n]
	}
	return string(r)
}

// wantsBalloon: Windows shows a notice only for what needs attention, and for a ready update.
func wantsBalloon(n Notice) bool {
	return n.Kind == "warn" || n.Kind == "danger" || strings.HasPrefix(n.Key, "update:")
}

// postNotice adds a notice. The same key with the same words is ignored. The same key with new words replaces the old one
// and counts as new again. It reports whether the person should be told now.
func postNotice(kind, key, title, text string) (bool, error) {
	if !validNoticeKind(kind) {
		return false, errors.New("unknown notice kind")
	}
	title, text, key = clipText(title, 80), clipText(text, 200), clipText(key, 80)
	if title == "" {
		return false, errors.New("a notice needs a title")
	}
	noticeMu.Lock()
	defer noticeMu.Unlock()
	f := loadNotices()
	if key != "" {
		for _, n := range f.Items {
			if n.Key == key && n.Title == title && n.Text == text && n.Kind == kind {
				return false, nil
			}
		}
		f.Items = slices.DeleteFunc(f.Items, func(n Notice) bool { return n.Key == key })
	}
	n := Notice{ID: randomHex(6), Kind: kind, Key: key, Title: title, Text: text, At: time.Now().UnixMilli()}
	f.Items = append([]Notice{n}, f.Items...)
	if len(f.Items) > maxNotices {
		f.Items = f.Items[:maxNotices]
	}
	if err := saveNotices(f); err != nil {
		return false, err
	}
	if wantsBalloon(n) && !f.Paused {
		go showBalloon(n.Kind, n.Title, n.Text)
	}
	return true, nil
}

// resolveNotice removes the notice of a problem that is gone (the project is up to date, the login works again).
func resolveNotice(key string) {
	if key == "" {
		return
	}
	noticeMu.Lock()
	defer noticeMu.Unlock()
	f := loadNotices()
	before := len(f.Items)
	f.Items = slices.DeleteFunc(f.Items, func(n Notice) bool { return n.Key == key })
	if len(f.Items) != before {
		_ = saveNotices(f)
	}
}

func noticesPaused() bool {
	noticeMu.Lock()
	defer noticeMu.Unlock()
	return loadNotices().Paused
}

func setNoticesPaused(on bool) error {
	noticeMu.Lock()
	defer noticeMu.Unlock()
	f := loadNotices()
	f.Paused = on
	return saveNotices(f)
}

func noticeResult(f noticeFile) map[string]any {
	unread := 0
	for _, n := range f.Items {
		if !n.Read {
			unread++
		}
	}
	return map[string]any{"notices": f.Items, "unread": unread, "paused": f.Paused}
}

// noticeAction handles the notices-* calls. It does not touch the main config, so it runs without that lock.
func noticeAction(name string, q request) (map[string]any, error) {
	switch name {
	case "notices":
	case "notices-read":
		noticeMu.Lock()
		f := loadNotices()
		for i := range f.Items {
			if q.All || f.Items[i].ID == q.ID {
				f.Items[i].Read = true
			}
		}
		err := saveNotices(f)
		noticeMu.Unlock()
		if err != nil {
			return nil, err
		}
	case "notices-clear":
		noticeMu.Lock()
		f := loadNotices()
		f.Items = []Notice{}
		err := saveNotices(f)
		noticeMu.Unlock()
		if err != nil {
			return nil, err
		}
	case "notices-pause":
		if err := setNoticesPaused(q.All); err != nil {
			return nil, err
		}
	case "notice-add":
		// The window reports what only it knows (a login that failed). Only login notices are accepted from outside.
		if !strings.HasPrefix(q.Key, "login:") {
			return nil, errors.New("this notice is not accepted")
		}
		if _, err := postNotice(q.Kind, q.Key, q.Title, q.Text); err != nil {
			return nil, err
		}
	case "notice-resolve":
		if !strings.HasPrefix(q.Key, "login:") {
			return nil, errors.New("this notice is not accepted")
		}
		resolveNotice(q.Key)
	default:
		return nil, errors.New("unknown action")
	}
	noticeMu.Lock()
	defer noticeMu.Unlock()
	return noticeResult(loadNotices()), nil
}

func isNoticeAction(name string) bool {
	return slices.Contains([]string{"notices", "notices-read", "notices-clear", "notices-pause", "notice-add", "notice-resolve"}, name)
}

// behindNotice turns the projects that are behind into one notice (or removes it when none are).
func behindNotice(names []string) {
	if len(names) == 0 {
		resolveNotice("behind")
		return
	}
	slices.Sort(names)
	title := fmt.Sprintf("%d projects are behind", len(names))
	if len(names) == 1 {
		title = "1 project is behind"
	}
	shown := names
	if len(shown) > 3 {
		shown = shown[:3]
	}
	text := strings.Join(shown, ", ")
	if len(names) > len(shown) {
		text += fmt.Sprintf(" and %d more", len(names)-len(shown))
	}
	_, _ = postNotice("warn", "behind", title, text)
}

// updateNotice tells that an update is ready. res is what updateCheck returned.
func updateNotice(res map[string]any) {
	if res == nil || res["available"] != true {
		return
	}
	latest, _ := res["latest"].(string)
	if latest == "" {
		return
	}
	_, _ = postNotice("info", "update:"+latest, "Update "+latest+" is ready", "Open Repodeck to install it.")
}

// scanNotice tells that a scan finished.
func scanNotice(added, total int) {
	text := fmt.Sprintf("%d projects in the list, %d new", total, added)
	_, _ = postNotice("ok", "", "Scan finished", text)
}

// unreadUpdate is the version of an update notice nobody opened yet, for the tray menu.
func unreadUpdate() string {
	noticeMu.Lock()
	defer noticeMu.Unlock()
	for _, n := range loadNotices().Items {
		if !n.Read && strings.HasPrefix(n.Key, "update:") {
			return strings.TrimPrefix(n.Key, "update:")
		}
	}
	return ""
}
