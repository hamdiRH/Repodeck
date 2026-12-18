package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type Profile struct {
	ID       string `json:"id"`
	Label    string `json:"label"`
	Username string `json:"username"`
	Name     string `json:"name"`
	Email    string `json:"email"`
	SSHKey   string `json:"sshKey"`
	Color    string `json:"color,omitempty"`
}

type Config struct {
	Profiles  []Profile `json:"profiles"`
	Folders   []string  `json:"folders"`
	Repos     []string  `json:"repos"`
	Theme     string    `json:"theme"`
	View      string    `json:"view"`
	Terminal  string    `json:"terminal"`
	CmderPath string    `json:"cmderPath"`
	Removed   []string  `json:"removed"`
	Rules     []Rule    `json:"rules"`
	Tab       string    `json:"tab"`
	Lang      string    `json:"lang"`
	CloneDir  string    `json:"cloneDir"`
	Favorites []string  `json:"favorites,omitempty"`
	// Opened is when each project was last opened in the workspace (seconds since 1970), for the Recent filter.
	Opened map[string]int64 `json:"opened,omitempty"`
	// Tags (by project path) and Collections are the user's own grouping of projects.
	Tags        map[string][]string `json:"tags,omitempty"`
	Collections []Collection        `json:"collections,omitempty"`
	// ScanDepth is how many folder levels below each scan folder are searched (0 means the default).
	ScanDepth int `json:"scanDepth,omitempty"`
	// Welcome is true once the first-run steps were finished or skipped.
	Welcome bool `json:"welcome,omitempty"`
	// KeepTray is nil until chosen, which means on: closing the window keeps Repodeck running in the tray.
	KeepTray *bool `json:"keepTray,omitempty"`
	// Editor is what the Open in editor button starts: "" or "code" (VS Code), "cursor" or "custom" (the program in EditorPath).
	Editor     string `json:"editor,omitempty"`
	EditorPath string `json:"editorPath,omitempty"`
	// GitExe is a git.exe the person chose when Git was not found on the PATH. Empty means: use the PATH.
	GitExe string `json:"gitExe,omitempty"`
	// UpdateAuto is nil until chosen, which means on: the window checks for updates by itself once a day.
	UpdateAuto *bool `json:"updateAuto,omitempty"`
}

const credKey = "credential.https://github.com.username"

// keys that a profile controls
var managed = []string{"user.name", "user.email", credKey, "core.sshCommand"}

// dataDirOverride is set by --data-dir (the Portable app keeps its data next to itself).
var dataDirOverride string

func configPath() string {
	if dataDirOverride != "" {
		return filepath.Join(dataDirOverride, "config.json")
	}
	d, err := os.UserConfigDir()
	if err != nil {
		d = "."
	}
	return filepath.Join(d, "GitHubAccountManager", "config.json")
}

func loadConfig() (Config, error) {
	var c Config
	b, err := os.ReadFile(configPath())
	if errors.Is(err, os.ErrNotExist) {
		if h, e := os.UserHomeDir(); e == nil {
			c.Folders = []string{h}
		}
		return c, nil
	}
	if err != nil {
		return c, err
	}
	return c, json.Unmarshal(b, &c)
}

func saveConfig(c Config) error {
	p := configPath()
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return err
	}
	b, _ := json.MarshalIndent(c, "", "  ")
	if err := os.WriteFile(p+".tmp", b, 0o600); err != nil {
		return err
	}
	return os.Rename(p+".tmp", p)
}

func run(timeout time.Duration, name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	c := exec.CommandContext(ctx, name, args...)
	c.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0")
	c.WaitDelay = 2 * time.Second
	hide(c)
	out, err := c.CombinedOutput()
	s := strings.TrimSpace(string(out))
	if err != nil {
		if s == "" {
			s = err.Error()
		}
		return s, errors.New(s)
	}
	return s, nil
}

func git(args ...string) (string, error) { return run(20*time.Second, "git", args...) }

// scope is either {"--global"} or {"-C", repo, "config", "--local"}.
func cfg(repo string, args ...string) (string, error) {
	if len(args) > 0 && !strings.HasPrefix(args[0], "--get") {
		defer forgetSettings()
	}
	if repo == "" {
		return git(append([]string{"config", "--global"}, args...)...)
	}
	return git(append([]string{"-C", repo, "config", "--local"}, args...)...)
}

func get(repo, key string) (string, bool) {
	v, err := cfg(repo, "--get", key)
	if err != nil {
		return "", false
	}
	return v, true
}

func set(repo, key, val string) error {
	if val == "" {
		if _, ok := get(repo, key); !ok {
			return nil
		}
		_, err := cfg(repo, "--unset-all", key)
		return err
	}
	_, err := cfg(repo, "--replace-all", key, val)
	return err
}

// backup copies a git config file once, before the first change.
func backup(path string) error {
	dst := path + ".ghm-backup"
	if _, err := os.Stat(dst); err == nil {
		return nil
	}
	in, err := os.Open(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer out.Close()
	_, err = io.Copy(out, in)
	return err
}

func backupFor(repo string) error {
	if repo == "" {
		h, err := os.UserHomeDir()
		if err != nil {
			return err
		}
		return backup(filepath.Join(h, ".gitconfig"))
	}
	p, err := git("-C", repo, "rev-parse", "--git-common-dir")
	if err != nil {
		return err
	}
	if !filepath.IsAbs(p) {
		p = filepath.Join(repo, p)
	}
	return backup(filepath.Join(p, "config"))
}

func shellQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'" }

func sshCommand(key string) string {
	return "ssh -i " + shellQuote(filepath.ToSlash(key)) + " -o IdentitiesOnly=yes"
}

var scpRe = regexp.MustCompile(`^(?:[^/@:]+@)?([^/:]{2,}):(.+)$`)

// parseRemote recognises GitHub remotes, including SSH host aliases such as "github-work".
func parseRemote(u string) (path string, ssh, ok bool) {
	host := ""
	if strings.Contains(u, "://") {
		p, err := url.Parse(u)
		if err != nil {
			return
		}
		host, path, ssh = p.Hostname(), p.Path, p.Scheme == "ssh"
		if p.Scheme != "ssh" && p.Scheme != "https" && p.Scheme != "http" {
			return "", false, false
		}
	} else if m := scpRe.FindStringSubmatch(u); m != nil {
		host, path, ssh = m[1], m[2], true
	}
	host = strings.ToLower(host)
	alias := ssh && !strings.Contains(host, ".") && strings.HasPrefix(host, "github")
	if host != "github.com" && host != "ssh.github.com" && !alias {
		return "", false, false
	}
	return strings.TrimSuffix(strings.Trim(path, "/"), ".git"), ssh, true
}

type remote struct {
	key, url, path string
	ssh            bool
}

func remotes(repo string) (out []remote) {
	s, err := cfg(repo, "--get-regexp", `^remote\..*\.(url|pushurl)$`)
	if err != nil {
		return
	}
	for _, line := range strings.Split(s, "\n") {
		k, v, ok := strings.Cut(strings.TrimSpace(line), " ")
		if !ok {
			continue
		}
		if p, ssh, ok := parseRemote(v); ok {
			r := remote{k, v, p, ssh}
			if strings.HasPrefix(k, "remote.origin.") {
				out = append([]remote{r}, out...)
			} else {
				out = append(out, r)
			}
		}
	}
	return
}

// cleanRemotes removes user names (or tokens) and SSH aliases that would override the chosen account.
func cleanRemotes(repo string) error {
	for _, r := range remotes(repo) {
		want := "https://github.com/" + r.path + ".git"
		if r.ssh {
			if strings.Contains(r.url, "ssh.github.com") {
				continue // port 443 setup, leave as is
			}
			want = "git@github.com:" + r.path + ".git"
		} else if p, err := url.Parse(r.url); err != nil || p.User == nil {
			continue
		}
		if want == r.url || want == r.url+".git" {
			continue
		}
		if _, err := cfg(repo, "--replace-all", r.key, want, "^"+regexp.QuoteMeta(r.url)+"$"); err != nil {
			return err
		}
	}
	return nil
}

// assign applies a profile to one repository, or to the global default when repo is "".
func assign(repo string, p Profile) error {
	if err := backupFor(repo); err != nil {
		return fmt.Errorf("could not back up git config: %w", err)
	}
	// Remember what was there before we touched it.
	if _, ok := get(repo, "ghmanager.account"); !ok {
		for i, k := range managed {
			if v, ok := get(repo, k); ok {
				if err := set(repo, fmt.Sprintf("ghmanager.prev%d", i), v); err != nil {
					return err
				}
			}
		}
	}
	ssh := ""
	if p.SSHKey != "" {
		ssh = sshCommand(p.SSHKey)
	} else if repo != "" {
		// Without this a keyless profile would inherit the default account's key.
		if g, ok := get("", "core.sshCommand"); ok && strings.Contains(g, "IdentitiesOnly") {
			ssh = "ssh"
		}
	} else if _, ok := get(repo, "ghmanager.account"); !ok {
		ssh, _ = get(repo, "core.sshCommand") // not ours: keep it
	}
	for i, v := range []string{p.Name, p.Email, p.Username, ssh} {
		if err := set(repo, managed[i], v); err != nil {
			return err
		}
	}
	if repo != "" {
		if err := cleanRemotes(repo); err != nil {
			return err
		}
	}
	return set(repo, "ghmanager.account", p.ID)
}

// unassign restores what the repository had before, so it follows the default again.
func unassign(repo string) error {
	if _, ok := get(repo, "ghmanager.account"); !ok {
		return nil
	}
	for i, k := range managed {
		prev := fmt.Sprintf("ghmanager.prev%d", i)
		v, _ := get(repo, prev)
		if err := set(repo, k, v); err != nil {
			return err
		}
		if err := set(repo, prev, ""); err != nil {
			return err
		}
	}
	return set(repo, "ghmanager.account", "")
}

var skip = map[string]bool{"node_modules": true, "appdata": true, "windows": true, "program files": true,
	"program files (x86)": true, "programdata": true, "$recycle.bin": true, "system volume information": true,
	"vendor": true, ".cache": true, ".cargo": true, ".rustup": true, ".nuget": true, ".gradle": true}

// Scan limits and progress. The walk only reads: it lists folders and looks for a .git entry.
const (
	defaultScanDepth = 5
	maxScanDepth     = 12
)

// scanDepthOr returns a usable depth: the wanted one, else the saved one, else the default, never above the maximum.
func scanDepthOr(want, saved int) int {
	for _, d := range []int{want, saved} {
		if d > 0 {
			return min(d, maxScanDepth)
		}
	}
	return defaultScanDepth
}

// progress of the scan that is running now (or the last one), read by the scan-progress action while the scan holds the lock.
var progress struct {
	running atomic.Bool
	visited atomic.Int64
	found   atomic.Int64
	fresh   atomic.Int64 // found folders that are not in the list yet (before the GitHub check, so it can be a little high)
	stop    atomic.Bool  // set by scan-stop: the walk ends at the next folder and what was found so far is kept
	folder  atomic.Value // string: the scan folder being walked
	path    atomic.Value // string: the folder being looked at now (updated every few folders)

	mu    sync.Mutex
	rows  []scanRow // one per scan folder, in order
	known []string  // the project list before this scan, to count the new ones
}

// scanStep is for tests only: called for every folder the walk looks at.
var scanStep func(p string)

// scanRow is the state of one scan folder: waiting, scanning or done, and how many Git folders it holds.
type scanRow struct {
	Folder string `json:"folder"`
	State  string `json:"state"`
	Found  int    `json:"found"`
}

func scanProgress() map[string]any {
	f, _ := progress.folder.Load().(string)
	pa, _ := progress.path.Load().(string)
	progress.mu.Lock()
	rows := slices.Clone(progress.rows)
	progress.mu.Unlock()
	if rows == nil {
		rows = []scanRow{}
	}
	return map[string]any{"running": progress.running.Load(), "visited": progress.visited.Load(), "found": progress.found.Load(), "new": progress.fresh.Load(), "folder": f, "path": pa, "rows": rows, "stopped": progress.stop.Load()}
}

// scanStop asks the running scan to end early. It is safe to call when nothing runs.
func scanStop() map[string]any {
	if progress.running.Load() {
		progress.stop.Store(true)
	}
	return map[string]any{}
}

func setRow(i int, f func(*scanRow)) {
	progress.mu.Lock()
	defer progress.mu.Unlock()
	if i < len(progress.rows) {
		f(&progress.rows[i])
	}
}

// scan finds Git projects with a GitHub remote below the folders, at most `depth` levels down. It never writes anything.
func scan(folders []string, depth int) []string {
	progress.visited.Store(0)
	progress.found.Store(0)
	progress.fresh.Store(0)
	progress.stop.Store(false)
	progress.folder.Store("")
	progress.path.Store("")
	progress.mu.Lock()
	progress.rows = make([]scanRow, len(folders))
	for i, f := range folders {
		progress.rows[i] = scanRow{Folder: filepath.Clean(f), State: "waiting"}
	}
	known := slices.Clone(progress.known)
	progress.mu.Unlock()
	progress.running.Store(true)
	defer progress.running.Store(false)
	depth = scanDepthOr(depth, 0)
	found := []string{}
	for i, root := range folders {
		root = filepath.Clean(root)
		progress.folder.Store(root)
		setRow(i, func(r *scanRow) { r.State = "scanning" })
		filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
			if progress.stop.Load() {
				return fs.SkipAll
			}
			if err != nil || !d.IsDir() {
				return nil // unreadable folders are skipped
			}
			if p != root && (skip[strings.ToLower(d.Name())] || d.Name() == ".git") {
				return filepath.SkipDir
			}
			if progress.visited.Add(1)%20 == 1 {
				progress.path.Store(p)
			}
			if scanStep != nil {
				scanStep(p)
			}
			if _, e := os.Stat(filepath.Join(p, ".git")); e == nil {
				found = append(found, p)
				progress.found.Add(1)
				setRow(i, func(r *scanRow) { r.Found++ })
				if !hasPath(known, p) {
					progress.fresh.Add(1)
				}
				return filepath.SkipDir
			}
			if rel, e := filepath.Rel(root, p); e == nil && rel != "." && strings.Count(rel, string(filepath.Separator))+1 >= depth {
				return filepath.SkipDir // deep enough: look at this folder, not below it
			}
			return nil
		})
		setRow(i, func(r *scanRow) { r.State = "done" })
		if progress.stop.Load() {
			break
		}
	}
	slices.Sort(found)
	found = slices.Compact(found)
	onGitHub := make([]bool, len(found))
	each(len(found), func(i int) { onGitHub[i] = len(remotesOf(repoSettings(found[i]))) > 0 })
	out := []string{}
	for i, p := range found {
		if onGitHub[i] {
			out = append(out, p)
		}
	}
	return out
}

func samePath(a, b string) bool {
	a, b = filepath.Clean(a), filepath.Clean(b)
	if runtime.GOOS == "windows" {
		return strings.EqualFold(a, b)
	}
	return a == b
}

func hasPath(list []string, p string) bool {
	return slices.ContainsFunc(list, func(x string) bool { return samePath(x, p) })
}

// merge keeps every known project and adds new ones, except those the user removed.
func merge(known, found, removed []string) []string {
	out := slices.Clone(known)
	for _, p := range found {
		if !hasPath(out, p) && !hasPath(removed, p) {
			out = append(out, p)
		}
	}
	sort.Strings(out)
	return out
}

type Repo struct {
	Path     string   `json:"path"`
	Name     string   `json:"name"`
	GitHub   string   `json:"github"`
	SSH      bool     `json:"ssh"`
	Account  string   `json:"account"`
	Warnings []string `json:"warnings"`
	Missing  bool     `json:"missing"`
}

func remotesOf(s settings) (out []remote) {
	for _, k := range s.order {
		if !strings.HasPrefix(k, "remote.") || !(strings.HasSuffix(k, ".url") || strings.HasSuffix(k, ".pushurl")) {
			continue
		}
		for _, v := range s.local[k] {
			if p, ssh, ok := parseRemote(v); ok {
				r := remote{k, v, p, ssh}
				if strings.HasPrefix(k, "remote.origin.") {
					out = append([]remote{r}, out...)
				} else {
					out = append(out, r)
				}
			}
		}
	}
	return
}

func describe(path string) (Repo, bool) {
	// Without its own .git, git would answer for a parent repository.
	if _, err := os.Stat(filepath.Join(path, ".git")); err != nil {
		return Repo{}, false
	}
	s := repoSettings(path)
	r := remotesOf(s)
	if len(r) == 0 {
		return Repo{}, false
	}
	id := s.get("ghmanager.account")
	return Repo{Path: path, Name: filepath.Base(path), GitHub: r[0].path, SSH: r[0].ssh, Account: id}, true
}

var userRe = regexp.MustCompile(`^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,38})$`)

func validate(p *Profile) error {
	for _, f := range []*string{&p.Label, &p.Username, &p.Name, &p.Email, &p.SSHKey} {
		*f = strings.TrimSpace(*f)
		if strings.ContainsAny(*f, "\r\n\x00") {
			return errors.New("fields cannot contain line breaks")
		}
	}
	p.SSHKey = strings.Trim(p.SSHKey, `"`)
	if !userRe.MatchString(p.Username) {
		return errors.New("enter the GitHub username (not the email)")
	}
	if p.Name == "" || !strings.Contains(p.Email, "@") {
		return errors.New("commit name and a valid email are required")
	}
	if p.SSHKey != "" {
		if s, err := os.Stat(p.SSHKey); err != nil || s.IsDir() {
			return errors.New("SSH key file not found: " + p.SSHKey)
		}
		if strings.HasSuffix(p.SSHKey, ".pub") {
			return errors.New("choose the private key, not the .pub file")
		}
	}
	if !slices.Contains(accountColors, p.Color) {
		return errors.New("unknown colour")
	}
	if p.Label == "" {
		p.Label = p.Username
	}
	return nil
}
