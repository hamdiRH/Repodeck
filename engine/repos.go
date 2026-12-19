package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"unicode"
)

// RemoteRepo is one repository an account can see on GitHub. It is only a name to pick from: nothing is downloaded.
type RemoteRepo struct {
	Name        string `json:"name"` // owner/repo
	Private     bool   `json:"private"`
	Description string `json:"description"`
	Updated     string `json:"updated"` // when GitHub last saw a push or change (RFC 3339), empty if unknown
}

const (
	repoPages    = 3 // up to 300 repositories
	repoPageSize = 100
)

// plain keeps readable text only, so a repository description cannot carry control characters into the screen.
func plain(s string, limit int) string {
	var b strings.Builder
	n := 0
	for _, r := range s {
		if unicode.IsControl(r) {
			r = ' '
		}
		if n >= limit {
			break
		}
		b.WriteRune(r)
		n++
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

// listRepos lists the repositories the saved login can see, newest activity first. The token stays in this function.
func listRepos(user string) ([]RemoteRepo, error) {
	token, err := storedToken(user)
	if err != nil {
		return nil, err
	}
	out := []RemoteRepo{}
	for page := 1; page <= repoPages; page++ {
		req, _ := http.NewRequest(http.MethodGet, fmt.Sprintf("%s/repos?per_page=%d&sort=updated&page=%d", apiURL, repoPageSize, page), nil)
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Accept", "application/vnd.github+json")
		res, err := web.Do(req)
		if err != nil {
			return nil, errors.New("could not reach GitHub: " + err.Error())
		}
		var rows []struct {
			FullName    string `json:"full_name"`
			Private     bool   `json:"private"`
			Description string `json:"description"`
			UpdatedAt   string `json:"updated_at"`
		}
		switch {
		case res.StatusCode == http.StatusUnauthorized:
			res.Body.Close()
			return nil, errors.New("the saved login has expired, sign out and sign in again")
		case res.StatusCode != http.StatusOK:
			res.Body.Close()
			return nil, errors.New("GitHub answered " + res.Status)
		}
		err = json.NewDecoder(http.MaxBytesReader(nil, res.Body, 8<<20)).Decode(&rows)
		res.Body.Close()
		if err != nil {
			return nil, errors.New("GitHub sent an answer that could not be read")
		}
		for _, r := range rows {
			if _, _, e := repoPath(r.FullName); e != nil {
				continue // not a name we could clone
			}
			out = append(out, RemoteRepo{Name: r.FullName, Private: r.Private, Description: plain(r.Description, 200), Updated: plain(r.UpdatedAt, 40)})
		}
		if len(rows) < repoPageSize {
			break
		}
	}
	return out, nil
}
