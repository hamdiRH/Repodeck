package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
)

// ghScript loads one account's gh login inside the new window. Windows Terminal does not
// reliably pass our environment on, and the token itself is never written to disk.
func ghScript(user string) string {
	return strings.ReplaceAll(`@echo off
set "GITHUB_TOKEN="
set "GH_TOKEN="
for /f "delims=" %%t in ('gh auth token --hostname github.com --user USER') do set "GH_TOKEN=%%t"
if defined GH_TOKEN (echo In this window, gh uses USER) else (echo Could not load the gh login for USER)
`, "USER", user)
}

func writeScript(user string) (string, error) {
	if !userRe.MatchString(user) {
		return "", errors.New("invalid user name")
	}
	p := filepath.Join(filepath.Dir(configPath()), "terminal-"+user+".cmd")
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return "", err
	}
	return p, os.WriteFile(p, []byte(strings.ReplaceAll(ghScript(user), "\n", "\r\n")), 0o600)
}

// wtArgs builds the Windows Terminal command line. wt treats ";" as a separator.
func wtArgs(dir, script string) []string {
	esc := func(s string) string { return strings.ReplaceAll(s, ";", `\;`) }
	return []string{"-w", "new", "-d", esc(dir), "cmd.exe", "/k", "call", esc(script)}
}

func isFile(p string) bool {
	s, err := os.Stat(p)
	return err == nil && !s.IsDir()
}

// findCmder accepts the Cmder folder or Cmder.exe, otherwise looks in the usual places.
func findCmder(chosen string) string {
	home, _ := os.UserHomeDir()
	tries := []string{chosen}
	if chosen == "" {
		tries = []string{os.Getenv("CMDER_ROOT"), `C:\cmder`, `C:\tools\cmder`,
			filepath.Join(os.Getenv("ProgramFiles"), "cmder"), filepath.Join(home, "cmder"),
			filepath.Join(home, "scoop", "apps", "cmder", "current")}
	}
	for _, t := range tries {
		if t == "" {
			continue
		}
		if !strings.EqualFold(filepath.Base(t), "Cmder.exe") {
			t = filepath.Join(t, "Cmder.exe")
		}
		if filepath.IsAbs(t) && isFile(t) {
			return t
		}
	}
	return ""
}
