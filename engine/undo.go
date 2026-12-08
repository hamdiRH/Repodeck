package main

// Discard, patch and "undo last action". Anything that overwrites files first saves
// their exact content in the repository, under refs/ghm-backup/.

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
)

type fileState struct {
	Mode string `json:"mode,omitempty"`
	Blob string `json:"blob,omitempty"` // empty: the file is absent
}

type snap struct {
	Path   string    `json:"path"`
	Intent bool      `json:"intent,omitempty"` // "git add -N"
	Only   bool      `json:"only,omitempty"`   // the folder file only, the index was not saved
	Work   fileState `json:"work"`
	Index  fileState `json:"index"`
}

// undoRecord remembers the last action that can be taken back. There is only one.
type undoRecord struct {
	ID      string `json:"id"`
	Kind    string `json:"kind"`
	Detail  string `json:"detail"`
	Branch  string `json:"branch"` // after the action
	After   string `json:"after"`
	Before  string `json:"before"`
	Prev    string `json:"prev,omitempty"` // branch before the action
	Name    string `json:"name,omitempty"`
	NewName string `json:"newName,omitempty"`
	Hash    string `json:"hash,omitempty"`
	Remote  string `json:"remote,omitempty"`
	Merge   string `json:"merge,omitempty"`
	Created bool   `json:"created,omitempty"` // the action made new commits
	Keep    string `json:"keep,omitempty"`    // where the saved files are
	Files   []snap `json:"files,omitempty"`   // before the action
	Now     []snap `json:"now,omitempty"`     // right after it
}

func headOf(repo string) string {
	h, err := read(repo, "rev-parse", "--verify", "-q", "HEAD")
	if err != nil {
		return ""
	}
	return strings.TrimSpace(h)
}

func gitFile(repo, name string) (string, error) {
	dir := gitDir(repo)
	if dir == "" {
		return "", errors.New("this folder is no longer a Git repository")
	}
	return filepath.Join(dir, name), nil
}

func lastUndo(repo string) *undoRecord {
	p, err := gitFile(repo, "ghm-undo.json")
	if err != nil {
		return nil
	}
	b, err := os.ReadFile(p)
	var u undoRecord
	if err != nil || json.Unmarshal(b, &u) != nil || u.Kind == "" {
		return nil
	}
	return &u
}

func forgetUndo(repo string) {
	if p, err := gitFile(repo, "ghm-undo.json"); err == nil {
		os.Remove(p)
	}
}

func remember(repo string, u undoRecord) {
	forgetUndo(repo) // never leave an older action to be undone instead
	u.ID = strconv.FormatInt(time.Now().UnixNano(), 36)
	store(repo, u)
}

func store(repo string, u undoRecord) {
	p, err := gitFile(repo, "ghm-undo.json")
	if b, e := json.Marshal(u); err == nil && e == nil {
		os.WriteFile(p, b, 0o600)
	}
}

// safePath refuses anything that could reach outside the working files.
func safePath(repo, path string) (string, error) {
	local := filepath.FromSlash(strings.TrimSuffix(path, "/"))
	if !filepath.IsLocal(local) || strings.ContainsAny(path, "\n\r\x00") || strings.HasSuffix(path, "/") {
		return "", fmt.Errorf("%s cannot be handled here, use a terminal", path)
	}
	parts := strings.Split(local, string(filepath.Separator))
	dir := repo
	for i, part := range parts {
		if strings.EqualFold(part, ".git") {
			return "", fmt.Errorf("%s cannot be handled here, use a terminal", path)
		}
		dir = filepath.Join(dir, part)
		if info, err := os.Lstat(dir); err == nil && i < len(parts)-1 && !info.IsDir() {
			return "", fmt.Errorf("%s cannot be handled here, use a terminal", path)
		}
	}
	return dir, nil
}

// entries reads "mode ... sha ...<tab>path" records into a map.
func entries(out string, shaField int) map[string]fileState {
	m := map[string]fileState{}
	for _, rec := range strings.Split(out, "\x00") {
		meta, path, ok := strings.Cut(rec, "\t")
		f := strings.Fields(meta)
		if ok && len(f) > shaField {
			m[path] = fileState{f[0], f[shaField]}
		}
	}
	return m
}

// snapshot stores the current content of the files, in the folder and in the index.
func snapshot(repo string, paths []string) ([]snap, error) {
	out, err := read(repo, "ls-files", "-s", "-z")
	if err != nil {
		return nil, err
	}
	index := entries(out, 1)
	added, err := read(repo, "diff", "--name-only", "-z", "--no-renames", "--diff-filter=A")
	if err != nil {
		return nil, err
	}
	intent := strings.Split(added, "\x00")
	list := []snap{}
	var regular []int
	var names strings.Builder
	for _, path := range paths {
		full, err := safePath(repo, path)
		if err != nil {
			return nil, err
		}
		s := snap{Path: path, Index: index[path], Intent: slices.Contains(intent, path)}
		info, err := os.Lstat(full)
		switch {
		case err != nil: // absent
		case info.Mode()&os.ModeSymlink != 0:
			to, err := os.Readlink(full)
			if err != nil {
				return nil, err
			}
			sha, err := gitIn(repo, time.Minute, to, "hash-object", "-w", "--stdin")
			if err != nil {
				return nil, err
			}
			s.Work = fileState{"120000", strings.TrimSpace(sha)}
		case info.Mode().IsRegular():
			s.Work.Mode = "100644"
			if info.Mode()&0o111 != 0 {
				s.Work.Mode = "100755"
			}
			regular = append(regular, len(list))
			names.WriteString(path + "\n")
		default:
			return nil, fmt.Errorf("%s cannot be handled here, use a terminal", path)
		}
		list = append(list, s)
	}
	if len(regular) > 0 {
		out, err := gitIn(repo, 5*time.Minute, names.String(), "hash-object", "-w", "--no-filters", "--stdin-paths")
		if err != nil {
			return nil, err
		}
		shas := strings.Fields(out)
		if len(shas) != len(regular) {
			return nil, errors.New("the files could not be saved, nothing was changed")
		}
		for i, n := range regular {
			list[n].Work.Blob = shas[i]
		}
	}
	return list, nil
}

// keep makes saved content permanent, so Git never cleans it up.
func keep(repo string, files []snap) (string, error) {
	var tree strings.Builder
	for i, f := range files {
		for kind, s := range map[string]fileState{"file": f.Work, "staged": f.Index} {
			if s.Blob == "" || s.Mode == "160000" {
				continue
			}
			mode := s.Mode
			if mode == "120000" {
				mode = "100644"
			}
			fmt.Fprintf(&tree, "%s blob %s\t%d-%s-%s\x00", mode, s.Blob, i, kind, strings.ReplaceAll(f.Path, "/", "__"))
		}
	}
	list, err := json.Marshal(files)
	if err != nil {
		return "", err
	}
	blob, err := gitIn(repo, time.Minute, string(list), "hash-object", "-w", "--no-filters", "--stdin")
	if err != nil {
		return "", err
	}
	fmt.Fprintf(&tree, "100644 blob %s\tmanifest.json\x00", strings.TrimSpace(blob))
	sha, err := gitIn(repo, time.Minute, tree.String(), "mktree", "-z")
	if err != nil {
		return "", err
	}
	return restoreAt(repo, strings.TrimSpace(sha))
}

func setIndex(repo string, list map[string]fileState) error {
	var removals, adds strings.Builder
	for path, s := range list {
		if s.Blob == "" {
			fmt.Fprintf(&removals, "0 %s\t%s\x00", strings.Repeat("0", 40), path)
		} else {
			fmt.Fprintf(&adds, "%s %s\t%s\x00", s.Mode, s.Blob, path)
		}
	}
	if removals.Len()+adds.Len() == 0 {
		return nil
	}
	_, err := gitIn(repo, time.Minute, removals.String()+adds.String(), "update-index", "-z", "--index-info")
	return err
}

// removeFile deletes a file and the folders it leaves empty.
func removeFile(repo, path string) error {
	full, err := safePath(repo, path)
	if err != nil {
		return err
	}
	if info, err := os.Lstat(full); err != nil || info.IsDir() {
		return nil
	}
	if err := os.Remove(full); err != nil {
		return err
	}
	for dir := filepath.Dir(full); dir != filepath.Clean(repo) && os.Remove(dir) == nil; dir = filepath.Dir(dir) {
	}
	return nil
}

// putBack writes saved files exactly as they were.
func putBack(repo string, files []snap) error {
	var want strings.Builder
	for _, f := range files {
		full, err := safePath(repo, f.Path)
		if err != nil {
			// a file in the way is fine only if it is one of those about to be replaced
			if !slices.ContainsFunc(files, func(o snap) bool { return strings.HasPrefix(f.Path, o.Path+"/") }) {
				return err
			}
		} else if info, err := os.Lstat(full); err == nil && info.IsDir() && f.Work.Blob != "" {
			return fmt.Errorf("a folder now exists at %s, move it away first", f.Path)
		}
		if f.Work.Blob != "" {
			want.WriteString(f.Work.Blob + "\n")
		}
	}
	// read all content first: if something is missing, nothing is touched
	out, err := gitIn(repo, 5*time.Minute, want.String(), "--no-optional-locks", "cat-file", "--batch")
	if err != nil {
		return err
	}
	content := map[string]string{}
	for out != "" {
		line, rest, _ := strings.Cut(out, "\n")
		f := strings.Fields(line)
		if len(f) != 3 {
			return errors.New("the saved copy is no longer available")
		}
		n, err := strconv.Atoi(f[2])
		if err != nil || n+1 > len(rest) {
			return errors.New("the saved copy is no longer available")
		}
		content[f[0]], out = rest[:n], rest[n+1:]
	}
	for _, f := range files {
		if err := removeFile(repo, f.Path); err != nil {
			return err
		}
	}
	index := map[string]fileState{}
	for _, f := range files {
		if !f.Only {
			index[f.Path] = f.Index
		}
		if f.Work.Blob == "" {
			continue
		}
		full, err := safePath(repo, f.Path)
		if err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			return err
		}
		perm := os.FileMode(0o644)
		if f.Work.Mode == "100755" {
			perm = 0o755
		}
		if f.Work.Mode == "120000" {
			err = os.Symlink(content[f.Work.Blob], full)
		} else {
			err = os.WriteFile(full, []byte(content[f.Work.Blob]), perm)
		}
		if err != nil {
			return err
		}
	}
	if err := setIndex(repo, index); err != nil {
		return err
	}
	for _, f := range files {
		if f.Intent {
			if err := setIndex(repo, map[string]fileState{f.Path: {}}); err != nil {
				return err
			}
			if _, err := gitIn(repo, time.Minute, "", "add", "-N", "-f", "--", f.Path); err != nil {
				return err
			}
		}
	}
	return nil
}

// discard returns the chosen files to the last commit. New files are deleted.
func discard(repo string, files []string) (string, error) {
	if operation(repo) != "" {
		return "", errors.New("finish or abort the operation in progress first")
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
		paths = append(paths, c.Path)
		if c.Code == "R" && c.Orig != "" {
			full := filepath.Join(repo, filepath.FromSlash(c.Orig))
			if _, err := os.Lstat(full); err == nil && !strings.EqualFold(c.Orig, c.Path) && !slices.Contains(files, c.Orig) {
				return "", fmt.Errorf("a new file now exists at %s. Discard it too, or move it away first", c.Orig)
			}
			paths = append(paths, c.Orig)
		}
	}
	if chosen == 0 || chosen != len(files) {
		return "", errors.New("the files changed in the meantime, refresh and try again")
	}
	slices.Sort(paths)
	paths = slices.Compact(paths)
	before, err := snapshot(repo, paths)
	if err != nil {
		return "", err
	}
	backup, err := keep(repo, before)
	if err != nil {
		return "", err
	}
	committed := map[string]fileState{}
	if headOf(repo) != "" {
		out, err := read(repo, "ls-tree", "-r", "-z", "--full-tree", "HEAD")
		if err != nil {
			return "", err
		}
		committed = entries(out, 2)
	}
	var restore []string
	remove := map[string]fileState{}
	for _, p := range paths {
		if _, ok := committed[p]; ok {
			restore = append(restore, p)
		} else {
			remove[p] = fileState{}
		}
	}
	// new files go first, so that a renamed file can return to its old name
	for p := range remove {
		err = errors.Join(err, removeFile(repo, p))
	}
	if err == nil {
		err = setIndex(repo, remove)
	}
	if err == nil && len(restore) > 0 {
		_, err = gitIn(repo, 5*time.Minute, strings.Join(restore, "\x00"), "restore", "--source=HEAD", "--staged", "--worktree", "--pathspec-from-file=-", "--pathspec-file-nul")
	}
	now, e := snapshot(repo, paths)
	if e != nil {
		forgetUndo(repo)
	} else {
		remember(repo, undoRecord{Kind: "discard", Detail: describeFiles(files), Branch: currentBranch(repo), After: headOf(repo), Files: before, Now: now, Keep: backup})
	}
	if err != nil {
		return "", fmt.Errorf("discard stopped. Your files are saved in %s: %w", backup, err)
	}
	return "Discarded. A copy is saved in " + backup, nil
}

func describeFiles(files []string) string {
	if len(files) == 1 {
		return files[0]
	}
	return strconv.Itoa(len(files))
}

// patchFiles lists every file a patch touches, including old names.
func patchFiles(repo, file string) ([]string, error) {
	var paths []string
	for _, extra := range [][]string{{}, {"-R"}} {
		args := append(append([]string{"apply", "--numstat", "-z"}, extra...), file)
		out, err := read(repo, args...)
		if err != nil {
			return nil, err
		}
		for _, rec := range strings.Split(out, "\x00") {
			if f := strings.SplitN(rec, "\t", 3); len(f) == 3 && f[2] != "" {
				paths = append(paths, f[2])
			}
		}
	}
	slices.Sort(paths)
	return slices.Compact(paths), nil
}

// applyPatch changes the files as the patch says, all of them or none. Nothing is committed.
// With check set, it only reports which files would change.
func applyPatch(repo, encoded, name string, check bool) ([]string, string, error) {
	if operation(repo) != "" {
		return nil, "", errors.New("finish or abort the operation in progress first")
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(data) == 0 {
		return nil, "", errors.New("the patch file is empty or unreadable")
	}
	f, err := os.CreateTemp("", "ghm-*.patch")
	if err != nil {
		return nil, "", err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return nil, "", err
	}
	if _, err := read(repo, "apply", "--check", "--whitespace=nowarn", f.Name()); err != nil {
		return nil, "", fmt.Errorf("patch check failed: %w", err)
	}
	paths, err := patchFiles(repo, f.Name())
	if err != nil || len(paths) == 0 {
		return nil, "", errors.New("patch check failed: no files found in the patch")
	}
	if check {
		return paths, "", nil
	}
	before, err := snapshot(repo, paths)
	if err != nil {
		return nil, "", err
	}
	backup, err := keep(repo, before)
	if err != nil {
		return nil, "", err
	}
	if _, err := gitIn(repo, 5*time.Minute, "", "apply", "--whitespace=nowarn", f.Name()); err != nil {
		if now, e := snapshot(repo, paths); e == nil && !slices.Equal(now, before) {
			remember(repo, undoRecord{Kind: "patch", Detail: filepath.Base(name), Branch: currentBranch(repo), After: headOf(repo), Files: before, Now: now, Keep: backup})
			return nil, "", fmt.Errorf("the patch stopped half way, use Undo. A copy is saved in %s: %w", backup, err)
		}
		return nil, "", fmt.Errorf("patch check failed: %w", err)
	}
	now, err := snapshot(repo, paths)
	if err != nil {
		forgetUndo(repo)
		return paths, "Patch applied. A copy of the old files is saved in " + backup, nil
	}
	remember(repo, undoRecord{Kind: "patch", Detail: filepath.Base(name), Branch: currentBranch(repo), After: headOf(repo), Files: before, Now: now, Keep: backup})
	return paths, "Patch applied. Review the changes, then commit.", nil
}

// tracked runs a branch action and records how to take it back.
func tracked(repo, op, full, name string) (string, error) {
	u := undoRecord{Kind: op, Prev: currentBranch(repo), Before: headOf(repo)}
	var tip string // the branch or commit the action is about
	if full != "" {
		if h, err := read(repo, "rev-parse", "--verify", "-q", "--end-of-options", full+"^{commit}"); err == nil {
			tip = strings.TrimSpace(h)
		}
	}
	setting := func(key string) string {
		v, _ := read(repo, "config", "--get", key)
		return strings.TrimSpace(v)
	}
	short := strings.TrimPrefix(full, "refs/heads/")
	if op == "delete" || op == "delete-force" {
		u.Remote, u.Merge = setting("branch."+short+".remote"), setting("branch."+short+".merge")
	}
	stashTop := func() string {
		h, _ := read(repo, "rev-parse", "--verify", "-q", "refs/stash")
		return strings.TrimSpace(h)
	}
	oldStash := stashTop()
	msg, err := branchOp(repo, op, full, name)
	if op == "stash" && err == nil && stashTop() == oldStash {
		return "There was nothing to stash", nil
	}
	switch op {
	case "publish", "track-pull", "untrack", "unlock":
		return msg, err // these leave the last action as it was
	}
	if err != nil || operation(repo) != "" {
		if headOf(repo) != u.Before || currentBranch(repo) != u.Prev || operation(repo) != "" || op == "stash-pop" {
			forgetUndo(repo)
		}
		return msg, err
	}
	u.Branch, u.After = currentBranch(repo), headOf(repo)
	switch op {
	case "checkout":
		u.Detail = orDefault(u.Branch, u.After[:min(7, len(u.After))])
		if u.Branch == u.Prev && u.After == u.Before {
			return msg, nil
		}
	case "create":
		u.Detail, u.Name = name, name
	case "merge", "rebase":
		if u.After == u.Before {
			return msg, nil
		}
		u.Detail = strings.TrimPrefix(strings.TrimPrefix(full, "refs/heads/"), "refs/remotes/")
		u.Created = u.After != tip
	case "delete", "delete-force":
		u.Kind, u.Detail, u.Name, u.Hash = "delete", short, short, tip
	case "rename":
		u.Detail, u.Name, u.NewName, u.Hash = name, short, name, tip
	case "stash":
		u.Hash = stashTop()
	default:
		forgetUndo(repo)
		return msg, nil
	}
	remember(repo, u)
	return msg, nil
}

// keepsUntracked refuses a move that would replace files Git is not tracking here.
func keepsUntracked(repo, from, to string) error {
	if headOf(repo) == "" {
		return nil
	}
	// everything the move would write: added or changed, but not deleted
	out, e := read(repo, "diff", "--name-only", "-z", "--no-renames", "--diff-filter=d", from, to, "--")
	if e != nil {
		return e
	}
	tracked, e := read(repo, "ls-files", "-z")
	if e != nil {
		return e
	}
	have := map[string]bool{}
	for _, p := range strings.Split(tracked, "\x00") {
		have[p] = true
	}
	for _, p := range strings.Split(out, "\x00") {
		if p == "" || have[p] {
			continue
		}
		if full, e := safePath(repo, p); e == nil {
			if _, e := os.Lstat(full); e != nil {
				continue
			}
		}
		return fmt.Errorf("%s exists here but is not tracked, and would be overwritten. Move it away first", p)
	}
	return nil
}

// stashKeepsUntracked does the same for restoring a stash, including its new files.
func stashKeepsUntracked(repo, hash string) error {
	if err := keepsUntracked(repo, hash+"^1", hash); err != nil {
		return err
	}
	if _, err := read(repo, "rev-parse", "--verify", "-q", hash+"^3"); err != nil {
		return nil
	}
	out, err := read(repo, "ls-tree", "-r", "-z", "--full-tree", "--name-only", hash+"^3")
	if err != nil {
		return err
	}
	for _, p := range strings.Split(out, "\x00") {
		if full, e := safePath(repo, p); p != "" && e == nil {
			if _, e := os.Lstat(full); e == nil {
				return fmt.Errorf("%s exists here but is not tracked, and would be overwritten. Move it away first", p)
			}
		}
	}
	return nil
}

// nothingOverwritten refuses to move to a commit that would replace files Git is not
// tracking now. Git silently overwrites those when they are ignored.
func nothingOverwritten(repo, from, to string) error {
	out, err := read(repo, "diff", "--name-only", "-z", "--no-renames", "--diff-filter=A", from, to, "--")
	if err != nil {
		return err
	}
	for _, p := range strings.Split(out, "\x00") {
		if p == "" {
			continue
		}
		full, err := safePath(repo, p)
		if err == nil {
			if _, e := os.Lstat(full); e != nil {
				continue
			}
		}
		return fmt.Errorf("%s would be overwritten, so this cannot be undone safely. Move it away first", p)
	}
	return nil
}

// undo takes back the last action, only if nothing happened to it since.
func undo(repo, id string) (string, error) {
	u := lastUndo(repo)
	if u == nil || u.ID != id {
		return "", errors.New("there is nothing to undo any more, refresh")
	}
	if operation(repo) != "" {
		return "", errors.New("finish or abort the operation in progress first")
	}
	moved := errors.New("the repository changed since that action, so it cannot be undone safely")
	run := func(args ...string) error {
		_, err := gitIn(repo, 5*time.Minute, "", args...)
		return err
	}
	if u.Kind != "delete" && u.Kind != "rename" && u.Kind != "tag" && (currentBranch(repo) != u.Branch || headOf(repo) != u.After) {
		return "", moved
	}
	var err error
	switch u.Kind {
	case "commit", "merge", "rebase", "pull", "cherry-pick", "revert":
		if u.Kind == "commit" || u.Created {
			out, e := read(repo, "for-each-ref", "--contains", u.After, "--format=%(refname)", "refs/remotes")
			if e != nil || strings.TrimSpace(out) != "" {
				return "", errors.New("it is already on the remote, undoing it would need a force push")
			}
		}
		if u.Kind != "commit" {
			if _, e := read(repo, "diff", "--cached", "--quiet"); e != nil {
				return "", errors.New("you have staged changes, so this cannot be undone safely")
			}
			if err := nothingOverwritten(repo, u.After, u.Before); err != nil {
				return "", err
			}
		}
		if _, err = restoreAt(repo, u.After); err != nil {
			return "", err
		}
		switch {
		case u.Before == "": // the very first commit
			err = run("update-ref", "-d", "HEAD", u.After)
		case u.Kind == "commit":
			err = run("reset", "--soft", u.Before)
		default:
			err = run("reset", "--keep", u.Before) // refuses to lose uncommitted work
		}
	case "checkout", "create":
		if err := nothingOverwritten(repo, u.After, orDefault(u.Prev, u.Before)); err != nil {
			return "", err
		}
		if u.Prev != "" {
			err = run("switch", u.Prev)
		} else {
			err = run("switch", "--detach", u.Before)
		}
		if err == nil && u.Kind == "create" {
			err = run("update-ref", "-d", "refs/heads/"+u.Name, u.After)
		}
	case "delete":
		if refExists(repo, "refs/heads/"+u.Name) {
			return "", moved
		}
		if err = run("branch", "--no-track", u.Name, u.Hash); err == nil && u.Remote != "" && u.Merge != "" {
			err = errors.Join(run("config", "branch."+u.Name+".remote", u.Remote), run("config", "branch."+u.Name+".merge", u.Merge))
		}
	case "rename":
		h, e := read(repo, "rev-parse", "--verify", "-q", "refs/heads/"+u.NewName)
		if e != nil || strings.TrimSpace(h) != u.Hash {
			return "", moved
		}
		err = run("branch", "-m", u.NewName, u.Name)
	case "stash":
		list, e := changes(repo)
		if e != nil || len(list) != 0 {
			return "", moved
		}
		_, stashes, e := refs(repo)
		i := slices.IndexFunc(stashes, func(s Stash) bool { return s.Hash == u.Hash })
		if e != nil || i < 0 {
			return "", moved
		}
		if e := stashKeepsUntracked(repo, u.Hash); e != nil {
			return "", e
		}
		err = run("stash", "pop", "--index", stashes[i].Ref)
	case "reset": // moving back to where the branch was loses nothing
		if u.Name == "keep" {
			if _, e := read(repo, "diff", "--cached", "--quiet"); e != nil {
				return "", errors.New("you have staged changes, so this cannot be undone safely")
			}
			if err := nothingOverwritten(repo, u.After, u.Before); err != nil {
				return "", err
			}
		}
		mode := "--soft"
		if u.Name == "keep" {
			mode = "--keep"
		}
		err = run("reset", mode, u.Before)
	case "tag":
		err = run("update-ref", "-d", "refs/tags/"+u.Name, u.Hash)
	case "discard", "patch", "restore", "ignore", "hunk":
		paths := make([]string, len(u.Now))
		for i, f := range u.Now {
			paths[i] = f.Path
		}
		current, e := snapshot(repo, paths)
		if e != nil {
			return "", e
		}
		if !slices.Equal(current, u.Now) {
			return "", moved
		}
		if err = putBack(repo, u.Files); err != nil {
			if now, e := snapshot(repo, paths); e == nil {
				u.Now = now
				store(repo, *u)
			}
			err = fmt.Errorf("undo stopped, you can try again. A copy is saved in %s: %w", u.Keep, err)
		}
	default:
		return "", errors.New("unknown action")
	}
	if err != nil {
		return "", err
	}
	forgetUndo(repo)
	return "Undone", nil
}
