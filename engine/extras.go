package main

// Saved copies, stashes, patches, history actions, conflicts and the other drawer extras.

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const backupPrefix = "refs/ghm-backup/"

/* ---------- warnings before committing ---------- */

var (
	riskyName    = regexp.MustCompile(`(?i)(^|/)(\.env(\.[^/]*)?|id_(rsa|dsa|ecdsa|ed25519)|credentials(\.json)?|secrets?\.(json|ya?ml|toml)|\.npmrc|\.pypirc|[^/]*\.(pem|pfx|p12|keystore|jks|key))$`)
	harmlessName = regexp.MustCompile(`(?i)\.(example|sample|template|dist|pub)$`)
	// hidden in reports, on top of secretText: whole key blocks (even cut off), headers and assignments
	keyBlock    = regexp.MustCompile(`(?s)-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(-----END [A-Z ]*PRIVATE KEY-----|$)`)
	authHeader  = regexp.MustCompile(`(?i)(authorization\s*:\s*)((bearer|basic|token)\s+)?\S+`)
	assignment  = regexp.MustCompile(`(?i)((password|passwd|pwd|token|secret|api[_-]?key|access[_-]?key)["']?\s*[=:]\s*)("[^"\n]*"|'[^'\n]*'|\S+)`)
	otherTokens = regexp.MustCompile(`\bglpat-[A-Za-z0-9_-]{20,}|\bxox[abprs]-[A-Za-z0-9-]{10,}|\bAIza[A-Za-z0-9_-]{35}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+`)
	secretText  = regexp.MustCompile(`-----BEGIN [A-Z ]*PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{36}|\bgithub_pat_[A-Za-z0-9_]{50,}|\bAKIA[0-9A-Z]{16}\b|\bsk_live_[A-Za-z0-9]{20,}`)
)

type Risk struct {
	Path string `json:"path"`
	Why  string `json:"why"`
}

// risks flags files that are usually committed by mistake.
func risks(repo string, files []string) []Risk {
	list := []Risk{}
	changed, err := changes(repo)
	if err != nil {
		return list
	}
	for _, c := range changed {
		if !slices.Contains(files, c.Path) || c.Code == "D" {
			continue
		}
		full, err := safePath(repo, c.Path)
		if err != nil {
			continue
		}
		info, err := os.Lstat(full)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		why := ""
		switch {
		case info.Size() > 50<<20:
			why = "very large file"
		case riskyName.MatchString(c.Path) && !harmlessName.MatchString(c.Path):
			why = "usually holds passwords or keys"
		case info.Size() <= 2<<20:
			if b, err := os.ReadFile(full); err == nil && secretText.Match(b) {
				why = "looks like it contains a key or token"
			}
		}
		if why != "" {
			list = append(list, Risk{c.Path, why})
		}
	}
	return list
}

/* ---------- saved copies ---------- */

type Saved struct {
	Ref    string   `json:"ref"`
	When   string   `json:"when"`
	Kind   string   `json:"kind"` // commit or files
	Title  string   `json:"title"`
	Files  []string `json:"files,omitempty"`
	Usable bool     `json:"usable"`
}

func savedTime(ref string) (time.Time, bool) {
	t, err := time.ParseInLocation("20060102-150405", strings.TrimPrefix(ref, backupPrefix)[:min(15, len(ref)-len(backupPrefix))], time.Local)
	return t, err == nil
}

func manifest(repo, ref string) ([]snap, error) {
	out, err := read(repo, "cat-file", "blob", ref+":manifest.json")
	if err != nil {
		return nil, errors.New("this copy was made by an older version and cannot be restored from here")
	}
	var list []snap
	return list, json.Unmarshal([]byte(out), &list)
}

func savedCopies(repo string, limit int) ([]Saved, error) {
	out, err := read(repo, "for-each-ref", "--sort=-refname", "--count="+strconv.Itoa(limit), "--format=%(refname)%00%(objecttype)%00%(subject)", backupPrefix)
	list := []Saved{}
	if err != nil {
		return list, err
	}
	for _, line := range strings.Split(out, "\n") {
		f := strings.Split(line, "\x00")
		if len(f) != 3 {
			continue
		}
		s := Saved{Ref: f[0], Kind: "commit", Title: f[2], Usable: true}
		if f[1] == "tag" {
			s.Title = "tag: " + f[2]
		}
		if t, ok := savedTime(f[0]); ok {
			s.When = t.Format(time.RFC3339)
		}
		if f[1] == "tree" {
			s.Kind, s.Title = "files", ""
			files, err := manifest(repo, f[0])
			s.Usable = err == nil
			for _, x := range files {
				s.Files = append(s.Files, x.Path)
			}
		}
		list = append(list, s)
	}
	return list, nil
}

func isSaved(repo, ref string) error {
	if !strings.HasPrefix(ref, backupPrefix) || !refExists(repo, ref) {
		return errors.New("that saved copy no longer exists, refresh")
	}
	return nil
}

func rev(repo, name string) string {
	out, _ := read(repo, "rev-parse", "--verify", "-q", name)
	return strings.TrimSpace(out)
}

// restoreSaved brings a copy back without losing anything: a commit becomes a new
// branch; files are written back after the current ones are saved too.
func restoreSaved(repo, ref string) (string, error) {
	if err := isSaved(repo, ref); err != nil {
		return "", err
	}
	kind, err := read(repo, "cat-file", "-t", ref)
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(kind) == "tag" {
		body, err := read(repo, "cat-file", "tag", ref)
		if err != nil {
			return "", err
		}
		_, rest, ok := strings.Cut(body, "\ntag ")
		name, _, _ := strings.Cut(rest, "\n")
		if !ok || name == "" || strings.HasPrefix(name, "-") {
			return "", errors.New("that saved copy no longer exists, refresh")
		}
		if refExists(repo, "refs/tags/"+name) {
			return "", errors.New("a tag with that name already exists")
		}
		_, err = gitIn(repo, time.Minute, "", "update-ref", "refs/tags/"+name, rev(repo, ref))
		return "Tag " + name + " created", err
	}
	if strings.TrimSpace(kind) == "commit" {
		// a deleted stash goes back into the stash list
		info, err := read(repo, "log", "-1", "--no-show-signature", "--format=%P%x00%s", ref, "--")
		if err != nil {
			return "", err
		}
		parents, subject, _ := strings.Cut(strings.TrimSpace(info), "\x00")
		if len(strings.Fields(parents)) > 1 && (strings.HasPrefix(subject, "On ") || strings.HasPrefix(subject, "WIP on ")) {
			if _, err := gitIn(repo, time.Minute, "", "stash", "store", "-m", subject, rev(repo, ref)); err != nil {
				return "", err
			}
			return "The stash is back in the list", nil
		}
		name := "restored-" + strings.TrimPrefix(ref, backupPrefix)
		if _, err := gitIn(repo, time.Minute, "", "branch", "--no-track", name, ref); err != nil {
			return "", err
		}
		return "Created the branch " + name, nil
	}
	if operation(repo) != "" {
		return "", errors.New("finish or abort the operation in progress first")
	}
	files, err := manifest(repo, ref)
	if err != nil {
		return "", err
	}
	paths := make([]string, len(files))
	for i, f := range files {
		paths[i] = f.Path
	}
	before, err := snapshot(repo, paths)
	if err != nil {
		return "", err
	}
	current, err := keep(repo, before)
	if err != nil {
		return "", err
	}
	back := putBack(repo, files)
	now, err := snapshot(repo, paths)
	if err == nil {
		remember(repo, undoRecord{Kind: "restore", Detail: describeFiles(paths), Branch: currentBranch(repo), After: headOf(repo), Files: before, Now: now, Keep: current})
	}
	if back != nil {
		return "", fmt.Errorf("restore stopped. The previous files are saved in %s: %w", current, back)
	}
	return "Files restored. The previous ones are saved too", nil
}

func deleteSaved(repo, ref string) (string, error) {
	if ref == "" { // everything older than a month
		list, err := savedCopies(repo, 0) // all of them
		if err != nil {
			return "", err
		}
		n := 0
		for _, s := range list {
			if t, ok := savedTime(s.Ref); ok && time.Since(t) > 30*24*time.Hour {
				if _, err := gitIn(repo, time.Minute, "", "update-ref", "-d", s.Ref); err != nil {
					return "", err
				}
				n++
			}
		}
		return fmt.Sprintf("Deleted %d old copies", n), nil
	}
	if err := isSaved(repo, ref); err != nil {
		return "", err
	}
	_, err := gitIn(repo, time.Minute, "", "update-ref", "-d", ref)
	return "Saved copy deleted", err
}

func showSaved(repo, ref string) (string, error) {
	if err := isSaved(repo, ref); err != nil {
		return "", err
	}
	if kind, _ := read(repo, "cat-file", "-t", ref); strings.TrimSpace(kind) != "tree" {
		out, err := read(repo, "log", "-30", "--stat", "--no-show-signature", ref, "--")
		return clip(out), err
	}
	files, err := manifest(repo, ref)
	if err != nil {
		return "", err
	}
	var b strings.Builder
	for _, f := range files {
		b.WriteString("diff " + f.Path + "\n")
		if f.Work.Blob == "" {
			b.WriteString("[the file was absent]\n")
			continue
		}
		out, err := read(repo, "cat-file", "blob", f.Work.Blob)
		if err != nil {
			return "", err
		}
		if strings.ContainsRune(out, 0) {
			out = "[binary file]"
		}
		b.WriteString("+" + strings.ReplaceAll(strings.TrimSuffix(out, "\n"), "\n", "\n+") + "\n")
		if b.Len() > diffLimit {
			break
		}
	}
	return clip(b.String()), nil
}

/* ---------- stashes ---------- */

func findStash(repo, hash string) (Stash, error) {
	_, stashes, err := refs(repo)
	if err != nil {
		return Stash{}, err
	}
	for _, s := range stashes {
		if s.Hash == hash {
			return s, nil
		}
	}
	return Stash{}, errors.New("that stash changed, refresh")
}

func showStash(repo, hash string) (string, error) {
	s, err := findStash(repo, hash)
	if err != nil {
		return "", err
	}
	out, err := read(repo, "stash", "show", "-p", "--include-untracked", "--no-color", "--no-ext-diff", "--no-textconv", s.Ref)
	if err != nil { // older Git has no --include-untracked here
		out, err = read(repo, "stash", "show", "-p", "--no-color", "--no-ext-diff", "--no-textconv", s.Ref)
	}
	return clip(out), err
}

/* ---------- patch export ---------- */

// diffExit runs git diff --no-index, where exit code 1 only means "different".
func diffExit(repo string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	c := exec.CommandContext(ctx, "git", append([]string{"-C", repo, "-c", "core.quotepath=false"}, args...)...)
	var out, errOut bytes.Buffer
	c.Stdout, c.Stderr = &out, &errOut
	hide(c)
	err := c.Run()
	var exit *exec.ExitError
	if errors.As(err, &exit) && exit.ExitCode() == 1 && out.Len() > 0 {
		err = nil
	}
	if err != nil {
		return "", errors.New(strings.TrimSpace(errOut.String() + " " + err.Error()))
	}
	return out.String(), nil
}

// exportPatch makes a .patch from one commit, or from the chosen uncommitted files.
func exportPatch(repo, hash string, files []string) (string, error) {
	if hash != "" {
		info, err := commitInfo(repo, hash)
		if err != nil {
			return "", err
		}
		if parents, _ := read(repo, "rev-list", "--parents", "-n", "1", info.Hash); len(strings.Fields(parents)) > 2 {
			return "", errors.New("a merge commit cannot be exported as one patch")
		}
		return read(repo, "format-patch", "-1", "--stdout", "--binary", "--no-signature", "--no-ext-diff", "--no-textconv", info.Hash)
	}
	list, err := changes(repo)
	if err != nil {
		return "", err
	}
	var tracked []string
	var patch strings.Builder
	chosen := 0
	options := []string{"--binary", "--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/"}
	var untracked []string
	for _, c := range list {
		if !slices.Contains(files, c.Path) {
			continue
		}
		if c.Code == "U" {
			return "", errors.New("resolve the conflicts first")
		}
		chosen++
		if c.Code == "?" {
			untracked = append(untracked, c.Path)
			continue
		}
		tracked = append(tracked, c.Path)
		if c.Orig != "" {
			tracked = append(tracked, c.Orig)
		}
	}
	if chosen == 0 || chosen != len(files) {
		return "", errors.New("the files changed in the meantime, refresh and try again")
	}
	if len(tracked) > 0 {
		base := "HEAD"
		if headOf(repo) == "" {
			base = "--cached"
		}
		args := append(append([]string{"diff", "-M"}, options...), base, "--")
		out, err := read(repo, append(args, tracked...)...)
		if err != nil {
			return "", err
		}
		patch.WriteString(out)
	}
	for _, p := range untracked {
		if _, err := safePath(repo, p); err != nil {
			return "", err
		}
		args := append(append([]string{"diff", "--no-index"}, options...), "--", "/dev/null", p)
		out, err := diffExit(repo, args...)
		if err != nil {
			return "", err
		}
		patch.WriteString(out)
	}
	if patch.Len() > 5<<20 {
		return "", errors.New("the patch is too large (5 MB at most)")
	}
	return patch.String(), nil
}

func encode(s string) string { return base64.StdEncoding.EncodeToString([]byte(s)) }

/* ---------- history actions ---------- */

// pickCommit applies (cherry-pick) or reverses (revert) one commit on the current branch.
func pickCommit(repo, op, hash string) (string, error) {
	if !hashRe.MatchString(hash) {
		return "", errors.New("unknown commit")
	}
	if operation(repo) != "" || currentBranch(repo) == "" {
		return "", errors.New("switch to a branch first, with no operation in progress")
	}
	parents, err := read(repo, "rev-list", "--parents", "-n", "1", hash)
	if err != nil {
		return "", err
	}
	if len(strings.Fields(parents)) > 2 {
		return "", errors.New("this is a merge commit, use a terminal for it")
	}
	// cherry-pick writes what the commit wrote; revert writes what was there before it
	if len(strings.Fields(parents)) == 2 {
		from, to := hash+"^", hash
		if op == "revert" {
			from, to = to, from
		}
		if err := keepsUntracked(repo, from, to); err != nil {
			return "", err
		}
	}
	before := headOf(repo)
	backup, err := restoreAt(repo, "HEAD")
	if err != nil {
		return "", err
	}
	args := []string{op, hash}
	if op == "revert" {
		args = []string{op, "--no-edit", hash}
	}
	if _, err := gitIn(repo, 5*time.Minute, "", args...); err != nil {
		if hasConflicts(repo) {
			forgetUndo(repo)
			return errConflicts + " Restore point: " + backup, nil
		}
		if operation(repo) != "" { // nothing to apply, or a hook refused it
			gitIn(repo, time.Minute, "", op, "--abort")
		}
		return "", err
	}
	title, _ := read(repo, "log", "-1", "--format=%s", hash)
	remember(repo, undoRecord{Kind: op, Detail: strings.TrimSpace(title), Branch: currentBranch(repo), Before: before, After: headOf(repo), Created: true})
	return "Done. Restore point: " + backup, nil
}

// resetTo moves the current branch. "soft" keeps every change staged; "keep" also
// updates the files but never loses uncommitted work. There is no hard reset.
func resetTo(repo, hash, mode string) (string, error) {
	if !hashRe.MatchString(hash) || (mode != "soft" && mode != "keep") {
		return "", errors.New("unknown action")
	}
	branch, before := currentBranch(repo), headOf(repo)
	if operation(repo) != "" || branch == "" {
		return "", errors.New("switch to a branch first, with no operation in progress")
	}
	if mode == "keep" {
		if _, e := read(repo, "diff", "--cached", "--quiet"); e != nil {
			return "", errors.New("you have staged changes. Commit them or use the soft reset")
		}
		if err := nothingOverwritten(repo, before, hash); err != nil {
			return "", err
		}
	}
	backup, err := restoreAt(repo, "HEAD")
	if err != nil {
		return "", err
	}
	if _, err := gitIn(repo, 5*time.Minute, "", "reset", "--"+mode, hash); err != nil {
		return "", err
	}
	remember(repo, undoRecord{Kind: "reset", Detail: hash[:10], Branch: branch, Before: before, After: headOf(repo), Name: mode})
	return "Branch moved. Restore point: " + backup, nil
}

func createTag(repo, hash, name string) (string, error) {
	if !hashRe.MatchString(hash) {
		return "", errors.New("unknown commit")
	}
	if _, err := read(repo, "check-ref-format", "refs/tags/"+name); err != nil || strings.HasPrefix(name, "-") {
		return "", errors.New("that is not a valid tag name")
	}
	if _, err := gitIn(repo, time.Minute, "", "tag", name, hash); err != nil {
		return "", err
	}
	remember(repo, undoRecord{Kind: "tag", Detail: name, Branch: currentBranch(repo), After: headOf(repo), Name: name, Hash: hash})
	return "Tag " + name + " created", nil
}

func tagAction(repo, op, full string) (string, error) {
	r, err := target(repo, full)
	if err != nil || r.Kind != "tag" {
		return "", errors.New("that tag no longer exists, refresh")
	}
	if op == "tag-delete" {
		backup, err := restoreAt(repo, r.Full)
		if err != nil {
			return "", err
		}
		_, err = gitIn(repo, time.Minute, "", "tag", "-d", r.Name)
		return "Deleted the tag " + r.Name + ". Restore point: " + backup, err
	}
	remote := publishRemote(repo, currentBranch(repo))
	if remote == "" {
		return "", errors.New("this project has no remote to push to")
	}
	_, err = gitIn(repo, 10*time.Minute, "", "push", remote, r.Full+":"+r.Full)
	return "Pushed the tag " + r.Name + " to " + remote, err
}

// splitRemote turns refs/remotes/<remote>/<branch> into its two parts.
func splitRemote(repo, full string) (remote, branch string, err error) {
	r, err := target(repo, full)
	if err == nil && r.Kind == "remote" {
		for key := range repoSettings(repo).all {
			name, ok := strings.CutPrefix(key, "remote.")
			if name, ok2 := strings.CutSuffix(name, ".url"); ok && ok2 && strings.HasPrefix(r.Name, name+"/") && len(name) > len(remote) {
				remote, branch = name, r.Name[len(name)+1:]
			}
		}
	}
	if remote == "" || branch == "" {
		return "", "", errors.New("that branch no longer exists, refresh")
	}
	return remote, branch, nil
}

func isMain(name string) bool {
	return slices.Contains([]string{"main", "master", "develop", "gh-pages"}, name)
}

// deleteRemote removes a branch on the server, only if it is still where we last saw it.
func deleteRemote(repo, full, shown string) (string, error) {
	remote, branch, err := splitRemote(repo, full)
	if err != nil {
		return "", err
	}
	head, _ := read(repo, "symbolic-ref", "-q", "refs/remotes/"+remote+"/HEAD")
	if isMain(branch) || strings.TrimSpace(head) == full {
		return "", errors.New("the main branch is not deleted from here")
	}
	seen := rev(repo, full)
	if shown == "" || seen != shown {
		return "", errors.New("that branch moved since you saw it, refresh and look again")
	}
	backup, err := restoreAt(repo, full)
	if err != nil {
		return "", err
	}
	_, err = gitIn(repo, 10*time.Minute, "", "push", "--force-with-lease=refs/heads/"+branch+":"+seen, remote, ":refs/heads/"+branch)
	return "Deleted " + branch + " on " + remote + ". Restore point: " + backup, err
}

// mergedBranches lists local branches whose commits are all in the current branch.
func mergedBranches(repo string) ([]string, error) {
	out, err := read(repo, "for-each-ref", "--merged=HEAD", "--format=%(refname:short)%00%(HEAD)%00%(worktreepath)", "refs/heads")
	list := []string{}
	for _, line := range strings.Split(out, "\n") {
		if f := strings.Split(line, "\x00"); len(f) == 3 && f[1] != "*" && f[2] == "" && !isMain(f[0]) {
			list = append(list, f[0])
		}
	}
	return list, err
}

func deleteMerged(repo string, names []string) (string, error) {
	merged, err := mergedBranches(repo)
	if err != nil {
		return "", err
	}
	for _, n := range names {
		if !slices.Contains(merged, n) {
			return "", errors.New("the branches changed, refresh and try again")
		}
	}
	for _, n := range names {
		if _, err := read(repo, "merge-base", "--is-ancestor", "refs/heads/"+n, "HEAD"); err != nil {
			return "", errors.New("the branches changed, refresh and try again")
		}
	}
	for _, n := range names {
		// -D because every branch was just checked to be inside the current one
		if _, err := gitIn(repo, time.Minute, "", "branch", "-D", n); err != nil {
			return "", err
		}
	}
	return fmt.Sprintf("Deleted %d merged branches", len(names)), nil
}

/* ---------- search ---------- */

type Found struct {
	Hash    string `json:"hash"`
	Author  string `json:"author"`
	Date    string `json:"date"`
	Subject string `json:"subject"`
}

// search looks through all history for a message, an author or a file path.
func search(repo, by, text string) ([]Found, error) {
	text = strings.TrimSpace(text)
	list := []Found{}
	if text == "" || len(text) > 200 {
		return list, errors.New("type something to search for")
	}
	args := []string{"log", "--branches", "--tags", "--remotes", "-n", "200", "--no-show-signature", "--pretty=format:%H%x00%an%x00%aI%x00%s"}
	switch by {
	case "message":
		args = append(args, "-i", "--fixed-strings", "--grep="+text, "--")
	case "author":
		args = append(args, "-i", "--fixed-strings", "--author="+text, "--")
	case "file":
		args = append(args, "--", strings.ReplaceAll(text, `\`, "/"))
	default:
		return list, errors.New("unknown action")
	}
	out, err := read(repo, args...)
	for _, line := range strings.Split(out, "\n") {
		if f := strings.Split(line, "\x00"); len(f) == 4 {
			list = append(list, Found{f[0], f[1], f[2], f[3]})
		}
	}
	return list, err
}

/* ---------- conflicts ---------- */

var markerRe = regexp.MustCompile(`(?m)^(<{7}|>{7})( |\r?$)`)

// maxConflictText is the largest file the conflict screen reads or writes as text.
const maxConflictText = 2 << 20

// ConflictFile is a conflicted file as the screen needs it: its text with the markers,
// and which sides still have the file (a side that deleted it leaves no markers).
type ConflictFile struct {
	Text   string `json:"text"`
	Binary bool   `json:"binary"`
	Large  bool   `json:"large"`
	Ours   bool   `json:"ours"`
	Theirs bool   `json:"theirs"`
}

func readConflict(repo, path string) (ConflictFile, error) {
	var c ConflictFile
	list, err := changes(repo)
	if err != nil {
		return c, err
	}
	if !slices.ContainsFunc(list, func(x Change) bool { return x.Path == path && x.Code == "U" }) {
		return c, errors.New("that file is no longer in conflict, refresh")
	}
	full, err := safePath(repo, path)
	if err != nil {
		return c, err
	}
	stages, err := read(repo, "ls-files", "-u", "-z", "--", path)
	if err != nil {
		return c, err
	}
	for _, rec := range strings.Split(stages, "\x00") {
		meta, name, ok := strings.Cut(rec, "\t")
		if f := strings.Fields(meta); ok && name == path && len(f) == 3 {
			c.Ours = c.Ours || f[2] == "2"
			c.Theirs = c.Theirs || f[2] == "3"
		}
	}
	info, err := os.Lstat(full)
	if err != nil || !info.Mode().IsRegular() {
		return c, nil // the file is gone or is not a plain file: only whole-file choices make sense
	}
	if info.Size() > maxConflictText {
		c.Large = true
		return c, nil
	}
	b, err := os.ReadFile(full)
	if err != nil {
		return c, err
	}
	if bytes.IndexByte(b, 0) >= 0 || !utf8.Valid(b) {
		c.Binary = true
		return c, nil
	}
	c.Text = string(b)
	return c, nil
}

// resolveText writes the result the user made on the screen, after saving what the file held.
func resolveText(repo, path, full, body string, confirmed, existed bool) (string, error) {
	if len(body) > maxConflictText {
		return "", errors.New("the file is too big to solve here, use a terminal")
	}
	if !confirmed && markerRe.MatchString(body) {
		return "", errors.New("the result still has conflict markers")
	}
	backup := ""
	mode := os.FileMode(0o644)
	if existed {
		if info, err := os.Lstat(full); err == nil {
			if !info.Mode().IsRegular() {
				return "", errors.New(path + " cannot be handled here, use a terminal")
			}
			mode = info.Mode().Perm()
		}
		sha, err := gitIn(repo, time.Minute, "", "hash-object", "-w", "--no-filters", "--", path)
		if err != nil {
			return "", err
		}
		if backup, err = keep(repo, []snap{{Path: path, Only: true, Work: fileState{"100644", strings.TrimSpace(sha)}}}); err != nil {
			return "", err
		}
	}
	if err := os.WriteFile(full, []byte(body), mode); err != nil {
		return "", err
	}
	if _, err := gitIn(repo, time.Minute, "", "add", "-A", "--", path); err != nil {
		return "", err
	}
	msg := "Solved " + path
	if backup != "" {
		msg += ". A copy is saved in " + backup
	}
	return msg, nil
}

// resolve settles one conflicted file. "mine" is the user's own work: during a
// rebase Git calls that side "theirs".
func resolve(repo, path, how string, confirmed bool, body string) (string, error) {
	list, err := changes(repo)
	if err != nil {
		return "", err
	}
	if !slices.ContainsFunc(list, func(c Change) bool { return c.Path == path && c.Code == "U" }) {
		return "", errors.New("that file is no longer in conflict, refresh")
	}
	full, err := safePath(repo, path)
	if err != nil {
		return "", err
	}
	current, readErr := os.ReadFile(full)
	if how == "mark" {
		if readErr == nil && !confirmed && markerRe.Match(current) {
			return "", errors.New("the file still has conflict markers")
		}
		_, err = gitIn(repo, time.Minute, "", "add", "-A", "--", path)
		return "Marked as solved", err
	}
	if how == "text" {
		return resolveText(repo, path, full, body, confirmed, readErr == nil)
	}
	if how != "mine" && how != "other" {
		return "", errors.New("unknown action")
	}
	stage := "2" // git's "ours"
	// during a rebase, and after restoring a stash, the user's work is Git's "theirs"
	op := operation(repo)
	if (how == "mine") == (op == "rebase" || op == "") {
		stage = "3"
	}
	stages, err := read(repo, "ls-files", "-u", "-z", "--", path)
	if err != nil {
		return "", err
	}
	exists := false
	for _, rec := range strings.Split(stages, "\x00") {
		meta, name, ok := strings.Cut(rec, "\t")
		if f := strings.Fields(meta); ok && name == path && len(f) == 3 && f[2] == stage {
			if f[0] == "160000" {
				return "", errors.New("submodule conflicts need a terminal")
			}
			exists = true
		}
	}
	backup := ""
	if readErr == nil { // the file may hold hand-made edits
		sha, err := gitIn(repo, time.Minute, "", "hash-object", "-w", "--no-filters", "--", path)
		if err != nil {
			return "", err
		}
		if backup, err = keep(repo, []snap{{Path: path, Only: true, Work: fileState{"100644", strings.TrimSpace(sha)}}}); err != nil {
			return "", err
		}
	}
	if !exists { // that side deleted the file
		_, err = gitIn(repo, time.Minute, "", "rm", "-f", "-q", "--", path)
	} else {
		flag := "--ours"
		if stage == "3" {
			flag = "--theirs"
		}
		if _, err = gitIn(repo, time.Minute, "", "checkout", flag, "--", path); err == nil {
			_, err = gitIn(repo, time.Minute, "", "add", "-A", "--", path)
		}
	}
	msg := "Solved " + path
	if backup != "" {
		msg += ". A copy is saved in " + backup
	}
	return msg, err
}

/* ---------- .gitignore ---------- */

func ignoreFile(repo, path string) (string, error) {
	list, err := changes(repo)
	if err != nil {
		return "", err
	}
	if !slices.ContainsFunc(list, func(c Change) bool { return c.Path == path && c.Code == "?" }) {
		return "", errors.New("only new files can be ignored")
	}
	if _, err := safePath(repo, path); err != nil {
		return "", err
	}
	before, err := snapshot(repo, []string{".gitignore"})
	if err != nil {
		return "", err
	}
	backup, err := keep(repo, before)
	if err != nil {
		return "", err
	}
	line := "/" + strings.NewReplacer(`\`, `\\`, "*", `\*`, "?", `\?`, "[", `\[`).Replace(path)
	if strings.HasSuffix(line, " ") {
		line = strings.TrimSuffix(line, " ") + `\ `
	}
	file := filepath.Join(repo, ".gitignore")
	if info, err := os.Lstat(file); err == nil && !info.Mode().IsRegular() {
		return "", errors.New(".gitignore is not a normal file, edit it yourself")
	}
	old, err := os.ReadFile(file)
	if err != nil && !os.IsNotExist(err) {
		return "", err
	}
	eol := "\n"
	if bytes.Contains(old, []byte("\r\n")) {
		eol = "\r\n"
	}
	if len(old) > 0 && old[len(old)-1] != '\n' {
		old = append(old, eol...)
	}
	if err := os.WriteFile(file, append(old, line+eol...), 0o644); err != nil {
		return "", err
	}
	if now, err := snapshot(repo, []string{".gitignore"}); err == nil {
		remember(repo, undoRecord{Kind: "ignore", Detail: path, Branch: currentBranch(repo), After: headOf(repo), Files: before, Now: now, Keep: backup})
	}
	return "Added to .gitignore", nil
}

/* ---------- problem report ---------- */

// redact hides what looks like a secret. It is a best effort, not a guarantee.
func redact(s string) string {
	s = keyBlock.ReplaceAllString(scrub(s), "[hidden]")
	s = authHeader.ReplaceAllString(s, "${1}[hidden]")
	s = secretText.ReplaceAllString(s, "[hidden]")
	s = otherTokens.ReplaceAllString(s, "[hidden]")
	return assignment.ReplaceAllString(s, "${1}[hidden]")
}

// report is text the user can paste into a bug report. Secrets and the home folder are hidden.
func report(repo, problem string) string {
	gitVersion, _ := git("--version")
	status, _ := read(repo, "status", "--short", "--branch")
	lines := strings.Split(strings.TrimSpace(status), "\n")
	if len(lines) > 30 {
		lines = append(lines[:30], "…")
	}
	out := redact(shellFor(repo).since(0)["text"].(string)) // before cutting it
	if len(out) > 4000 {
		out = out[len(out)-4000:]
	}
	text := fmt.Sprintf("GitHub Account Manager %s (%s/%s)\n%s\nOperation: %s\n\n--- Problem ---\n%s\n\n--- Status ---\n%s\n\n--- Recent console ---\n%s\n",
		version, runtime.GOOS, runtime.GOARCH, gitVersion, orDefault(operation(repo), "none"), clip(redact(problem)), strings.Join(lines, "\n"), strings.ToValidUTF8(out, "?"))
	text = redact(text)
	if home, err := os.UserHomeDir(); err == nil && len(home) > 3 {
		text = strings.ReplaceAll(strings.ReplaceAll(text, home, "~"), filepath.ToSlash(home), "~")
	}
	return text
}

/* ---------- requests ---------- */

// query answers questions that change nothing.
func query(repo string, q gitRequest) (map[string]any, error) {
	var res map[string]any
	var err error
	switch q.Op {
	case "saved":
		var list []Saved
		list, err = savedCopies(repo, 100)
		res = map[string]any{"saved": list}
	case "saved-show":
		var d string
		d, err = showSaved(repo, q.Ref)
		res = map[string]any{"diff": d}
	case "stash-show":
		var d string
		d, err = showStash(repo, q.Hash)
		res = map[string]any{"diff": d}
	case "export":
		var p string
		p, err = exportPatch(repo, q.Hash, q.Files)
		res = map[string]any{"patch": encode(p)}
	case "merged":
		var list []string
		list, err = mergedBranches(repo)
		res = map[string]any{"branches": list}
	case "search":
		var list []Found
		list, err = search(repo, q.Mode, q.Name)
		res = map[string]any{"found": list}
	case "conflict":
		var c ConflictFile
		c, err = readConflict(repo, q.File)
		res = map[string]any{"conflict": c}
	case "report":
		res = map[string]any{"report": report(repo, q.Body)}
	case "pulls":
		res = pullList(repo)
	case "pulse":
		res, err = pulse(repo)
	case "activity":
		res = map[string]any{"activity": activityList(repo)}
	case "activity-output":
		var text string
		text, err = activityOutputOf(repo, q.Entry)
		res = map[string]any{"output": text}
	case "activity-log":
		res = map[string]any{"text": activityText(repo)}
	case "activity-stop":
		err = activityStop(repo, q.Entry)
		res = map[string]any{}
	case "activity-clear":
		activityClear(repo)
		res = map[string]any{}
	case "file-text":
		var f FileText
		f, err = fileText(repo, q.Hash, q.File)
		res = map[string]any{"file": f}
	case "blame":
		var list []BlameLine
		var cut bool
		list, cut, err = blame(repo, q.Hash, q.File)
		res = map[string]any{"blame": list, "cut": cut}
	case "file-log":
		var list []FileCommit
		list, err = fileLog(repo, q.Hash, q.File)
		res = map[string]any{"log": list}
	default:
		err = errors.New("unknown action")
	}
	return res, err
}

// change performs one of the extra actions. The caller holds the repository lock.
func change(repo string, q gitRequest) (string, error) {
	switch q.Op {
	case "stage", "unstage":
		return stagePaths(repo, q.Op == "stage", q.Files)
	case "stage-lines", "unstage-lines":
		return stageLines(repo, q.File, q.Body, q.Lines, q.Op == "stage-lines")
	case "revert-lines":
		return revertLines(repo, q.File, q.Body, q.Lines)
	case "saved-restore":
		return restoreSaved(repo, q.Ref)
	case "saved-delete":
		return deleteSaved(repo, q.Ref)
	case "stash-save":
		before, _ := read(repo, "rev-parse", "--verify", "-q", "refs/stash")
		if operation(repo) != "" {
			return "", errors.New("finish or abort the operation in progress first")
		}
		args := []string{"stash", "push", "--include-untracked"}
		if name := strings.TrimSpace(q.Name); name != "" {
			args = append(args, "-m", name)
		}
		if _, err := gitIn(repo, 5*time.Minute, "", args...); err != nil {
			return "", err
		}
		after, _ := read(repo, "rev-parse", "--verify", "-q", "refs/stash")
		if after == before {
			return "There was nothing to stash", nil
		}
		remember(repo, undoRecord{Kind: "stash", Branch: currentBranch(repo), After: headOf(repo), Hash: strings.TrimSpace(after)})
		return "Changes put aside in a stash", nil
	case "stash-drop":
		s, err := findStash(repo, q.Hash)
		if err != nil {
			return "", err
		}
		backup, err := restoreAt(repo, s.Hash)
		if err != nil {
			return "", err
		}
		forgetUndo(repo)
		_, err = gitIn(repo, time.Minute, "", "stash", "drop", s.Ref)
		return "Stash deleted. Restore point: " + backup, err
	case "cherry-pick", "revert":
		return pickCommit(repo, q.Op, q.Hash)
	case "reset":
		return resetTo(repo, q.Hash, q.Mode)
	case "tag":
		return createTag(repo, q.Hash, strings.TrimSpace(q.Name))
	case "tag-delete", "tag-push":
		return tagAction(repo, q.Op, q.Ref)
	case "delete-remote":
		return deleteRemote(repo, q.Ref, q.Hash)
	case "delete-merged":
		forgetUndo(repo)
		return deleteMerged(repo, q.Files)
	case "resolve":
		forgetUndo(repo)
		return resolve(repo, q.File, q.Mode, q.Confirmed, q.Body)
	case "ignore":
		return ignoreFile(repo, q.File)
	}
	return "", errors.New("unknown action")
}
