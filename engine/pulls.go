package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"os/exec"
	"regexp"
	"strings"
	"time"
)

// Pull is one open pull request, as the left column of the workspace shows it.
type Pull struct {
	Number int    `json:"number"`
	Title  string `json:"title"`
	Branch string `json:"branch"`
	Author string `json:"author"`
	Draft  bool   `json:"draft"`
	URL    string `json:"url"`
}

// parsePulls reads the answer of `gh pr list --json ...`. Bad rows are skipped; the list is capped.
func parsePulls(raw []byte) []Pull {
	var rows []struct {
		Number      int    `json:"number"`
		Title       string `json:"title"`
		HeadRefName string `json:"headRefName"`
		IsDraft     bool   `json:"isDraft"`
		URL         string `json:"url"`
		Author      struct {
			Login string `json:"login"`
		} `json:"author"`
	}
	out := []Pull{}
	if json.Unmarshal(raw, &rows) != nil {
		return out
	}
	for _, r := range rows {
		if r.Number <= 0 || !strings.HasPrefix(r.URL, "https://github.com/") {
			continue
		}
		out = append(out, Pull{Number: r.Number, Title: clip(r.Title), Branch: r.HeadRefName, Author: r.Author.Login, Draft: r.IsDraft, URL: r.URL})
		if len(out) == 50 {
			break
		}
	}
	return out
}

// ghPulls runs the GitHub CLI with the project's account. It is a variable so tests can answer without a network.
var ghPulls = func(repo, slug string) ([]byte, error) {
	if _, err := exec.LookPath("gh"); err != nil {
		return nil, errNoGh
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	c := exec.CommandContext(ctx, "gh", "pr", "list", "-R", slug, "--state", "open", "--limit", "50", "--json", "number,title,headRefName,isDraft,url,author")
	c.Env = consoleEnv(repo)
	c.WaitDelay = 2 * time.Second
	hide(c)
	out, err := c.Output()
	return out, err
}

var errNoGh = &noGh{}

type noGh struct{}

func (*noGh) Error() string { return "GitHub CLI is not installed" }

// pullList answers the Pull requests section. It never fails the screen: the reason travels as a short code.
func pullList(repo string) map[string]any {
	r, ok := describe(repo)
	if !ok {
		return map[string]any{"pulls": []Pull{}, "note": "no-remote"}
	}
	slug, _, err := repoPath(r.GitHub)
	if err != nil {
		return map[string]any{"pulls": []Pull{}, "note": "no-remote"}
	}
	raw, err := ghPulls(repo, slug)
	if err == errNoGh {
		return map[string]any{"pulls": []Pull{}, "note": "no-gh"}
	}
	if err != nil {
		return map[string]any{"pulls": []Pull{}, "note": "failed"}
	}
	return map[string]any{"pulls": parsePulls(raw), "note": ""}
}

var pullURLRe = regexp.MustCompile(`^https://github\.com/([A-Za-z0-9._-]+/[A-Za-z0-9._-]+)/pull/[0-9]{1,9}$`)

// ownPullURL lets the screen open a pull request page, but only one of this project's own repository.
func ownPullURL(repo, link string) (string, error) {
	m := pullURLRe.FindStringSubmatch(link)
	r, ok := describe(repo)
	if m == nil || !ok {
		return "", errors.New("not a pull request of this project")
	}
	slug, _, err := repoPath(r.GitHub)
	if err != nil || !strings.EqualFold(slug, m[1]) {
		return "", errors.New("not a pull request of this project")
	}
	return link, nil
}

// commitURL is the page of one commit of this project's own GitHub repository.
func commitURL(repo, hash string) (string, error) {
	r, ok := describe(repo)
	if !ok || !hashRe.MatchString(hash) {
		return "", errors.New("not a commit of this project")
	}
	slug, _, err := repoPath(r.GitHub)
	if err != nil {
		return "", errors.New("this project has no GitHub remote")
	}
	return "https://github.com/" + slug + "/commit/" + hash, nil
}

// helpLink accepts only the few GitHub pages that Git's own messages point to, so that "Open link" cannot be used to open anything else.
func helpLink(raw string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" {
		return "", errors.New("this link cannot be opened from here")
	}
	if h := strings.ToLower(u.Hostname()); h != "github.com" && h != "docs.github.com" {
		return "", errors.New("only github.com links can be opened from here")
	}
	return u.String(), nil
}
