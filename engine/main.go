package main

import (
	"cmp"
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

//go:embed ui.html
var page []byte

//go:embed i18n.js
var words []byte

//go:embed drawer.js
var drawerJS []byte

//go:embed drawer.css
var drawerCSS []byte

//go:embed more.js
var moreJS []byte

//go:embed about.js
var aboutJS []byte

//go:embed main.js
var mainJS []byte

var assets = map[string]struct {
	kind string
	body *[]byte
}{
	"/i18n.js":    {"text/javascript", &words},
	"/drawer.js":  {"text/javascript", &drawerJS},
	"/drawer.css": {"text/css", &drawerCSS},
	"/more.js":    {"text/javascript", &moreJS},
	"/about.js":   {"text/javascript", &aboutJS},
	"/main.js":    {"text/javascript", &mainJS},
}

var (
	mu      sync.Mutex
	clients atomic.Int32
)

type request struct {
	Profile   Profile    `json:"profile"`
	ID        string     `json:"id"`
	Path      string     `json:"path"`
	Folders   []string   `json:"folders"`
	All       bool       `json:"all"`
	Theme     string     `json:"theme"`
	View      string     `json:"view"`
	Terminal  string     `json:"terminal"`
	CmderPath string     `json:"cmderPath"`
	Editor    string     `json:"editor"`     // editor-choice: code, cursor or custom
	EditorExe string     `json:"editorPath"` // editor-choice: the program for custom
	Exe       string     `json:"exe"`        // git-exe: the git.exe the person chose (empty clears it)
	Tab       string     `json:"tab"`
	Paths     []string   `json:"paths"`
	Rule      Rule       `json:"rule"`
	URL       string     `json:"url"`
	Dest      string     `json:"dest"`
	Protocol  string     `json:"protocol"`
	App       string     `json:"app"`
	Lang      string     `json:"lang"`
	Data      string     `json:"data"`
	Tags      []string   `json:"tags"`
	Files     bool       `json:"files"` // browse: list files too
	Depth     int        `json:"depth"` // scan: folder levels to search (0 = saved or default)
	Kind      string     `json:"kind"`  // update calls: "setup" or "portable"; notices: info, ok, warn or danger
	To        string     `json:"to"`    // relocate-project: the folder where the project is now
	Key       string     `json:"key"`   // notices: what the notice is about
	Title     string     `json:"title"` // notices
	Text      string     `json:"text"`  // notices
	Git       gitRequest `json:"git"`
}

func randomHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func state(c Config) map[string]any {
	def := defaultAccount()
	tags, cols := organizeState(c)
	repos := make([]Repo, len(c.Repos))
	each(len(c.Repos), func(i int) {
		p := c.Repos[i]
		r, ok := describe(p)
		if ok {
			r.Warnings = warnings(c, r, def)
		} else {
			// Keep it listed (unplugged drive, moved folder) until the user removes it.
			r = Repo{Path: p, Name: filepath.Base(p), Missing: true}
		}
		repos[i] = r
	})
	warn := setupWarning()
	if c.Profiles == nil {
		c.Profiles = []Profile{}
	}
	return map[string]any{"profiles": c.Profiles, "folders": c.Folders, "repos": repos, "default": def, "warning": warn, "theme": c.Theme,
		"view": c.View, "terminal": c.Terminal, "cmderPath": c.CmderPath, "removed": len(c.Removed),
		"rules": append([]Rule{}, c.Rules...), "favorites": append([]string{}, c.Favorites...), "opened": openedOf(c), "tags": tags, "collections": cols, "autostart": autostartOn(), "tab": c.Tab, "cloneDir": c.CloneDir, "scanDepth": scanDepthOr(0, c.ScanDepth), "lang": c.Lang, "welcome": c.Welcome, "trayKeep": keepTray(c), "editor": editorKind(c), "editorPath": c.EditorPath, "gitFound": gitFound(), "gitExe": c.GitExe, "updateAuto": c.UpdateAuto == nil || *c.UpdateAuto, "tray": trayActive.Load(), "version": version, "buildId": buildID(), "channel": channel}
}

func find(c Config, id string) (Profile, error) {
	for _, p := range c.Profiles {
		if p.ID == id {
			return p, nil
		}
	}
	return Profile{}, errors.New("account not found")
}

func action(name string, q request) (map[string]any, error) {
	mu.Lock()
	defer mu.Unlock()
	c, err := loadConfig()
	if err != nil {
		return nil, fmt.Errorf("cannot read %s: %w", configPath(), err)
	}
	applyGitExe(c.GitExe)
	msg, extra := "", map[string]any{}
	known := func() error {
		if !slices.Contains(c.Repos, q.Path) {
			return errors.New("unknown project, scan again")
		}
		return nil
	}
	switch name {
	case "state":
	case "lang":
		if !slices.Contains([]string{"en", "fr", "ar"}, q.Lang) {
			return nil, errors.New("unknown language")
		}
		c.Lang = q.Lang
	case "tray-keep":
		on := q.All
		c.KeepTray = &on
	case "welcome-done":
		c.Welcome = true
	case "export":
		extra["backup"] = exportData(c)
	case "import":
		accounts, rules, notes, err := importData(&c, []byte(q.Data))
		if err != nil {
			return nil, err
		}
		if len(notes) > 0 {
			extra["notes"] = notes
		}
		msg = fmt.Sprintf("Imported %d accounts and %d rules", accounts, rules)
	case "tab":
		if q.Tab != "accounts" && q.Tab != "projects" {
			return nil, errors.New("unknown tab")
		}
		c.Tab = q.Tab
	case "add-rule":
		if err := addRule(&c, q.Rule); err != nil {
			return nil, err
		}
		msg = "Rule saved"
	case "delete-rule":
		c.Rules = slices.DeleteFunc(c.Rules, func(r Rule) bool { return r.ID == q.ID })
		msg = "Rule removed. Projects keep their current account"
	case "preview-rules":
		extra["matches"] = matches(c, c.Repos)
	case "apply-rules":
		// Only the projects the user just confirmed.
		list := slices.DeleteFunc(matches(c, c.Repos), func(m Match) bool { return !slices.Contains(q.Paths, m.Path) })
		done, failed := assignMany(c, list)
		if len(failed) > 0 {
			extra["failed"] = failed
		}
		msg = fmt.Sprintf("Rules applied to %d projects", done)
	case "bulk":
		if q.ID != "" {
			if _, err := find(c, q.ID); err != nil {
				return nil, err
			}
		}
		list := []Match{}
		for _, p := range q.Paths {
			if !slices.Contains(c.Repos, p) {
				return nil, errors.New("unknown project, scan again")
			}
			if _, ok := describe(p); ok {
				list = append(list, Match{p, q.ID})
			}
		}
		done, failed := assignMany(c, list)
		if len(failed) > 0 {
			extra["failed"] = failed
		}
		msg = fmt.Sprintf("Updated %d projects", done)
	case "theme":
		if q.Theme != "light" && q.Theme != "dark" {
			return nil, errors.New("unknown theme")
		}
		c.Theme = q.Theme
	case "view":
		if q.View != "list" && q.View != "grid" {
			return nil, errors.New("unknown view")
		}
		c.View = q.View
	case "terminal-choice":
		if !slices.Contains([]string{"auto", "wt", "cmder", "cmd"}, q.Terminal) {
			return nil, errors.New("unknown terminal")
		}
		path := strings.Trim(strings.TrimSpace(q.CmderPath), `"`)
		if q.Terminal == "cmder" && path != "" && findCmder(path) == "" {
			return nil, errors.New("Cmder.exe was not found in " + path)
		}
		c.Terminal, c.CmderPath = q.Terminal, path
		msg = "Terminal choice saved"
	case "editor-choice":
		kind, path, err := checkEditor(q.Editor, q.EditorExe)
		if err != nil {
			return nil, err
		}
		c.Editor, c.EditorPath = kind, path
		msg = "Editor choice saved"
	case "git-exe":
		exe, err := checkGitExe(q.Exe)
		if err != nil {
			return nil, err
		}
		c.GitExe = exe
		applyGitExe(exe)
		msg = "Git choice saved"
	case "update-auto":
		on := q.All
		c.UpdateAuto = &on
	case "project-opened":
		if err := known(); err != nil {
			return nil, err
		}
		markOpened(&c, q.Path)
	case "favorite":
		if err := known(); err != nil {
			return nil, err
		}
		if slices.Contains(c.Favorites, q.Path) {
			c.Favorites = slices.DeleteFunc(c.Favorites, func(p string) bool { return p == q.Path })
		} else {
			c.Favorites = append(c.Favorites, q.Path)
		}
	case "set-tags":
		if err := setTags(&c, q.Path, q.Tags); err != nil {
			return nil, err
		}
	case "collection-save":
		id, err := saveCollection(&c, q.ID, q.Data, q.Paths)
		if err != nil {
			return nil, err
		}
		extra["collection"] = id
	case "collection-delete":
		if err := deleteCollection(&c, q.ID); err != nil {
			return nil, err
		}
		msg = "Collection deleted. The projects in it are not touched"
	case "autostart":
		err := setAutostart(q.All)
		startMu.Lock()
		startState.known = false
		startMu.Unlock()
		if err != nil {
			return nil, err
		}
	case "remove-project":
		if err := known(); err != nil {
			return nil, err
		}
		c.Repos = slices.DeleteFunc(c.Repos, func(p string) bool { return p == q.Path })
		c.Removed = append(c.Removed, q.Path)
		forgetProject(&c, q.Path)
		msg = "Removed from the list. No files were touched"
	case "relocate-project":
		if err := known(); err != nil {
			return nil, err
		}
		if err := moveProject(&c, q.Path, q.To); err != nil {
			return nil, err
		}
		msg = "Folder located. Tags, collections and favourites came with it"
	case "restore":
		for _, p := range c.Removed {
			if !hasPath(c.Repos, p) {
				c.Repos = append(c.Repos, p)
			}
		}
		slices.Sort(c.Repos)
		c.Removed = nil
		msg = "Removed projects are back"
	case "save":
		p := q.Profile
		if err := validate(&p); err != nil {
			return nil, err
		}
		i := slices.IndexFunc(c.Profiles, func(x Profile) bool { return x.ID == p.ID })
		if i < 0 {
			p.ID = randomHex(6)
			c.Profiles = append(c.Profiles, p)
		} else {
			c.Profiles[i] = p
			// Re-apply so edits reach the projects that already use this account.
			if def, _ := get("", "ghmanager.account"); def == p.ID {
				if err := assign("", p); err != nil {
					return nil, err
				}
			}
			for _, r := range append(slices.Clone(c.Repos), c.Removed...) {
				if id, _ := get(r, "ghmanager.account"); id == p.ID {
					if err := assign(r, p); err != nil {
						return nil, err
					}
				}
			}
		}
		msg = "Account saved"
	case "delete":
		for _, r := range append(slices.Clone(c.Repos), c.Removed...) {
			if id, _ := get(r, "ghmanager.account"); id == q.ID {
				if err := unassign(r); err != nil {
					return nil, err
				}
			}
		}
		if def, _ := get("", "ghmanager.account"); def == q.ID {
			if err := unassign(""); err != nil {
				return nil, err
			}
		}
		c.Rules = slices.DeleteFunc(c.Rules, func(r Rule) bool { return r.Account == q.ID })
		c.Profiles = slices.DeleteFunc(c.Profiles, func(x Profile) bool { return x.ID == q.ID })
		msg = "Account removed"
	case "default":
		p, err := find(c, q.ID)
		if err != nil {
			return nil, err
		}
		if err := assign("", p); err != nil {
			return nil, err
		}
		msg = "Default account is now " + p.Label
		// Also switch GitHub CLI if installed; harmless if it is not.
		if _, err := run(10*time.Second, "gh", "auth", "switch", "--hostname", "github.com", "--user", p.Username); err == nil {
			msg += " (GitHub CLI switched too)"
		}
	case "assign":
		if err := known(); err != nil {
			return nil, err
		}
		if q.ID == "" {
			err = unassign(q.Path)
			msg = "Project follows the default account"
		} else {
			var p Profile
			if p, err = find(c, q.ID); err == nil {
				err = assign(q.Path, p)
				msg = filepath.Base(q.Path) + " now uses " + p.Label
			}
		}
		if err != nil {
			return nil, err
		}
	case "scan":
		var folders []string
		for _, f := range q.Folders {
			f = strings.Trim(strings.TrimSpace(f), `"`)
			if f == "" {
				continue
			}
			if s, err := os.Stat(f); !filepath.IsAbs(f) || err != nil || !s.IsDir() {
				return nil, errors.New("folder not found: " + f)
			}
			folders = append(folders, f)
		}
		c.Folders = folders
		if q.All {
			folders = drives()
		}
		c.ScanDepth = scanDepthOr(q.Depth, c.ScanDepth)
		known := c.Repos
		progress.mu.Lock()
		progress.known = slices.Clone(known)
		progress.mu.Unlock()
		c.Repos = merge(known, scan(folders, c.ScanDepth), c.Removed)
		if progress.stop.Load() {
			extra["stopped"] = true
		}
		added := slices.DeleteFunc(slices.Clone(c.Repos), func(p string) bool { return hasPath(known, p) })
		done, failed := assignMany(c, matches(c, added))
		if len(failed) > 0 {
			extra["failed"] = failed
		}
		extra["added"] = len(added)
		extra["addedPaths"] = added
		msg = fmt.Sprintf("%d new, %d GitHub projects in the list", len(added), len(c.Repos))
		scanNotice(len(added), len(c.Repos))
		if done > 0 {
			msg += fmt.Sprintf(". Rules set the account on %d", done)
		}
	default:
		return nil, errors.New("unknown action")
	}
	if name != "state" {
		if err := saveConfig(c); err != nil {
			return nil, err
		}
	}
	extra["message"] = msg
	for k, v := range state(c) {
		extra[k] = v
	}
	return extra, nil
}

// slow actions talk to GitHub or wait for the user, so they run without the lock.
func slow(name string, q request) (map[string]any, error) {
	mu.Lock()
	c, err := loadConfig()
	mu.Unlock()
	if err != nil {
		return nil, err
	}
	if name == "status" {
		return connections(), nil
	}
	switch name {
	case "git-view", "git-info", "git-diff", "git-commit", "git-sync", "git-branch", "git-discard", "git-patch", "git-undo", "git-query", "git-do", "git-run", "git-output", "git-stop":
		if !slices.Contains(c.Repos, q.Path) {
			return nil, errors.New("unknown project, scan again")
		}
		return gitAction(name, q.Path, q.Git)
	}
	if name == "dashboard-info" {
		return dashboardInfo(c.Repos), nil
	}
	if name == "git-status" {
		list := c.Repos
		if q.Path != "" {
			if !slices.Contains(c.Repos, q.Path) {
				return nil, errors.New("unknown project, scan again")
			}
			list = []string{q.Path}
		}
		return map[string]any{"git": gitStatuses(list)}, nil
	}
	if name == "all-sync" {
		list := c.Repos
		if len(q.Paths) > 0 {
			list = nil
			for _, p := range q.Paths {
				if !slices.Contains(c.Repos, p) {
					return nil, errors.New("unknown project, scan again")
				}
				list = append(list, p)
			}
		}
		return map[string]any{"rows": syncAll(list, q.App == "pull")}, nil
	}
	if name == "no-reply" {
		email, err := noReplyEmail(strings.TrimSpace(q.ID))
		return map[string]any{"email": email}, err
	}
	if name == "open" {
		if !slices.Contains(c.Repos, q.Path) {
			return nil, errors.New("unknown project, scan again")
		}
		target := q.Path
		switch q.App {
		case "code":
			return map[string]any{}, openEditor(editorKind(c), c.EditorPath, target)
		case "explorer":
		case "pr":
			link, err := pullRequestURL(q.Path)
			if err != nil {
				return nil, err
			}
			target = link
		case "commit":
			link, err := commitURL(q.Path, q.ID)
			if err != nil {
				return nil, err
			}
			target = link
		case "link":
			link, err := helpLink(q.URL)
			if err != nil {
				return nil, err
			}
			target = link
		case "pull":
			link, err := ownPullURL(q.Path, q.URL)
			if err != nil {
				return nil, err
			}
			target = link
		case "github":
			r, ok := describe(q.Path)
			if !ok {
				return nil, errors.New("no GitHub remote")
			}
			path, _, err := repoPath(r.GitHub)
			if err != nil {
				return nil, err
			}
			target = "https://github.com/" + path
		default:
			return nil, errors.New("unknown application")
		}
		return map[string]any{}, openApp(q.App, target)
	}
	if name == "clone" {
		p, err := find(c, q.ID)
		if err != nil {
			return nil, errors.New("choose an account")
		}
		dest, err := clone(p, q.URL, q.Dest, q.Protocol)
		if dest == "" {
			return nil, err
		}
		// Add it to the list even if setting the account failed.
		mu.Lock()
		defer mu.Unlock()
		c, e := loadConfig()
		if e != nil {
			return nil, e
		}
		c.Repos = merge(c.Repos, []string{dest}, nil)
		c.Removed = slices.DeleteFunc(c.Removed, func(x string) bool { return samePath(x, dest) })
		c.CloneDir = filepath.Dir(dest)
		if e := saveConfig(c); e != nil {
			return nil, e
		}
		if err != nil {
			return nil, err
		}
		res := state(c)
		res["message"] = "Cloned to " + dest + " using " + p.Label
		return res, nil
	}
	if name == "terminal" {
		if !slices.Contains(c.Repos, q.Path) {
			return nil, errors.New("unknown project, scan again")
		}
		id, ok := get(q.Path, "ghmanager.account")
		if !ok {
			id, _ = get("", "ghmanager.account")
		}
		p, err := find(c, id)
		if err != nil {
			return nil, errors.New("choose an account for this project or set a default first")
		}
		token, err := run(20*time.Second, "gh", "auth", "token", "--hostname", "github.com", "--user", p.Username)
		if err != nil {
			return nil, errors.New("GitHub CLI has no login for " + p.Username + ". Install gh, then click \"Sign in gh\" on that account")
		}
		if err := openTerminal(c.Terminal, c.CmderPath, p.Username, token, q.Path); err != nil {
			return nil, err
		}
		return map[string]any{"message": "Terminal opened as " + p.Username}, nil
	}
	if name == "test-repo" {
		if !slices.Contains(c.Repos, q.Path) {
			return nil, errors.New("unknown project, scan again")
		}
		out, err := run(3*time.Minute, "git", "-C", q.Path, "push", "--dry-run", "origin", "HEAD")
		if err != nil {
			return nil, errors.New("Push check failed:\n" + out)
		}
		return map[string]any{"message": "Push access OK (dry run, nothing was uploaded)"}, nil
	}
	p, draft, err := accountFor(c, name, q)
	if err != nil {
		return nil, err
	}
	switch name {
	case "verify":
		if err := verify(p.Username); err != nil {
			return nil, err
		}
		return map[string]any{"message": "GitHub confirms the saved login is " + p.Username}, nil
	case "repo-list":
		list, err := listRepos(p.Username)
		if err != nil {
			return nil, err
		}
		return map[string]any{"repos": list}, nil
	case "logout":
		if _, err := run(time.Minute, "git", "credential-manager", "github", "logout", p.Username); err != nil {
			return nil, errors.New("Sign out failed: " + err.Error())
		}
		return map[string]any{"message": "Signed out " + p.Username}, nil
	case "gh-logout":
		if _, err := run(time.Minute, "gh", "auth", "logout", "--hostname", "github.com", "--user", p.Username); err != nil {
			return nil, errors.New("gh sign out failed: " + err.Error())
		}
		return map[string]any{"message": "GitHub CLI signed out " + p.Username}, nil
	case "gh-login":
		if _, err := exec.LookPath("gh"); err != nil {
			return nil, errors.New("GitHub CLI is not installed. Get it from cli.github.com, then reopen this app")
		}
		cmd := "echo Sign in as " + p.Username + ". If asked to authenticate Git, answer n && gh auth login --hostname github.com --git-protocol https --web"
		// gh makes the newest login active, so switch back to the default afterwards.
		def, _ := get("", "ghmanager.account")
		if d, err := find(c, def); err == nil && userRe.MatchString(d.Username) && d.ID != p.ID {
			cmd += " && gh auth switch --hostname github.com --user " + d.Username
		}
		h, _ := os.UserHomeDir()
		if err := console("GitHub CLI sign in", cmd, h, os.Environ()); err != nil {
			return nil, err
		}
		return map[string]any{"message": "Finish in the terminal window, then click Refresh status"}, nil
	case "login":
		args := []string{"credential-manager", "github", "login", "--username", p.Username, "--browser"}
		_, err := run(5*time.Minute, "git", append(args, "--force")...)
		// Some versions may not know --force; retry without it.
		if err != nil && strings.Contains(err.Error(), "--force") {
			_, err = run(5*time.Minute, "git", args...)
		}
		if err != nil {
			return nil, errors.New("Sign-in did not finish: " + err.Error())
		}
		return map[string]any{"message": "Sign-in finished. Check that the browser used " + p.Username}, nil
	case "keygen":
		h, err := os.UserHomeDir()
		if err != nil {
			return nil, err
		}
		key := p.SSHKey
		if key == "" {
			key = filepath.Join(h, ".ssh", "ghm_"+p.Username)
			if err := os.MkdirAll(filepath.Dir(key), 0o700); err != nil {
				return nil, err
			}
			if _, err := os.Stat(key); errors.Is(err, os.ErrNotExist) {
				if _, err := run(30*time.Second, "ssh-keygen", "-t", "ed25519", "-f", key, "-N", "", "-C", cmp.Or(p.Email, p.Username)); err != nil {
					return nil, err
				}
			}
		}
		pub, err := os.ReadFile(key + ".pub")
		if err != nil {
			return nil, errors.New("public key not found: " + key + ".pub")
		}
		if draft {
			// not saved yet: the dialog keeps the key path and saves it with the account at the end
			return map[string]any{"message": "", "publicKey": string(pub), "sshKey": key}, nil
		}
		q.Profile = p
		q.Profile.SSHKey = key
		res, err := action("save", q)
		if err != nil {
			return nil, err
		}
		res["publicKey"] = string(pub)
		res["message"] = ""
		return res, nil
	case "test-ssh":
		if p.SSHKey == "" {
			return nil, errors.New("this account has no SSH key")
		}
		// GitHub always exits 1 here, so look at the text.
		out, _ := run(30*time.Second, "ssh", "-i", p.SSHKey, "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes",
			"-o", "StrictHostKeyChecking=accept-new", "-T", "git@github.com")
		if !strings.Contains(strings.ToLower(out), "hi "+strings.ToLower(p.Username)+"!") {
			return nil, errors.New("SSH check failed:\n" + out)
		}
		return map[string]any{"message": "SSH works for " + p.Username}, nil
	}
	return nil, errors.New("unknown action")
}

func handler(host, token string, quit func()) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		if r.URL.Path == "/" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			w.Write(page)
			return
		}
		if a, ok := assets[r.URL.Path]; ok {
			w.Header().Set("Content-Type", a.kind+"; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			w.Write(*a.body)
			return
		}
		if r.URL.Path == "/alive" {
			if r.URL.Query().Get("t") != token {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			w.Header().Set("Content-Type", "text/event-stream")
			fmt.Fprint(w, "data: ok\n\n")
			w.(http.Flusher).Flush()
			clients.Add(1)
			<-r.Context().Done()
			clients.Add(-1)
			return
		}
		if r.URL.Path == "/avatar" {
			u := r.URL.Query().Get("u")
			if r.URL.Query().Get("t") != token || !userRe.MatchString(u) {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			b, err := avatar(u)
			if err != nil {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", http.DetectContentType(b))
			w.Write(b)
			return
		}
		name, ok := strings.CutPrefix(r.URL.Path, "/api/")
		if !ok || r.Method != http.MethodPost || r.Header.Get("X-Token") != token {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		var q request
		var res map[string]any
		err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<20)).Decode(&q)
		if err == nil {
			switch name {
			case "quit":
				defer quit()
				res = map[string]any{}
			case "scan-progress":
				res = scanProgress() // does not take the lock: it is read while a scan runs
			case "update-progress":
				res = updateProgress() // does not take the lock: it is read while the file downloads
			case "scan-stop":
				res = scanStop() // does not take the lock either: it ends the scan that holds it
			case "browse":
				res, err = browse(q.Path, q.Files) // read only, no lock
			case "update-check":
				res, err = updateCheck(r.Context(), q)
				if err == nil {
					updateNotice(res)
				}
			case "update-download":
				res, err = updateDownload(r.Context(), q)
			case "login", "logout", "verify", "gh-login", "gh-logout", "status", "git-status", "git-view", "git-info", "git-diff", "git-commit", "git-sync", "git-branch", "git-discard", "git-patch", "git-undo", "git-query", "git-do", "git-run", "git-output", "git-stop", "terminal", "open", "clone", "keygen", "test-ssh", "test-repo", "all-sync", "no-reply", "repo-list", "dashboard-info":
				res, err = slow(name, q)
			default:
				if isNoticeAction(name) {
					res, err = noticeAction(name, q) // its own file and lock
				} else {
					res, err = action(name, q)
				}
			}
		}
		w.Header().Set("Content-Type", "application/json")
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			res = map[string]any{"error": err.Error()}
		}
		json.NewEncoder(w).Encode(res)
	})
}

// alreadyRunning shows the window of the running copy, so there is only one tray icon.
func alreadyRunning() bool {
	if firstInstance() {
		return false
	}
	web := &http.Client{Timeout: time.Second}
	for range 10 { // the other copy may still be starting
		if b, err := os.ReadFile(instanceFile()); err == nil {
			if res, err := web.Get(strings.Split(string(b), "#")[0]); err == nil {
				res.Body.Close()
				if !focusWindow() {
					openWindow(string(b))
				}
				return true
			}
		}
		time.Sleep(300 * time.Millisecond)
	}
	return false
}

func main() {
	opt, err := parseServeFlags(os.Args[1:])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	if opt.serve {
		runHeadless(opt)
		return
	}
	quiet := len(os.Args) > 1 && os.Args[1] == "--tray" // started with Windows
	if alreadyRunning() {
		return
	}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		panic(err)
	}
	host, token := l.Addr().String(), randomHex(24)
	address := "http://" + host + "/#" + token
	exit := func() {
		mu.Lock() // let a running change finish
		removeTray()
		os.Remove(instanceFile())
		os.Exit(0)
	}
	quit := func() { time.AfterFunc(300*time.Millisecond, exit) }
	open := func() {
		if clients.Load() > 0 && focusWindow() {
			return
		}
		openWindow(address)
	}
	if os.MkdirAll(filepath.Dir(instanceFile()), 0o700) == nil {
		os.WriteFile(instanceFile(), []byte(address), 0o600)
	}
	go func() { trayActive.Store(startTray(open, quit)) }()
	go func() { // without a tray icon, exit once the window has been closed
		last := time.Now().Add(45 * time.Second)
		for range time.Tick(time.Second) {
			if clients.Load() > 0 || trayActive.Load() {
				last = time.Now()
			} else if time.Since(last) > 15*time.Second {
				exit()
			}
		}
	}()
	if !quiet {
		go openWindow(address)
	}
	panic(http.Serve(l, handler(host, token, quit)))
}
