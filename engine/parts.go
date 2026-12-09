package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// Committing only some changes of a file. The screen says which hunks (as it showed them) and, inside a hunk,
// which lines. The commit is built in a separate index file, so nothing else that is staged is dragged along and
// the working folder is never touched: what was not chosen simply stays a change after the commit.

// Part names the changes of one file that go into the commit.
type Part struct {
	File  string     `json:"file"`
	Hunks []HunkPick `json:"hunks"`
}

// HunkPick is one hunk exactly as the screen showed it, and the chosen lines inside it (none means all of them).
type HunkPick struct {
	Body  string `json:"body"`
	Lines []int  `json:"lines"`
}

// checkParts says which files are committed in parts, and refuses combinations that cannot work.
func checkParts(files []string, parts []Part, amend bool, op string) (map[string]bool, error) {
	partial := map[string]bool{}
	if len(parts) == 0 {
		return partial, nil
	}
	if amend {
		return nil, errors.New("a commit cannot be changed and made from parts at the same time")
	}
	if op != "" {
		return nil, errors.New("finish or abort the operation in progress first")
	}
	for _, p := range parts {
		if partial[p.File] {
			return nil, fmt.Errorf("%s is listed twice", p.File)
		}
		if !slices.Contains(files, p.File) {
			return nil, fmt.Errorf("%s is not ticked", p.File)
		}
		if len(p.Hunks) == 0 {
			return nil, fmt.Errorf("no change of %s was chosen", p.File)
		}
		partial[p.File] = true
	}
	return partial, nil
}

// forwardHunk keeps only the chosen change lines of a hunk so that it can be applied to the committed version.
// Lines are numbered from the first line after the @@ header; none chosen means all. delta is how many lines the
// hunks before this one added or removed. It returns the new hunk and the delta after it.
func forwardHunk(hunk string, chosen []int, delta int) (string, int, error) {
	lines := strings.Split(hunk, "\n")
	head, body := lines[0], lines[1:]
	var rest string
	if i := strings.Index(head[2:], "@@"); i >= 0 {
		rest = head[2+i+2:]
	}
	var oldStart int
	if _, err := fmt.Sscanf(head, "@@ -%d", &oldStart); err != nil {
		return "", 0, errors.New("this change cannot be read")
	}
	subset := len(chosen) > 0
	pick := map[int]bool{}
	for _, n := range chosen {
		if n < 0 || n >= len(body) || body[n] == "" || (body[n][0] != '+' && body[n][0] != '-') {
			return "", 0, errors.New("the chosen line is not a change, refresh and try again")
		}
		pick[n] = true
	}
	if subset {
		for _, l := range body {
			if strings.HasPrefix(l, "\\") {
				return "", 0, errors.New("a change at the end of a file without a final newline cannot be split, commit the whole hunk")
			}
		}
	}
	var out []string
	oldN, newN, changes := 0, 0, 0
	for i, l := range body {
		kind := byte(' ')
		if l != "" {
			kind = l[0]
		}
		take := !subset || pick[i]
		switch {
		case kind == '+' && take:
			out = append(out, l)
			newN++
			changes++
		case kind == '+': // not chosen: not in the commit
		case kind == '-' && take:
			out = append(out, l)
			oldN++
			changes++
		case kind == '-': // not chosen: the line stays in the commit as it was
			out = append(out, " "+l[1:])
			oldN++
			newN++
		case kind == '\\':
			out = append(out, l)
		default:
			out = append(out, l)
			oldN++
			newN++
		}
	}
	if changes == 0 {
		return "", 0, errors.New("no change was chosen")
	}
	if subset && (oldN == 0 || newN == 0) {
		return "", 0, errors.New("these lines cannot be split from the rest, commit the whole hunk")
	}
	newStart := oldStart + delta
	switch {
	case oldN == 0:
		newStart++
	case newN == 0:
		newStart = oldStart - 1 + delta
	}
	return fmt.Sprintf("@@ -%d,%d +%d,%d @@%s\n%s", oldStart, oldN, newStart, newN, rest, strings.Join(out, "\n")), delta + newN - oldN, nil
}

// partPatch builds, for one file, the patch (from the committed version) that holds only the chosen changes.
func partPatch(repo string, p Part) (string, error) {
	if err := okFile(p.File); err != nil {
		return "", err
	}
	current, err := diffOf(repo, "", p.File)
	if err != nil {
		return "", err
	}
	if strings.HasSuffix(current, "[diff shortened]") {
		return "", errors.New("this change is too long to be committed in parts, use a terminal")
	}
	header, hunks := splitHunks(current)
	type found struct {
		at   int
		pick HunkPick
	}
	var list []found
	for _, pick := range p.Hunks {
		at := -1
		for i, h := range hunks {
			if sameHunk(h, pick.Body) {
				at = i
				break
			}
		}
		if at < 0 || slices.ContainsFunc(list, func(f found) bool { return f.at == at }) {
			return "", fmt.Errorf("%s changed since it was shown, refresh and try again", p.File)
		}
		list = append(list, found{at, pick})
	}
	slices.SortFunc(list, func(a, b found) int { return a.at - b.at })
	var out []string
	delta := 0
	for _, f := range list {
		text, d, err := forwardHunk(hunks[f.at], f.pick.Lines, delta)
		if err != nil {
			return "", fmt.Errorf("%s: %w", p.File, err)
		}
		out = append(out, text)
		delta = d
	}
	return header + "\n" + strings.Join(out, "\n") + "\n", nil
}

// commitWithParts makes the commit from a separate index: the last commit, plus the whole files in all, plus the
// chosen changes. Only when Git has accepted it does the real index follow.
func commitWithParts(repo, message string, all []string, parts []Part) error {
	patches := make([]string, len(parts))
	for i, p := range parts {
		text, err := partPatch(repo, p)
		if err != nil {
			return err
		}
		patches[i] = text
	}
	dir, err := os.MkdirTemp("", "ghm-index-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	env := []string{"GIT_INDEX_FILE=" + filepath.Join(dir, "index")}
	fromStdin := []string{"--pathspec-from-file=-", "--pathspec-file-nul"}
	if _, err := gitInEnv(repo, time.Minute, "", env, "read-tree", "HEAD"); err != nil {
		return err
	}
	if len(all) > 0 {
		if _, err := gitInEnv(repo, 5*time.Minute, strings.Join(all, "\x00"), env, append([]string{"add", "-A"}, fromStdin...)...); err != nil {
			return err
		}
	}
	for i, text := range patches {
		f := filepath.Join(dir, fmt.Sprintf("part-%d.patch", i))
		if err := os.WriteFile(f, []byte(text), 0o600); err != nil {
			return err
		}
		if _, err := gitInEnv(repo, time.Minute, "", env, "apply", "--cached", "--whitespace=nowarn", f); err != nil {
			return fmt.Errorf("the change no longer fits %s, refresh and try again: %w", parts[i].File, err)
		}
	}
	if _, err := gitInEnv(repo, 5*time.Minute, "", env, "commit", "--cleanup=whitespace", "-F", message); err != nil {
		return err
	}
	// The commit is made. Let the real index agree, so that what was not chosen shows as a change again.
	paths := slices.Clone(all)
	for _, p := range parts {
		paths = append(paths, p.File)
	}
	if _, err := gitIn(repo, time.Minute, strings.Join(paths, "\x00"), append([]string{"reset", "-q"}, fromStdin...)...); err != nil {
		return fmt.Errorf("committed, but the file list could not be refreshed: %w", err)
	}
	return nil
}
