package main

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
)

const browseLimit = 500

type browseEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Dir  bool   `json:"dir"`
}

// roots are the places to start from: the home folder, then drives (Windows) or the root folder.
func roots() []browseEntry {
	var out []browseEntry
	if h, err := os.UserHomeDir(); err == nil {
		out = append(out, browseEntry{Name: "Home", Path: h, Dir: true})
	}
	if runtime.GOOS == "windows" {
		for c := 'A'; c <= 'Z'; c++ {
			d := string(c) + `:\`
			if s, err := os.Stat(d); err == nil && s.IsDir() {
				out = append(out, browseEntry{Name: string(c) + ":", Path: d, Dir: true})
			}
		}
	} else {
		out = append(out, browseEntry{Name: "/", Path: "/", Dir: true})
	}
	return out
}

// browse lists one folder for the folder and file chooser. It only reads. An empty path lists the starting places.
// Folders come first; files are listed only when asked for. Names that cannot be read are skipped.
func browse(path string, files bool) (map[string]any, error) {
	path = strings.Trim(strings.TrimSpace(path), `"`)
	if path == "" {
		return map[string]any{"path": "", "parent": "", "entries": roots(), "roots": true, "truncated": false}, nil
	}
	if !filepath.IsAbs(path) {
		return nil, errors.New("use a full path that starts with a drive letter")
	}
	path = filepath.Clean(path)
	if s, err := os.Stat(path); err != nil || !s.IsDir() {
		return nil, errors.New("folder not found: " + path)
	}
	list, err := os.ReadDir(path)
	if err != nil {
		return nil, errors.New("cannot open this folder: " + path)
	}
	var dirs, other []browseEntry
	for _, e := range list {
		full := filepath.Join(path, e.Name())
		isDir := e.IsDir()
		if !isDir && e.Type()&os.ModeSymlink != 0 {
			if s, err := os.Stat(full); err == nil && s.IsDir() {
				isDir = true
			}
		}
		switch {
		case isDir:
			dirs = append(dirs, browseEntry{Name: e.Name(), Path: full, Dir: true})
		case files && e.Type().IsRegular():
			other = append(other, browseEntry{Name: e.Name(), Path: full})
		}
	}
	less := func(s []browseEntry) func(i, j int) bool {
		return func(i, j int) bool { return strings.ToLower(s[i].Name) < strings.ToLower(s[j].Name) }
	}
	sort.Slice(dirs, less(dirs))
	sort.Slice(other, less(other))
	all := append(dirs, other...)
	truncated := len(all) > browseLimit
	if truncated {
		all = all[:browseLimit]
	}
	parent := filepath.Dir(path)
	if parent == path {
		parent = "" // top of a drive: the next step up is the list of places
	}
	return map[string]any{"path": path, "parent": parent, "entries": all, "roots": false, "truncated": truncated}, nil
}
