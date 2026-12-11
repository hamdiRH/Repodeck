package main

import (
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
	"time"
)

// Reverting part of a file: one hunk, or only some lines of it, are taken out of the working folder.
// The screen says which hunk (as it was shown) and which lines; the engine checks that it is still the same,
// builds the patch itself, saves a copy of the file first and records how to take it back.

// splitHunks cuts a unified diff into its header lines and its hunks (each without the final newline).
func splitHunks(diff string) (string, []string) {
	lines := strings.Split(strings.TrimSuffix(diff, "\n"), "\n")
	var header []string
	var hunks []string
	var cur []string
	for _, l := range lines {
		if strings.HasPrefix(l, "@@ ") {
			if cur != nil {
				hunks = append(hunks, strings.Join(cur, "\n"))
			}
			cur = []string{l}
			continue
		}
		if cur == nil {
			header = append(header, l)
		} else {
			cur = append(cur, l)
		}
	}
	if cur != nil {
		hunks = append(hunks, strings.Join(cur, "\n"))
	}
	return strings.Join(header, "\n"), hunks
}

// sameHunk compares a hunk from the screen with one from Git, ignoring spaces at the end of lines.
func sameHunk(a, b string) bool {
	norm := func(s string) string {
		parts := strings.Split(strings.TrimSuffix(s, "\n"), "\n")
		for i := range parts {
			parts[i] = strings.TrimRight(parts[i], " \t\r")
		}
		return strings.Join(parts, "\n")
	}
	return norm(a) == norm(b)
}

// partialHunk keeps only the chosen change lines of a hunk, so that applying it in reverse undoes just those.
// Lines are numbered from the first line after the @@ header. An empty choice means the whole hunk.
func partialHunk(hunk string, chosen []int) (string, error) {
	if len(chosen) == 0 {
		return hunk, nil
	}
	lines := strings.Split(hunk, "\n")
	head, body := lines[0], lines[1:]
	var rest string
	if i := strings.Index(head[2:], "@@"); i >= 0 {
		rest = head[2+i+2:]
	}
	var oldStart, newStart int
	if _, err := fmt.Sscanf(head, "@@ -%d", &oldStart); err != nil {
		return "", errors.New("this change cannot be read, revert the whole hunk")
	}
	if i := strings.Index(head, " +"); i >= 0 {
		fmt.Sscanf(head[i:], " +%d", &newStart)
	}
	for _, l := range body {
		if strings.HasPrefix(l, "\\") {
			return "", errors.New("a change at the end of a file without a final newline cannot be split, revert the whole hunk")
		}
	}
	pick := map[int]bool{}
	for _, n := range chosen {
		if n < 0 || n >= len(body) || (body[n] == "" || (body[n][0] != '+' && body[n][0] != '-')) {
			return "", errors.New("the chosen line is not a change, refresh and try again")
		}
		pick[n] = true
	}
	var out []string
	oldN, newN, changes := 0, 0, 0
	for i, l := range body {
		kind := byte(' ')
		if l != "" {
			kind = l[0]
		}
		switch {
		case kind == '+' && pick[i]:
			out = append(out, l)
			newN++
			changes++
		case kind == '+': // kept as it is in the folder: now a plain line on both sides
			out = append(out, " "+l[1:])
			oldN++
			newN++
		case kind == '-' && pick[i]:
			out = append(out, l)
			oldN++
			changes++
		case kind == '-': // stays removed: not part of the patch at all
		default:
			out = append(out, l)
			oldN++
			newN++
		}
	}
	if changes == 0 || oldN == 0 || newN == 0 {
		return "", errors.New("these lines cannot be split from the rest, revert the whole hunk")
	}
	if newStart == 0 {
		newStart = oldStart
	}
	return fmt.Sprintf("@@ -%d,%d +%d,%d @@%s\n%s", oldStart, oldN, newStart, newN, rest, strings.Join(out, "\n")), nil
}

// revertLines takes one hunk, or chosen lines of it, out of a modified file in the working folder.
func revertLines(repo, file, shown string, chosen []int) (string, error) {
	if operation(repo) != "" {
		return "", errors.New("finish or abort the operation in progress first")
	}
	if err := okFile(file); err != nil {
		return "", err
	}
	list, err := changes(repo)
	if err != nil {
		return "", err
	}
	found := false
	for _, c := range list {
		if c.Path == file {
			if c.Y != "M" {
				return "", errors.New("only changes in a file that was already committed can be reverted here")
			}
			found = true
		}
	}
	if !found {
		return "", errors.New("the files changed in the meantime, refresh and try again")
	}
	current, err := diffSide(repo, file, "unstaged") // what the folder has on top of the index: that is what is shown and what is reverted
	if err != nil {
		return "", err
	}
	if strings.HasSuffix(current, "[diff shortened]") {
		return "", errors.New("this change is too long to be reverted here, use a terminal")
	}
	header, hunks := splitHunks(current)
	var hunk string
	for _, h := range hunks {
		if sameHunk(h, shown) {
			hunk = h
			break
		}
	}
	if hunk == "" {
		return "", errors.New("the file changed since it was shown, refresh and try again")
	}
	part, err := partialHunk(hunk, chosen)
	if err != nil {
		return "", err
	}
	f, err := os.CreateTemp("", "ghm-hunk-*.patch")
	if err != nil {
		return "", err
	}
	defer os.Remove(f.Name())
	_, err = f.WriteString(header + "\n" + part + "\n")
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return "", err
	}
	if _, err := read(repo, "apply", "-R", "--check", "--whitespace=nowarn", f.Name()); err != nil {
		return "", fmt.Errorf("the change no longer fits the file, refresh and try again: %w", err)
	}
	paths := []string{file}
	before, err := snapshot(repo, paths)
	if err != nil {
		return "", err
	}
	backup, err := keep(repo, before)
	if err != nil {
		return "", err
	}
	if _, err := gitIn(repo, time.Minute, "", "apply", "-R", "--whitespace=nowarn", f.Name()); err != nil {
		return "", err
	}
	now, err := snapshot(repo, paths)
	if err != nil || slices.Equal(now, before) {
		forgetUndo(repo)
	} else {
		remember(repo, undoRecord{Kind: "hunk", Detail: file, Branch: currentBranch(repo), After: headOf(repo), Files: before, Now: now, Keep: backup})
	}
	return "Reverted. A copy of the file is saved in " + backup, nil
}
