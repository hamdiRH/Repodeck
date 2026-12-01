package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var web = &http.Client{Timeout: 8 * time.Second}

var ghRe = regexp.MustCompile(`(Logged in to|Failed to log in to) github\.com (?:account|as) ([A-Za-z0-9_-]+)`)

// parseGhStatus returns lower-case user name -> whether gh's saved login works.
func parseGhStatus(out string) (users map[string]bool, active string) {
	users = map[string]bool{}
	last := ""
	for _, line := range strings.Split(out, "\n") {
		if m := ghRe.FindStringSubmatch(line); m != nil {
			last = strings.ToLower(m[2])
			users[last] = m[1] == "Logged in to"
		} else if strings.Contains(line, "Active account: true") {
			active = last
		}
	}
	return
}

// connections reports which accounts have a saved login. It never returns tokens.
func connections() map[string]any {
	gcm := []string{}
	out, err := run(30*time.Second, "git", "credential-manager", "github", "list")
	gcmOK := err == nil
	if gcmOK {
		for _, l := range strings.Split(out, "\n") {
			if u := strings.TrimSpace(l); userRe.MatchString(u) {
				gcm = append(gcm, strings.ToLower(u))
			}
		}
	}
	_, e := exec.LookPath("gh")
	users, active := map[string]bool{}, ""
	if e == nil {
		s, _ := run(30*time.Second, "gh", "auth", "status", "--hostname", "github.com")
		users, active = parseGhStatus(s)
	}
	h, _ := git("config", "--get-all", "credential.https://github.com.helper")
	return map[string]any{"gcmAvailable": gcmOK, "gcm": gcm, "ghInstalled": e == nil, "gh": users,
		"ghActive": active, "ghHelper": strings.Contains(h, "auth git-credential")}
}

// storedToken reads the saved HTTPS login without ever showing a prompt.
func storedToken(user string) (string, error) {
	c := exec.Command("git", "-c", "credential.interactive=false", "credential", "fill")
	c.Stdin = strings.NewReader("protocol=https\nhost=github.com\nusername=" + user + "\n\n")
	c.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "GCM_INTERACTIVE=never", "GIT_ASKPASS=", "SSH_ASKPASS=")
	c.Dir = os.TempDir()
	hide(c)
	out, err := c.Output()
	if err == nil {
		for _, l := range strings.Split(string(out), "\n") {
			if v, ok := strings.CutPrefix(strings.TrimRight(l, "\r"), "password="); ok && v != "" {
				return v, nil
			}
		}
	}
	return "", errors.New("no saved login for " + user + ", click Sign in")
}

var apiURL = "https://api.github.com/user"

// verify asks GitHub who the saved login belongs to.
func verify(user string) error {
	token, err := storedToken(user)
	if err != nil {
		return err
	}
	req, _ := http.NewRequest(http.MethodGet, apiURL, nil)
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := web.Do(req)
	if err != nil {
		return errors.New("could not reach GitHub: " + err.Error())
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusUnauthorized {
		return errors.New("the saved login has expired, sign out and sign in again")
	}
	var who struct{ Login string }
	if res.StatusCode != http.StatusOK || json.NewDecoder(res.Body).Decode(&who) != nil {
		return errors.New("GitHub answered " + res.Status)
	}
	if !strings.EqualFold(who.Login, user) {
		return errors.New("the saved login belongs to " + who.Login + ", not " + user + ". Sign out and sign in again")
	}
	return nil
}

var avatarURL = "https://github.com/"

// avatar returns the account picture, cached on disk for a week.
func avatar(user string) ([]byte, error) {
	p := filepath.Join(filepath.Dir(configPath()), "avatars", strings.ToLower(user))
	old, oldErr := os.ReadFile(p)
	if s, err := os.Stat(p); oldErr == nil && err == nil && time.Since(s.ModTime()) < 7*24*time.Hour {
		return old, nil
	}
	res, err := web.Get(avatarURL + user + ".png?size=96")
	if err != nil {
		return old, oldErr // offline: use the old copy if there is one
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, 2<<20))
	if err != nil || res.StatusCode != http.StatusOK || !strings.HasPrefix(http.DetectContentType(b), "image/") {
		return old, oldErr
	}
	if os.MkdirAll(filepath.Dir(p), 0o700) == nil {
		os.WriteFile(p, b, 0o600)
	}
	return b, nil
}

// warnings flags projects that look set up for the wrong account.
func warnings(c Config, r Repo, def string) []string {
	out := []string{}
	id := r.Account
	if id == "" {
		id = def
	}
	used, err := find(c, id)
	if err != nil {
		return out
	}
	owner, _, _ := strings.Cut(r.GitHub, "/")
	for _, p := range c.Profiles {
		if p.ID != used.ID && strings.EqualFold(p.Username, owner) && !strings.EqualFold(p.Username, used.Username) {
			out = append(out, "Repository belongs to your account "+p.Username+" but uses "+used.Username)
		}
	}
	if email, ok := repoSettings(r.Path).all["user.email"]; ok && !strings.EqualFold(email, used.Email) {
		out = append(out, "Commits here use "+email+", not "+used.Email)
	}
	return out
}

// terminalEnv gives one terminal window its own gh account.
func terminalEnv(env []string, token string) []string {
	out := []string{}
	for _, e := range env {
		k, _, _ := strings.Cut(e, "=")
		if !strings.EqualFold(k, "GH_TOKEN") && !strings.EqualFold(k, "GITHUB_TOKEN") {
			out = append(out, e)
		}
	}
	return append(out, "GH_TOKEN="+token)
}
