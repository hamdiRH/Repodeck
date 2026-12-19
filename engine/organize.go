package main

import (
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode"
)

// Tags and collections are the user's own way to group projects. They live in Repodeck's settings only;
// they never change a project or its Git settings.

// Collection is a named group of projects.
type Collection struct {
	ID    string   `json:"id"`
	Name  string   `json:"name"`
	Paths []string `json:"paths"`
}

const (
	maxTags       = 8
	maxTagLen     = 24
	maxCollName   = 40
	maxCollection = 50
)

// cleanName trims, collapses inner spaces and refuses empty text, control characters and text that is too long.
func cleanName(s string, limit int) (string, bool) {
	s = strings.Join(strings.Fields(s), " ")
	if s == "" || len([]rune(s)) > limit {
		return "", false
	}
	for _, r := range s {
		if unicode.IsControl(r) {
			return "", false
		}
	}
	return s, true
}

// cleanTags returns the tags to keep: trimmed, without repeats (case does not matter), at most maxTags.
func cleanTags(in []string) ([]string, error) {
	out := []string{}
	for _, raw := range in {
		if strings.TrimSpace(raw) == "" {
			continue
		}
		t, ok := cleanName(raw, maxTagLen)
		if !ok {
			return nil, errors.New("a tag must be 1 to 24 characters without control characters")
		}
		if !slices.ContainsFunc(out, func(x string) bool { return strings.EqualFold(x, t) }) {
			out = append(out, t)
		}
	}
	if len(out) > maxTags {
		return nil, errors.New("a project can have at most 8 tags")
	}
	return out, nil
}

// setTags replaces the tags of one known project. No tags removes the entry.
func setTags(c *Config, path string, tags []string) error {
	if !slices.Contains(c.Repos, path) {
		return errors.New("unknown project, scan again")
	}
	clean, err := cleanTags(tags)
	if err != nil {
		return err
	}
	if len(clean) == 0 {
		delete(c.Tags, path)
		return nil
	}
	if c.Tags == nil {
		c.Tags = map[string][]string{}
	}
	c.Tags[path] = clean
	return nil
}

// saveCollection creates a collection (id empty) or changes one: its name and the projects in it.
func saveCollection(c *Config, id, name string, paths []string) (string, error) {
	n, ok := cleanName(name, maxCollName)
	if !ok {
		return "", errors.New("a collection name must be 1 to 40 characters without control characters")
	}
	for _, o := range c.Collections {
		if o.ID != id && strings.EqualFold(o.Name, n) {
			return "", errors.New("a collection called " + n + " already exists")
		}
	}
	keep := []string{}
	for _, p := range paths {
		if !slices.Contains(c.Repos, p) {
			return "", errors.New("unknown project, scan again")
		}
		if !slices.Contains(keep, p) {
			keep = append(keep, p)
		}
	}
	if id == "" {
		if len(c.Collections) >= maxCollection {
			return "", errors.New("at most 50 collections")
		}
		id = randomHex(6)
		c.Collections = append(c.Collections, Collection{ID: id, Name: n, Paths: keep})
		return id, nil
	}
	i := slices.IndexFunc(c.Collections, func(o Collection) bool { return o.ID == id })
	if i < 0 {
		return "", errors.New("collection not found")
	}
	c.Collections[i] = Collection{ID: id, Name: n, Paths: keep}
	return id, nil
}

func deleteCollection(c *Config, id string) error {
	before := len(c.Collections)
	c.Collections = slices.DeleteFunc(c.Collections, func(o Collection) bool { return o.ID == id })
	if len(c.Collections) == before {
		return errors.New("collection not found")
	}
	return nil
}

// forgetProject drops a removed project from tags, collections and favourites, so nothing points at a project that is gone.
func forgetProject(c *Config, path string) {
	delete(c.Tags, path)
	delete(c.Opened, path)
	c.Favorites = slices.DeleteFunc(c.Favorites, func(p string) bool { return p == path })
	for i := range c.Collections {
		c.Collections[i].Paths = slices.DeleteFunc(c.Collections[i].Paths, func(p string) bool { return p == path })
	}
}

// moveProject points a project whose folder was moved to its new folder. The new folder must be the top of a Git
// repository and must not be in the list already. Tags, collections and favourites move with it.
// Nothing on disk is touched (the account of a project lives in its own .git/config, so it moved with the folder).
func moveProject(c *Config, from, to string) error {
	to = filepath.Clean(strings.TrimSpace(to))
	if to == "." || !filepath.IsAbs(to) {
		return errors.New("choose the folder where the project is now")
	}
	if hasPath(c.Repos, to) && to != from {
		return errors.New("this folder is already in the list")
	}
	if !isRepoRoot(to) {
		return errors.New("this folder is not the top of a Git project")
	}
	for i, p := range c.Repos {
		if p == from {
			c.Repos[i] = to
		}
	}
	slices.Sort(c.Repos)
	if tags, ok := c.Tags[from]; ok {
		delete(c.Tags, from)
		c.Tags[to] = tags
	}
	if at, ok := c.Opened[from]; ok {
		delete(c.Opened, from)
		c.Opened[to] = at
	}
	for i, p := range c.Favorites {
		if p == from {
			c.Favorites[i] = to
		}
	}
	for i := range c.Collections {
		for j, p := range c.Collections[i].Paths {
			if p == from {
				c.Collections[i].Paths[j] = to
			}
		}
	}
	return nil
}

// organizeState is what the screens need to draw tags and collections (never nil lists).
func organizeState(c Config) (map[string][]string, []Collection) {
	tags := map[string][]string{}
	for p, t := range c.Tags {
		tags[p] = slices.Clone(t)
	}
	cols := make([]Collection, len(c.Collections))
	for i, o := range c.Collections {
		cols[i] = Collection{ID: o.ID, Name: o.Name, Paths: append([]string{}, o.Paths...)}
	}
	return tags, cols
}

// opening is how the engine reads the clock for "last opened"; tests replace it.
var opening = func() int64 { return time.Now().Unix() }

// markOpened remembers that a project was opened now. Opening it again within a minute changes nothing, so a busy
// workspace does not rewrite the settings file all the time.
func markOpened(c *Config, path string) {
	now := opening()
	if at, ok := c.Opened[path]; ok && now-at < 60 {
		return
	}
	if c.Opened == nil {
		c.Opened = map[string]int64{}
	}
	c.Opened[path] = now
}

// openedOf gives the last-opened times of the projects that are still in the list.
func openedOf(c Config) map[string]int64 {
	out := map[string]int64{}
	for _, p := range c.Repos {
		if at, ok := c.Opened[p]; ok {
			out[p] = at
		}
	}
	return out
}
