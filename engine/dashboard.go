package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// What the Dashboard needs that no other answer has: the tools Repodeck relies on, and the newest commits across the projects.
// Everything here only reads. Nothing changes a project, and no token is read or sent.

type Tool struct {
	ID      string `json:"id"`      // git, gh, ssh-agent, credential-helper
	Version string `json:"version"` // x.y.z when the tool says one
	OK      bool   `json:"ok"`
	Note    string `json:"note"`           // a short fact: "not installed", "2 keys", "no keys", "not running", the helper name
	Path    string `json:"path,omitempty"` // where the program was found (git and gh)
}

type Recent struct {
	Path    string `json:"path"`
	Name    string `json:"name"`
	Hash    string `json:"hash"`
	Author  string `json:"author"`
	Email   string `json:"email"`
	Subject string `json:"subject"`
	At      int64  `json:"at"` // seconds since 1970
}

var versionRe = regexp.MustCompile(`\d+\.\d+(?:\.\d+)?`)

// parseToolVersion takes the first number like 2.47.0 from "git version 2.47.0.windows.1" or "gh version 2.76.0 (2025-...)".
func parseToolVersion(out string) string {
	line := strings.TrimSpace(strings.SplitN(out, "\n", 2)[0])
	m := versionRe.FindString(line)
	return m
}

// agentState turns what `ssh-add -l` did into a note. Exit 0 lists keys, exit 1 means an agent with no keys, anything else means no agent.
func agentState(out string, err error) (ok bool, note string) {
	if err == nil {
		n := 0
		for _, l := range strings.Split(strings.TrimSpace(out), "\n") {
			if strings.TrimSpace(l) != "" {
				n++
			}
		}
		if n == 1 {
			return true, "1 key"
		}
		return true, strconv.Itoa(n) + " keys"
	}
	var ee *exec.ExitError
	if errors.As(err, &ee) && ee.ExitCode() == 1 {
		return true, "no keys"
	}
	return false, "not running"
}

func toolInfo() []Tool {
	tools := []Tool{}
	if out, err := run(10*time.Second, "git", "--version"); err == nil {
		p, _ := exec.LookPath("git")
		tools = append(tools, Tool{ID: "git", Version: parseToolVersion(out), OK: true, Path: p})
	} else {
		tools = append(tools, Tool{ID: "git", Note: "not installed"})
	}
	if ghPath, err := exec.LookPath("gh"); err != nil {
		tools = append(tools, Tool{ID: "gh", Note: "not installed"})
	} else if out, err := run(10*time.Second, "gh", "--version"); err == nil {
		tools = append(tools, Tool{ID: "gh", Version: parseToolVersion(out), OK: true, Path: ghPath})
	} else {
		tools = append(tools, Tool{ID: "gh", Note: "not working"})
	}
	if _, err := exec.LookPath("ssh-add"); err != nil {
		tools = append(tools, Tool{ID: "ssh-agent", Note: "not installed"})
	} else {
		out, err := run(10*time.Second, "ssh-add", "-l")
		ok, note := agentState(out, err)
		tools = append(tools, Tool{ID: "ssh-agent", OK: ok, Note: note})
	}
	helper, _ := git("config", "--get", "credential.helper")
	helper = strings.TrimSpace(strings.SplitN(helper, "\n", 2)[0])
	tools = append(tools, Tool{ID: "credential-helper", OK: helper != "", Note: helper})
	return tools
}

// recentCommits reads the newest `per` commits of the checked-out branch of each project and returns the newest `max` of all of them.
func recentCommits(paths []string, per, max int) []Recent {
	var lock sync.Mutex
	var wg sync.WaitGroup
	slots := make(chan struct{}, 8)
	all := []Recent{}
	for _, p := range paths {
		if _, err := os.Stat(filepath.Join(p, ".git")); err != nil {
			continue
		}
		wg.Add(1)
		slots <- struct{}{}
		go func(p string) {
			defer func() { <-slots; wg.Done() }()
			out, err := run(15*time.Second, "git", "--no-optional-locks", "-c", "core.fsmonitor=false", "-C", p,
				"log", "-n", strconv.Itoa(per), "--format=%H%x1f%an%x1f%ae%x1f%at%x1f%s")
			if err != nil { // an empty repository has no commits yet
				return
			}
			var mine []Recent
			for _, l := range strings.Split(out, "\n") {
				f := strings.Split(l, "\x1f")
				if len(f) != 5 {
					continue
				}
				at, _ := strconv.ParseInt(f[3], 10, 64)
				mine = append(mine, Recent{Path: p, Name: filepath.Base(p), Hash: f[0], Author: f[1], Email: f[2], At: at, Subject: f[4]})
			}
			lock.Lock()
			all = append(all, mine...)
			lock.Unlock()
		}(p)
	}
	wg.Wait()
	sort.SliceStable(all, func(i, j int) bool {
		if all[i].At != all[j].At {
			return all[i].At > all[j].At
		}
		return all[i].Path+all[i].Hash < all[j].Path+all[j].Hash
	})
	if len(all) > max {
		all = all[:max]
	}
	return all
}

func dashboardInfo(paths []string) map[string]any {
	return map[string]any{"tools": toolInfo(), "recent": recentCommits(paths, 3, 8)}
}
