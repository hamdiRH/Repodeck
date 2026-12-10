package main

import (
	"crypto/sha1"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// pulse is a cheap fingerprint of everything the workspace screen shows: the files that changed, every branch, tag and
// stash, the commit you are on and a running operation. The screen asks for it every few seconds; when it differs from
// the last one, something changed outside Repodeck (a terminal, VS Code) and the screen reads the whole view again.
// It only reads (git status without optional locks), so it never blocks or disturbs another Git command, and it is not
// written to the Activity log. ms tells the screen how long it took, so it can ask less often on a big project.
func pulse(repo string) (map[string]any, error) {
	begin := time.Now()
	h := sha1.New()
	for _, args := range [][]string{
		{"status", "--porcelain=v1", "-z", "--untracked-files=normal", "--branch"},
		{"for-each-ref", "--format=%(objectname) %(refname)"},
		{"rev-parse", "HEAD"},
	} {
		out, err := read(repo, args...)
		if err != nil && args[0] != "rev-parse" { // a new repository has no commit yet: that is not a problem
			return nil, err
		}
		h.Write([]byte(args[0]))
		h.Write([]byte{0})
		h.Write([]byte(out))
		h.Write([]byte{0})
		if args[0] == "status" {
			stamps(h, repo, out)
		}
	}
	h.Write([]byte(operation(repo)))
	return map[string]any{"token": hex.EncodeToString(h.Sum(nil)), "ms": time.Since(begin).Milliseconds()}, nil
}

// stamps adds size and time of the files Git lists as changed: editing a file that is already changed leaves the status
// text the same, but not its time. Only the first files are looked at, so a huge list stays cheap.
func stamps(h interface{ Write([]byte) (int, error) }, repo, status string) {
	const most = 2000
	n := 0
	for _, e := range strings.Split(status, "\x00") {
		if len(e) < 4 || e[2] != ' ' || strings.HasPrefix(e, "## ") {
			continue
		}
		if n++; n > most {
			return
		}
		if fi, err := os.Stat(filepath.Join(repo, filepath.FromSlash(e[3:]))); err == nil {
			fmt.Fprintf(h, "%s|%d|%d\n", e[3:], fi.Size(), fi.ModTime().UnixNano())
		}
	}
}
