package main

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// Reading tools for one file: its whole text, who wrote each line, and the commits that touched it.
// They only look. The file must be one Git knows, so nothing outside the repository can be read.

const blameLimit = 5000

type FileText struct {
	Text   string `json:"text"`
	Binary bool   `json:"binary"`
	Cut    bool   `json:"cut"`
}

type BlameLine struct {
	N       int    `json:"n"`
	Hash    string `json:"hash"` // empty for a line that is not committed yet
	Author  string `json:"author"`
	Date    string `json:"date"`
	Summary string `json:"summary"`
	Text    string `json:"text"`
}

type FileCommit struct {
	Hash    string `json:"hash"`
	Author  string `json:"author"`
	Date    string `json:"date"`
	Subject string `json:"subject"`
}

// okFile refuses names that are not a plain path inside the repository.
func okFile(file string) error {
	if file == "" || strings.ContainsRune(file, 0) || strings.HasPrefix(file, "-") || strings.HasPrefix(file, "/") || strings.Contains(file, "\\") || strings.Contains(file, ":") {
		return errors.New("unknown file")
	}
	for _, part := range strings.Split(file, "/") {
		if part == ".." || part == "" {
			return errors.New("unknown file")
		}
	}
	return nil
}

// known says whether the file is in the commit (or, with no commit, tracked or listed as a change).
func known(repo, hash, file string) error {
	if err := okFile(file); err != nil {
		return err
	}
	if hash != "" {
		if !hashRe.MatchString(hash) {
			return errors.New("unknown commit")
		}
		if t, err := read(repo, "cat-file", "-t", hash+":"+file); err != nil || strings.TrimSpace(t) != "blob" {
			return errors.New("this file is not in that commit")
		}
		return nil
	}
	if _, err := read(repo, "ls-files", "--error-unmatch", "--", file); err == nil {
		return nil
	}
	list, err := changes(repo)
	if err != nil {
		return err
	}
	for _, c := range list {
		if c.Path == file {
			return nil
		}
	}
	return errors.New("unknown file")
}

func cutText(s string) (string, bool) {
	if len(s) <= diffLimit {
		return s, false
	}
	s = s[:diffLimit]
	for len(s) > 0 && !utf8.ValidString(s[len(s)-1:]) && len(s) > diffLimit-4 {
		s = s[:len(s)-1]
	}
	return s, true
}

// fileText gives the whole text of a file in a commit, or as it is now in the working folder.
func fileText(repo, hash, file string) (FileText, error) {
	if err := known(repo, hash, file); err != nil {
		return FileText{}, err
	}
	var raw string
	if hash != "" {
		out, err := read(repo, "show", hash+":"+file)
		if err != nil {
			return FileText{}, err
		}
		raw = out
	} else {
		full := filepath.Join(repo, filepath.FromSlash(file))
		s, err := os.Lstat(full)
		if err != nil {
			return FileText{}, errors.New("this file is not in the folder any more")
		}
		if !s.Mode().IsRegular() {
			return FileText{}, errors.New("not a regular file")
		}
		f, err := os.Open(full)
		if err != nil {
			return FileText{}, err
		}
		defer f.Close()
		b, err := io.ReadAll(io.LimitReader(f, diffLimit+1))
		if err != nil {
			return FileText{}, err
		}
		raw = string(b)
	}
	if strings.IndexByte(raw, 0) >= 0 {
		return FileText{Binary: true}, nil
	}
	text, cut := cutText(raw)
	return FileText{Text: text, Cut: cut}, nil
}

// blame says, for each line, which commit last changed it.
func blame(repo, hash, file string) ([]BlameLine, bool, error) {
	if err := known(repo, hash, file); err != nil {
		return nil, false, err
	}
	args := []string{"blame", "--line-porcelain"}
	if hash != "" {
		args = append(args, hash)
	}
	out, err := read(repo, append(args, "--", file)...)
	if err != nil {
		if strings.Contains(err.Error(), "no such path") {
			return nil, false, errors.New("this file is not committed yet, so there is nothing to blame")
		}
		return nil, false, err
	}
	lines := []BlameLine{}
	cut := false
	var cur BlameLine
	for _, l := range strings.Split(out, "\n") {
		switch {
		case strings.HasPrefix(l, "\t"):
			cur.Text = l[1:]
			if cur.Hash == "" { // not committed yet: the screen says so in its own words
				cur.Author, cur.Summary = "", ""
			}
			if len(lines) >= blameLimit {
				cut = true
			} else {
				lines = append(lines, cur)
			}
			cur = BlameLine{}
		case strings.HasPrefix(l, "author "):
			cur.Author = l[7:]
		case strings.HasPrefix(l, "author-time "):
			if ts, e := strconv.ParseInt(l[12:], 10, 64); e == nil {
				cur.Date = time.Unix(ts, 0).UTC().Format(time.RFC3339)
			}
		case strings.HasPrefix(l, "summary "):
			cur.Summary = l[8:]
		default:
			f := strings.Fields(l)
			if len(f) >= 3 && hashRe.MatchString(f[0]) {
				if n, e := strconv.Atoi(f[2]); e == nil {
					cur = BlameLine{N: n, Hash: f[0]}
					if strings.Trim(f[0], "0") == "" {
						cur.Hash = ""
					}
				}
			}
		}
	}
	return lines, cut, nil
}

// fileLog lists the commits that changed one file, newest first, following renames.
func fileLog(repo, hash, file string) ([]FileCommit, error) {
	if err := known(repo, hash, file); err != nil {
		return nil, err
	}
	rev := "HEAD"
	if hash != "" {
		rev = hash
	}
	out, err := read(repo, "log", "--follow", "-n", "200", "--format=%H%x1f%an%x1f%aI%x1f%s", rev, "--", file)
	if err != nil {
		return nil, err
	}
	list := []FileCommit{}
	for _, l := range strings.Split(strings.TrimSpace(out), "\n") {
		f := strings.Split(l, "\x1f")
		if len(f) == 4 && hashRe.MatchString(f[0]) {
			list = append(list, FileCommit{Hash: f[0], Author: f[1], Date: f[2], Subject: f[3]})
		}
	}
	return list, nil
}
