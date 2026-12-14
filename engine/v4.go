package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

var trayActive atomic.Bool

type GitStatus struct {
	Branch   string `json:"branch"`
	Changed  int    `json:"changed"`
	Ahead    int    `json:"ahead"`
	Behind   int    `json:"behind"`
	Upstream bool   `json:"upstream"`
	Error    bool   `json:"error"`
}

func parseStatus(out string) (s GitStatus) {
	for _, l := range strings.Split(out, "\n") {
		f := strings.Fields(l)
		switch {
		case len(f) == 0:
		case f[0] == "1" || f[0] == "2" || f[0] == "u" || f[0] == "?":
			s.Changed++
		case len(f) >= 3 && f[0] == "#" && f[1] == "branch.head":
			s.Branch = f[2]
		case len(f) >= 3 && f[0] == "#" && f[1] == "branch.upstream":
			s.Upstream = true
		case len(f) >= 4 && f[0] == "#" && f[1] == "branch.ab":
			s.Ahead, _ = strconv.Atoi(strings.TrimPrefix(f[2], "+"))
			s.Behind, _ = strconv.Atoi(strings.TrimPrefix(f[3], "-"))
		}
	}
	return
}

// gitStatuses reads every project, a few at a time. It never changes a repository.
func gitStatuses(paths []string) map[string]GitStatus {
	out := map[string]GitStatus{}
	var lock sync.Mutex
	var wg sync.WaitGroup
	slots := make(chan struct{}, 8)
	for _, p := range paths {
		if _, err := os.Stat(filepath.Join(p, ".git")); err != nil {
			continue
		}
		wg.Add(1)
		slots <- struct{}{}
		go func(p string) {
			defer func() { <-slots; wg.Done() }()
			// fsmonitor is switched off because a repository can use it to run a program.
			s, err := run(30*time.Second, "git", "--no-optional-locks", "-c", "core.fsmonitor=false", "-C", p,
				"status", "--porcelain=v2", "--branch")
			st := parseStatus(s)
			st.Error = err != nil
			lock.Lock()
			out[p] = st
			lock.Unlock()
		}(p)
	}
	wg.Wait()
	return out
}

// Backup holds what can safely move to another PC: no passwords, tokens or key contents.
type Backup struct {
	App      string    `json:"app"`
	Version  int       `json:"version"`
	Profiles []Profile `json:"profiles"`
	Rules    []Rule    `json:"rules"`
}

const backupName = "GitHubAccountManager"

func exportData(c Config) Backup { return Backup{backupName, 1, c.Profiles, c.Rules} }

// importData adds accounts and rules. Existing accounts are never overwritten.
func importData(c *Config, raw []byte) (accounts, rules int, notes []string, err error) {
	var b Backup
	if json.Unmarshal(bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf")), &b) != nil || b.App != backupName || b.Version != 1 {
		return 0, 0, nil, errors.New("this is not an account export file")
	}
	ids := map[string]string{}
	for _, p := range b.Profiles {
		old := p.ID
		found := false
		for _, x := range c.Profiles {
			if strings.EqualFold(x.Username, p.Username) {
				ids[old], found = x.ID, true
			}
		}
		if found {
			notes = append(notes, "Account already exists, kept yours: "+p.Username)
			continue
		}
		missingKey := false
		if p.SSHKey != "" && !isFile(strings.TrimSpace(p.SSHKey)) {
			p.SSHKey, missingKey = "", true
		}
		if e := validate(&p); e != nil {
			notes = append(notes, "Skipped an invalid account: "+p.Username)
			continue
		}
		if missingKey {
			notes = append(notes, "SSH key not found on this PC for: "+p.Username)
		}
		p.ID = randomHex(6)
		ids[old] = p.ID
		c.Profiles = append(c.Profiles, p)
		accounts++
	}
	for _, r := range b.Rules {
		r.Account = ids[r.Account]
		exists := false
		for _, x := range c.Rules {
			exists = exists || x.Type == r.Type && strings.EqualFold(x.Value, r.Value)
		}
		if exists {
			continue
		}
		if addRule(c, r) != nil {
			notes = append(notes, "Skipped a rule: "+r.Value)
			continue
		}
		rules++
	}
	return
}

type trayItem struct {
	Label   string
	Checked bool
	Action  func() // nil means separator
	// Disabled items are shown grayed out (the title line of the tray menu).
	Disabled bool
}

var trayWords = map[string][2]string{"en": {"Open", "Quit"}, "fr": {"Ouvrir", "Quitter"}, "ar": {"فتح", "إنهاء"}}

// trayMenu is rebuilt each time the menu opens, so it is always current.
func trayMenu(open, quit func(), fail func(error)) (items []trayItem, rtl bool) {
	mu.Lock()
	c, _ := loadConfig()
	mu.Unlock()
	words, ok := trayWords[c.Lang]
	if !ok {
		words = trayWords["en"]
	}
	def, _ := get("", "ghmanager.account")
	items = []trayItem{{Label: words[0], Action: open}, {}}
	for _, p := range c.Profiles {
		id := p.ID
		items = append(items, trayItem{Label: p.Label + " (" + p.Username + ")", Checked: id == def, Action: func() {
			if _, err := action("default", request{ID: id}); err != nil {
				fail(err)
			}
		}})
	}
	if len(c.Profiles) > 0 {
		items = append(items, trayItem{})
	}
	return append(items, trayItem{Label: words[1], Action: quit}), c.Lang == "ar"
}

// iconPNG draws the tray icon. With alert, a small orange dot says something needs you.
func iconPNG(alert bool) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, 32, 32))
	dot := func(cx, cy, r int, c color.NRGBA) {
		for y := range 32 {
			for x := range 32 {
				if (x-cx)*(x-cx)+(y-cy)*(y-cy) <= r*r {
					img.SetNRGBA(x, y, c)
				}
			}
		}
	}
	white := color.NRGBA{255, 255, 255, 255}
	dot(16, 16, 15, color.NRGBA{124, 58, 237, 255})
	for i := 0; i <= 12; i++ { // two lines joining the three dots
		dot(11, 10+i, 1, white)
		dot(11+i*10/12, 20-i*8/12, 1, white)
	}
	dot(11, 9, 3, white)
	dot(11, 23, 3, white)
	dot(22, 11, 3, white)
	if alert {
		dot(25, 7, 7, color.NRGBA{11, 7, 24, 255}) // ring in the app colour so the dot stands out
		dot(25, 7, 5, color.NRGBA{245, 185, 66, 255})
	}
	var b bytes.Buffer
	png.Encode(&b, img)
	return b.Bytes()
}

func instanceFile() string { return filepath.Join(filepath.Dir(configPath()), "instance.url") }
