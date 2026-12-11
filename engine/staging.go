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

// The real staging area (the index), like GitKraken: files move between "Unstaged" and "Staged", a commit records
// exactly what is staged, and a terminal or VS Code sees the same thing because it is Git's own index.

var fromStdin = []string{"--pathspec-from-file=-", "--pathspec-file-nul"}

// stagePaths stages or unstages the given files, which must be in the list of changes as the screen showed it.
func stagePaths(repo string, stage bool, files []string) (string, error) {
	if len(files) == 0 {
		return "", errors.New("no file was chosen")
	}
	list, err := changes(repo)
	if err != nil {
		return "", err
	}
	var paths []string
	chosen := 0
	for _, c := range list {
		if !slices.Contains(files, c.Path) {
			continue
		}
		if c.Code == "U" {
			return "", errors.New("resolve the conflicts first")
		}
		chosen++
		if stage && !c.Unstaged || !stage && !c.Staged {
			continue // already where it should be (it changed in the meantime): nothing to do for this one
		}
		paths = append(paths, c.Path)
		if !stage && c.X == "R" && c.Orig != "" {
			paths = append(paths, c.Orig) // a rename is two paths in the index
		}
	}
	if chosen != len(files) {
		return "", errors.New("the files changed in the meantime, refresh and try again")
	}
	if len(paths) == 0 {
		return "Nothing to do", nil
	}
	input := strings.Join(paths, "\x00")
	switch {
	case stage:
		_, err = gitIn(repo, 5*time.Minute, input, append([]string{"add", "-A"}, fromStdin...)...)
	case headOf(repo) == "":
		_, err = gitIn(repo, 5*time.Minute, input, append([]string{"rm", "--cached", "-r", "-q"}, fromStdin...)...)
	default:
		_, err = gitIn(repo, 5*time.Minute, input, append([]string{"restore", "--staged"}, fromStdin...)...)
	}
	if err != nil {
		return "", err
	}
	if stage {
		return fmt.Sprintf("%d staged", len(paths)), nil
	}
	return fmt.Sprintf("%d unstaged", len(paths)), nil
}

// stagedPaths lists the files whose staged change goes into the next commit.
func stagedPaths(repo string) []string {
	list, err := changes(repo)
	if err != nil {
		return nil
	}
	var out []string
	for _, c := range list {
		if c.Staged {
			out = append(out, c.Path)
		}
	}
	return out
}

// checkAmend says whether the last commit may be changed: it must exist and must not be on the remote.
func checkAmend(repo, op string) error {
	if op != "" || headOf(repo) == "" {
		return errors.New("there is no commit to change right now")
	}
	out, err := read(repo, "for-each-ref", "--contains", "HEAD", "--format=%(refname)", "refs/remotes")
	if err != nil || strings.TrimSpace(out) != "" {
		return errors.New("it is already on the remote, undoing it would need a force push")
	}
	return nil
}

// commitStaged records exactly what is staged. Nothing staged is only allowed when the last commit is changed (a new
// message) or a merge is finished.
func commitStaged(repo, title, body string, amend bool) error {
	title, body = strings.TrimSpace(title), strings.TrimSpace(body)
	if title == "" || strings.ContainsAny(title, "\r\n") {
		return errors.New("write a commit title")
	}
	op := operation(repo)
	if op != "" && op != "merge" {
		return errors.New("finish or abort the operation in progress first")
	}
	list, err := changes(repo)
	if err != nil {
		return err
	}
	staged := 0
	for _, c := range list {
		if c.Code == "U" {
			return errors.New("resolve the conflicts first")
		}
		if c.Staged {
			staged++
		}
	}
	if staged == 0 && op != "merge" && !amend {
		return errors.New("nothing is staged. Stage the files you want in this commit first")
	}
	if amend {
		if err := checkAmend(repo, op); err != nil {
			return err
		}
	}
	msg, err := os.CreateTemp("", "ghm-message-*.txt")
	if err != nil {
		return err
	}
	defer os.Remove(msg.Name())
	fmt.Fprintf(msg, "%s\n\n%s\n", title, body)
	if err := msg.Close(); err != nil {
		return err
	}
	args := []string{"commit", "--cleanup=whitespace", "-F", msg.Name()}
	if amend {
		args = append(args, "--amend")
	}
	_, err = gitIn(repo, 5*time.Minute, "", args...)
	return err
}

// diffSide shows one side of a changed file: "staged" is the last commit against the index, "unstaged" is the index
// against the folder (a new file is shown whole). A file that is in both lists has a different diff in each.
func diffSide(repo, path, side string) (string, error) {
	list, err := changes(repo)
	if err != nil {
		return "", err
	}
	for _, c := range list {
		if c.Path != path {
			continue
		}
		base := []string{"diff", "--no-color", "--no-ext-diff", "--no-textconv", "-M"}
		switch side {
		case "staged":
			if !c.Staged {
				return "", errors.New("file is no longer staged, refresh")
			}
			out, err := read(repo, append(append(base, "--cached"), "--", c.Path, orDefault(c.Orig, c.Path))...)
			return clip(out), err
		case "unstaged":
			if !c.Unstaged {
				return "", errors.New("file has no unstaged change any more, refresh")
			}
			if c.Y == "?" {
				return newFile(filepath.Join(repo, filepath.FromSlash(c.Path)))
			}
			out, err := read(repo, append(base, "--", c.Path)...)
			return clip(out), err
		}
		return "", errors.New("unknown side")
	}
	return "", errors.New("file is no longer in the list, refresh")
}

// stageLines moves one hunk, or chosen lines of it, of a file between the working folder and the index: staging
// adds them to the index, unstaging takes them out of it. The working folder is never touched. shown is the hunk
// exactly as the screen showed it, so a file that changed since then is refused instead of guessed at.
func stageLines(repo, file, shown string, chosen []int, stage bool) (string, error) {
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
		if c.Path != file {
			continue
		}
		found = true
		if c.Code == "U" {
			return "", errors.New("resolve the conflicts first")
		}
		if stage && c.Y != "M" || !stage && c.X != "M" {
			return "", errors.New("only changes in a file that was already committed can be moved in parts, use the whole file")
		}
	}
	if !found {
		return "", errors.New("the files changed in the meantime, refresh and try again")
	}
	side := "unstaged"
	if !stage {
		side = "staged"
	}
	current, err := diffSide(repo, file, side)
	if err != nil {
		return "", err
	}
	if strings.HasSuffix(current, "[diff shortened]") {
		return "", errors.New("this change is too long to be split here, use a terminal")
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
	args := []string{"apply", "--cached", "--whitespace=nowarn"}
	var part string
	if stage {
		part, _, err = forwardHunk(hunk, chosen, 0)
	} else {
		part, err = partialHunk(hunk, chosen)
		args = append(args, "-R")
	}
	if err != nil {
		return "", err
	}
	if _, err := gitIn(repo, time.Minute, header+"\n"+part+"\n", args...); err != nil {
		return "", fmt.Errorf("the change no longer fits, refresh and try again: %w", err)
	}
	if stage {
		return "Staged.", nil
	}
	return "Unstaged.", nil
}
