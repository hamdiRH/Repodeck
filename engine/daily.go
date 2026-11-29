package main

// Things used every day from the main window.

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

type SyncRow struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Text string `json:"text"`
	Bad  bool   `json:"bad"`
}

// syncOne fetches one project and, when asked, moves it forward only if that is
// completely safe: no local changes, no local commits and no operation in progress.
func syncOne(repo string, pull bool) (text string, bad bool) {
	if !isRepoRoot(repo) {
		return "folder not found", true
	}
	defer lockRepo(repo)()
	if _, err := gitIn(repo, 3*time.Minute, "", "fetch", "--all", "--prune"); err != nil {
		return explain(err).Title, true
	}
	ahead, behind := aheadBehind(repo)
	if behind == 0 {
		return "up to date", false
	}
	if !pull {
		return fmt.Sprintf("%d to pull", behind), false
	}
	if ahead > 0 {
		return "skipped: you have commits to push", true
	}
	list, err := changes(repo)
	if err != nil || len(list) > 0 {
		return "skipped: uncommitted changes", true
	}
	if operation(repo) != "" || currentBranch(repo) == "" {
		return "skipped: not on a branch", true
	}
	if err := keepsUntracked(repo, "HEAD", "@{upstream}"); err != nil {
		return "skipped: a file of yours would be overwritten", true
	}
	before := headOf(repo)
	if _, err := gitIn(repo, time.Minute, "", "merge", "--ff-only", "--no-autostash", "@{upstream}"); err != nil {
		return explain(err).Title, true
	}
	remember(repo, undoRecord{Kind: "pull", Detail: currentBranch(repo), Branch: currentBranch(repo), Before: before, After: headOf(repo)})
	return fmt.Sprintf("pulled %d commits", behind), false
}

func syncAll(paths []string, pull bool) []SyncRow {
	rows := make([]SyncRow, len(paths))
	each(len(paths), func(i int) {
		text, bad := syncOne(paths[i], pull)
		rows[i] = SyncRow{filepath.Base(paths[i]), paths[i], text, bad}
	})
	// problems first
	slices.SortStableFunc(rows, func(a, b SyncRow) int {
		switch {
		case a.Bad == b.Bad:
			return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
		case a.Bad:
			return -1
		}
		return 1
	})
	return rows
}

// pullRequestURL opens GitHub's "new pull request" page for the current branch.
func pullRequestURL(repo string) (string, error) {
	r, ok := describe(repo)
	if !ok {
		return "", errors.New("no GitHub remote")
	}
	path, _, err := repoPath(r.GitHub)
	if err != nil {
		return "", err
	}
	branch := currentBranch(repo)
	if branch == "" {
		return "", errors.New("switch to a branch first")
	}
	if _, err := read(repo, "rev-parse", "--verify", "-q", "@{upstream}"); err != nil {
		return "", errors.New("publish this branch first")
	}
	parts := strings.Split(branch, "/")
	for i, p := range parts {
		parts[i] = url.PathEscape(p)
	}
	return "https://github.com/" + path + "/compare/" + strings.Join(parts, "/") + "?expand=1", nil
}

var githubAPI = "https://api.github.com"

// noReplyEmail asks GitHub for the public id that forms the private commit address.
func noReplyEmail(username string) (string, error) {
	if !userRe.MatchString(username) {
		return "", errors.New("enter the GitHub username (not the email)")
	}
	client := &http.Client{Timeout: 10 * time.Second}
	res, err := client.Get(githubAPI + "/users/" + username)
	if err != nil {
		return "", errors.New("could not reach GitHub")
	}
	defer res.Body.Close()
	var user struct {
		ID    int64  `json:"id"`
		Login string `json:"login"`
	}
	if res.StatusCode != http.StatusOK || json.NewDecoder(res.Body).Decode(&user) != nil || user.ID <= 0 || !userRe.MatchString(user.Login) {
		return "", errors.New("GitHub did not find that user, or is limiting requests. Try again later")
	}
	return fmt.Sprintf("%d+%s@users.noreply.github.com", user.ID, user.Login), nil
}

var accountColors = []string{"", "#8b5cf6", "#22d3ee", "#f472b6", "#4ade80", "#fbbf24", "#60a5fa", "#fb7185"}
