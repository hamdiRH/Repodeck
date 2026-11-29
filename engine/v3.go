package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"time"
)

type Rule struct {
	ID      string `json:"id"`
	Type    string `json:"type"` // "folder" or "owner"
	Value   string `json:"value"`
	Account string `json:"account"`
}

type Match struct {
	Path    string `json:"path"`
	Account string `json:"account"`
}

func inFolder(path, folder string) bool {
	path, folder = filepath.Clean(path), filepath.Clean(folder)
	if runtime.GOOS == "windows" {
		path, folder = strings.ToLower(path), strings.ToLower(folder)
	}
	sep := string(filepath.Separator)
	return path == folder || strings.HasPrefix(path, strings.TrimSuffix(folder, sep)+sep)
}

// matchRule picks the account for a project: the deepest folder rule wins, then an owner rule.
func matchRule(rules []Rule, path, github string) string {
	best, depth := "", -1
	for _, r := range rules {
		if r.Type == "folder" && inFolder(path, r.Value) && len(filepath.Clean(r.Value)) > depth {
			best, depth = r.Account, len(filepath.Clean(r.Value))
		}
	}
	if best != "" {
		return best
	}
	owner, _, _ := strings.Cut(github, "/")
	for _, r := range rules {
		if r.Type == "owner" && strings.EqualFold(r.Value, owner) {
			return r.Account
		}
	}
	return ""
}

// matches lists projects a rule would change. Projects that already have an account are never touched.
func matches(c Config, paths []string) []Match {
	out := []Match{}
	for _, p := range paths {
		r, ok := describe(p)
		if !ok || r.Account != "" {
			continue
		}
		if id := matchRule(c.Rules, p, r.GitHub); id != "" {
			out = append(out, Match{p, id})
		}
	}
	return out
}

// assignMany keeps going when one project fails and reports the failures.
func assignMany(c Config, list []Match) (done int, failed []string) {
	for _, m := range list {
		var err error
		if m.Account == "" {
			err = unassign(m.Path)
		} else {
			var p Profile
			if p, err = find(c, m.Account); err == nil {
				err = assign(m.Path, p)
			}
		}
		if err != nil {
			failed = append(failed, filepath.Base(m.Path)+": "+err.Error())
		} else {
			done++
		}
	}
	return
}

func addRule(c *Config, r Rule) error {
	r.Value = strings.Trim(strings.TrimSpace(r.Value), `"`)
	if _, err := find(*c, r.Account); err != nil {
		return errors.New("choose an account for the rule")
	}
	switch r.Type {
	case "folder":
		if s, err := os.Stat(r.Value); !filepath.IsAbs(r.Value) || err != nil || !s.IsDir() {
			return errors.New("folder not found: " + r.Value)
		}
		r.Value = filepath.Clean(r.Value)
	case "owner":
		if !userRe.MatchString(r.Value) {
			return errors.New("enter a GitHub user or organisation name")
		}
	default:
		return errors.New("unknown rule type")
	}
	c.Rules = slices.DeleteFunc(c.Rules, func(x Rule) bool { return x.Type == r.Type && strings.EqualFold(x.Value, r.Value) })
	r.ID = randomHex(6)
	c.Rules = append(c.Rules, r)
	return nil
}

var segmentRe = regexp.MustCompile(`^[A-Za-z0-9_.-]+$`)

// repoPath accepts a GitHub address or "owner/repo" and returns a safe "owner/repo".
func repoPath(input string) (path string, ssh bool, err error) {
	input = strings.TrimSuffix(strings.TrimSpace(input), "/")
	path, ssh, ok := parseRemote(input)
	if !ok {
		path, ssh = strings.TrimSuffix(input, ".git"), false
	}
	parts := strings.Split(path, "/")
	if len(parts) != 2 || !userRe.MatchString(parts[0]) || !segmentRe.MatchString(parts[1]) || strings.Trim(parts[1], ".") == "" {
		return "", false, errors.New("enter a GitHub repository address, or owner/repo")
	}
	return path, ssh, nil
}

var cloneURL = func(path string, ssh bool) string {
	if ssh {
		return "git@github.com:" + path + ".git"
	}
	return "https://github.com/" + path + ".git"
}

// clone downloads a repository with the chosen account and sets it up.
func clone(p Profile, input, parent, protocol string) (string, error) {
	path, ssh, err := repoPath(input)
	if err != nil {
		return "", err
	}
	switch protocol {
	case "ssh":
		ssh = true
	case "https":
		ssh = false
	}
	parent = strings.Trim(strings.TrimSpace(parent), `"`)
	if s, err := os.Stat(parent); !filepath.IsAbs(parent) || err != nil || !s.IsDir() {
		return "", errors.New("destination folder not found: " + parent)
	}
	_, name, _ := strings.Cut(path, "/")
	dest := filepath.Join(parent, name)
	if _, err := os.Lstat(dest); err == nil {
		return "", errors.New("this folder already exists: " + dest)
	}
	command := "ssh"
	if p.SSHKey != "" {
		command = sshCommand(p.SSHKey)
	}
	if _, err := run(15*time.Minute, "git",
		"-c", credKey+"="+p.Username,
		"-c", "core.sshCommand="+command+" -o BatchMode=yes -o StrictHostKeyChecking=accept-new",
		"clone", "--", cloneURL(path, ssh), dest); err != nil {
		return "", fmt.Errorf("clone failed:\n%w", err)
	}
	if err := assign(dest, p); err != nil {
		return dest, fmt.Errorf("cloned to %s, but setting the account failed: %w", dest, err)
	}
	return dest, nil
}
