package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
)

type Ref struct {
	Full    string `json:"full"`
	Name    string `json:"name"`
	Kind    string `json:"kind"` // local, remote or tag
	Current bool   `json:"current"`
	Track   string `json:"track"`
	Hash    string `json:"hash"`
}

type Stash struct {
	Hash    string `json:"hash"`
	Ref     string `json:"ref"`
	Message string `json:"message"`
}

func refs(repo string) ([]Ref, []Stash, error) {
	out, err := read(repo, "for-each-ref", "--format=%(refname)%00%(HEAD)%00%(upstream:track,nobracket)%00%(symref)%00%(objectname)",
		"refs/heads", "refs/remotes", "refs/tags")
	list, stashes := []Ref{}, []Stash{}
	if err != nil {
		return list, stashes, err
	}
	for _, line := range strings.Split(out, "\n") {
		f := strings.Split(line, "\x00")
		if len(f) != 5 || f[3] != "" { // skip origin/HEAD
			continue
		}
		r := Ref{Full: f[0], Current: f[1] == "*", Track: f[2], Hash: f[4]}
		for prefix, kind := range map[string]string{"refs/heads/": "local", "refs/remotes/": "remote", "refs/tags/": "tag"} {
			if name, ok := strings.CutPrefix(f[0], prefix); ok {
				r.Name, r.Kind = name, kind
			}
		}
		list = append(list, r)
	}
	out, err = read(repo, "stash", "list", "--format=%H%x00%gd%x00%gs")
	for _, line := range strings.Split(out, "\n") {
		if f := strings.SplitN(line, "\x00", 3); len(f) == 3 {
			stashes = append(stashes, Stash{f[0], f[1], f[2]})
		}
	}
	return list, stashes, err
}

// target accepts only a branch or tag Git itself lists, or a commit id.
func target(repo, full string) (Ref, error) {
	if hashRe.MatchString(full) {
		return Ref{Full: full, Name: full[:10], Kind: "commit"}, nil
	}
	list, _, err := refs(repo)
	if err != nil {
		return Ref{}, err
	}
	for _, r := range list {
		if r.Full == full {
			return r, nil
		}
	}
	return Ref{}, errors.New("that branch no longer exists, refresh")
}

func validName(repo, name string) error {
	if _, err := read(repo, "check-ref-format", "--branch", name); err != nil || strings.HasPrefix(name, "-") || strings.HasPrefix(name, "@") {
		return errors.New("that is not a valid branch name")
	}
	return nil
}

// restoreAt keeps a commit reachable before something could lose it.
func restoreAt(repo, commit string) (string, error) {
	ref := "refs/ghm-backup/" + strings.ReplaceAll(time.Now().Format("20060102-150405.000000"), ".", "-")
	_, err := gitIn(repo, 30*time.Second, "", "update-ref", ref, commit)
	return ref, err
}

func hasConflicts(repo string) bool {
	list, _ := changes(repo)
	return slices.ContainsFunc(list, func(c Change) bool { return c.Code == "U" })
}

// undoStoppedMerge cancels a merge that stopped without conflicts, for example because a
// hook rejected it. Leaving it would let "Continue" commit what the hook refused.
func undoStoppedMerge(repo string, cause error) error {
	if operation(repo) != "merge" {
		return cause
	}
	if _, err := gitIn(repo, time.Minute, "", "merge", "--abort"); err != nil {
		return cause
	}
	return fmt.Errorf("%w\nThe merge was cancelled.", cause)
}

var errConflicts = "Conflicts found. Resolve them, then Continue or Abort."

// branchOp performs one branch or stash action and returns a message.
func branchOp(repo, op, full, name string) (string, error) {
	run := func(args ...string) error {
		_, err := gitIn(repo, 10*time.Minute, "", args...)
		return err
	}
	var r Ref
	var err error
	switch op {
	case "checkout", "merge", "rebase", "rename", "delete", "delete-force", "create":
		if op == "create" && full == "" {
			full = "HEAD"
		}
		if full != "HEAD" {
			if r, err = target(repo, full); err != nil {
				return "", err
			}
		}
	}
	if op == "rename" || op == "delete" || op == "delete-force" {
		if r.Kind != "local" {
			return "", errors.New("only local branches can be changed here")
		}
	}
	if op == "checkout" || op == "rebase" {
		if err := keepsUntracked(repo, "HEAD", r.Full); err != nil {
			return "", err
		}
	}
	if op == "merge" {
		base, err := read(repo, "merge-base", "HEAD", r.Full)
		if err != nil {
			base = "HEAD"
		}
		if err := keepsUntracked(repo, strings.TrimSpace(base), r.Full); err != nil {
			return "", err
		}
	}
	switch op {
	case "checkout":
		switch r.Kind {
		case "local":
			err = run("switch", r.Name)
		case "remote":
			_, name, _ := strings.Cut(r.Name, "/")
			if refExists(repo, "refs/heads/"+name) {
				r.Name = name
				err = run("switch", name)
			} else {
				err = run("switch", "--track", r.Name)
				r.Name = name
			}
		default:
			err = run("switch", "--detach", r.Full)
		}
		return "Now on " + r.Name, err
	case "create":
		if err := validName(repo, name); err != nil {
			return "", err
		}
		args := []string{"switch", "--no-track", "-c", name}
		if full != "HEAD" {
			args = append(args, r.Full)
		}
		return "Now on " + name, run(args...)
	case "rename":
		if err := validName(repo, name); err != nil {
			return "", err
		}
		return "Branch renamed to " + name, run("branch", "-m", r.Name, name)
	case "delete":
		return "Deleted " + r.Name, run("branch", "-d", r.Name)
	case "delete-force":
		backup, err := restoreAt(repo, r.Full)
		if err != nil {
			return "", err
		}
		return "Deleted " + r.Name + ". Restore point: " + backup, run("branch", "-D", r.Name)
	case "merge", "rebase":
		if currentBranch(repo) == "" {
			return "", errors.New("switch to a branch first")
		}
		backup, err := restoreAt(repo, "HEAD")
		if err != nil {
			return "", err
		}
		// The short name gives a readable merge message, but only if it cannot mean something else.
		what := r.Full
		if full, e := read(repo, "rev-parse", "--symbolic-full-name", r.Name); e == nil && strings.TrimSpace(full) == r.Full {
			what = r.Name
		}
		if op == "merge" {
			err = run("merge", "--no-edit", "--no-autostash", what)
		} else {
			err = run("rebase", "--no-autostash", what)
		}
		if err != nil {
			if hasConflicts(repo) {
				return errConflicts + " Restore point: " + backup, nil
			}
			err = undoStoppedMerge(repo, err)
		}
		return "Done. Restore point: " + backup, err
	case "stash":
		if operation(repo) != "" {
			return "", errors.New("finish or abort the operation in progress first")
		}
		return "Changes put aside in a stash", run("stash", "push", "--include-untracked")
	case "stash-pop":
		_, stashes, err := refs(repo)
		if err != nil {
			return "", err
		}
		for _, s := range stashes {
			if s.Hash == full { // its position may have moved since the click
				if err := stashKeepsUntracked(repo, s.Hash); err != nil {
					return "", err
				}
				return "Stash restored", run("stash", "pop", s.Ref)
			}
		}
		return "", errors.New("that stash changed, refresh")
	case "publish":
		branch := currentBranch(repo)
		remote := publishRemote(repo, branch)
		if branch == "" || remote == "" {
			return "", errors.New("this branch has no remote to push to")
		}
		return "Published " + branch + " to " + remote, run("push", "--no-follow-tags", "-u", remote, "refs/heads/"+branch+":refs/heads/"+branch)
	case "track-pull":
		branch := currentBranch(repo)
		remote := publishRemote(repo, branch)
		if err := run("branch", "--set-upstream-to=refs/remotes/"+remote+"/"+branch); err != nil {
			return "", err
		}
		return "Linked to " + remote + "/" + branch + ". Press Pull to get its commits.", nil
	case "untrack":
		return "Link removed", run("branch", "--unset-upstream")
	case "continue":
		list, err := changes(repo)
		if err != nil {
			return "", err
		}
		for _, c := range list {
			if c.Code == "U" {
				return "", errors.New("resolve the conflicts first")
			}
		}
		switch current := operation(repo); current {
		case "merge":
			err = run("commit", "--no-edit", "--cleanup=strip")
		case "rebase", "cherry-pick", "revert":
			err = run(current, "--continue")
		default:
			return "", errors.New("nothing to continue")
		}
		if err != nil && hasConflicts(repo) {
			return errConflicts, nil
		}
		return "Continued", err
	case "unlock":
		out, err := read(repo, "rev-parse", "--git-path", "index.lock")
		if err != nil {
			return "", err
		}
		p := strings.TrimSpace(out)
		if !filepath.IsAbs(p) {
			p = filepath.Join(repo, p)
		}
		info, err := os.Stat(p)
		if err != nil {
			return "There is no lock file any more", nil
		}
		if age := time.Since(info.ModTime()); age < 10*time.Second {
			return "", fmt.Errorf("the lock is only %s seconds old, Git may still be working", strconv.Itoa(int(age.Seconds())))
		}
		return "Lock removed", os.Remove(p)
	}
	return "", errors.New("unknown action")
}
