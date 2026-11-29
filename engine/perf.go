package main

// Starting git is slow on Windows, so what can be read from disk is read from disk,
// project settings are cached, and independent questions are asked in parallel.

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// gitDir finds a project's own Git folder without running git.
func gitDir(repo string) string {
	dot := filepath.Join(repo, ".git")
	info, err := os.Stat(dot)
	if err != nil {
		return ""
	}
	if info.IsDir() {
		return dot
	}
	b, err := os.ReadFile(dot) // worktrees and submodules: "gitdir: <path>"
	target, ok := strings.CutPrefix(strings.TrimSpace(string(b)), "gitdir: ")
	if err != nil || !ok {
		return ""
	}
	if !filepath.IsAbs(target) {
		target = filepath.Join(repo, target)
	}
	return target
}

// commonDir is where config and refs live; it differs from gitDir only in worktrees.
func commonDir(dir string) string {
	b, err := os.ReadFile(filepath.Join(dir, "commondir"))
	if err != nil {
		return dir
	}
	p := strings.TrimSpace(string(b))
	if !filepath.IsAbs(p) {
		p = filepath.Join(dir, p)
	}
	return p
}

// settings is one project's configuration, read with a single git call.
type settings struct {
	local map[string][]string // the project's own file
	all   map[string]string   // effective values
	order []string            // local keys, in file order
}

func (s settings) get(key string) string {
	if v := s.local[key]; len(v) > 0 {
		return v[len(v)-1]
	}
	return ""
}

func parseSettings(out string) settings {
	s := settings{local: map[string][]string{}, all: map[string]string{}}
	items := strings.Split(out, "\x00")
	for i := 0; i+1 < len(items); i += 2 {
		scope := items[i]
		key, value, _ := strings.Cut(items[i+1], "\n")
		s.all[key] = value
		if scope == "local" || scope == "worktree" {
			if _, seen := s.local[key]; !seen {
				s.order = append(s.order, key)
			}
			s.local[key] = append(s.local[key], value)
		}
	}
	return s
}

func stamp(paths ...string) string {
	var b strings.Builder
	for _, p := range paths {
		if info, err := os.Stat(p); err == nil {
			fmt.Fprintf(&b, "%d:%d;", info.ModTime().UnixNano(), info.Size())
		} else {
			b.WriteString("-;")
		}
	}
	return b.String()
}

func globalFiles() []string {
	home, _ := os.UserHomeDir()
	xdg := os.Getenv("XDG_CONFIG_HOME")
	if xdg == "" {
		xdg = filepath.Join(home, ".config")
	}
	files := []string{filepath.Join(home, ".gitconfig"), filepath.Join(xdg, "git", "config")}
	if v := os.Getenv("HOME"); v != "" && v != home {
		files = append(files, filepath.Join(v, ".gitconfig"))
	}
	if v := os.Getenv("GIT_CONFIG_GLOBAL"); v != "" {
		files = append(files, v)
	}
	return files
}

type cached struct {
	stamp string
	at    time.Time
	value settings
}

var configCache sync.Map

// configLife bounds how long a change in an included file can go unnoticed.
const configLife = 2 * time.Minute

// repoSettings returns the project's configuration, from the cache while no file changed.
func repoSettings(repo string) settings {
	dir := gitDir(repo)
	if dir == "" {
		return parseSettings("")
	}
	key := stamp(append(globalFiles(), filepath.Join(commonDir(dir), "config"), filepath.Join(dir, "config.worktree"))...)
	if x, ok := configCache.Load(repo); ok {
		if c := x.(cached); c.stamp == key && time.Since(c.at) < configLife {
			return c.value
		}
	}
	out, err := run(20*time.Second, "git", "-C", repo, "config", "--list", "--show-scope", "--includes", "-z")
	if err != nil {
		return parseSettings("")
	}
	s := parseSettings(out)
	configCache.Store(repo, cached{key, time.Now(), s})
	return s
}

func forgetSettings() {
	configCache.Clear()
	for _, m := range []*memo{&defaultMemo, &warningMemo} {
		m.mu.Lock()
		m.at = time.Time{}
		m.mu.Unlock()
	}
}

// remember a global answer while the global config files stay the same.
type memo struct {
	mu    sync.Mutex
	stamp string
	at    time.Time
	value string
}

func (m *memo) get(read func() string) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	key := stamp(globalFiles()...) + os.Getenv("HOME") + os.Getenv("PATH")
	if m.stamp != key || time.Since(m.at) > configLife {
		m.value, m.stamp, m.at = read(), key, time.Now()
	}
	return m.value
}

var defaultMemo, warningMemo memo

func defaultAccount() string {
	return defaultMemo.get(func() string { v, _ := get("", "ghmanager.account"); return v })
}

func setupWarning() string {
	return warningMemo.get(func() string {
		if _, err := git("--version"); err != nil {
			return "Git was not found. Install Git for Windows from git-scm.com, then reopen this app."
		}
		if h, _ := git("config", "--get-all", "credential.helper"); !strings.Contains(h, "manager") {
			return "Git Credential Manager is not active, so HTTPS projects may not switch accounts. Reinstall Git for Windows with it enabled, or use SSH keys."
		}
		return ""
	})
}

var startMu sync.Mutex
var startState struct {
	known, on bool
}

func autostartOn() bool {
	startMu.Lock()
	defer startMu.Unlock()
	if !startState.known {
		startState.on, startState.known = autostart(), true
	}
	return startState.on
}

// each runs work for 0..n-1, a few at a time.
func each(n int, work func(i int)) {
	var wg sync.WaitGroup
	slots := make(chan struct{}, 8)
	for i := range n {
		wg.Add(1)
		slots <- struct{}{}
		go func() {
			defer func() { <-slots; wg.Done() }()
			work(i)
		}()
	}
	wg.Wait()
}

func together(tasks ...func()) { each(len(tasks), func(i int) { tasks[i]() }) }
