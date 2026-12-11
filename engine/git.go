package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const diffLimit = 300_000

// gitIn runs git in a repository and returns stdout exactly. Paths are always taken literally.
func gitIn(repo string, timeout time.Duration, stdin string, args ...string) (string, error) {
	return gitInEnv(repo, timeout, stdin, nil, args...)
}

// gitInEnv is gitIn with more environment variables, for example another index file.
func gitInEnv(repo string, timeout time.Duration, stdin string, env []string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	base := []string{"-C", repo, "-c", "core.quotepath=false", "-c", "core.fsmonitor=false"}
	// "git stash" leaves new files behind when pathspecs are literal, and takes no paths here.
	if len(args) == 0 || args[0] != "stash" {
		base = append(base, "--literal-pathspecs")
	}
	c := exec.CommandContext(ctx, "git", append(base, args...)...)
	// LANGUAGE keeps messages in English so that they can be recognised.
	c.Env = append(append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "GIT_EDITOR=true", "GIT_MERGE_AUTOEDIT=no", "LANGUAGE=en"), env...)
	c.Stdin = strings.NewReader(stdin)
	var out, errOut lockedBuf
	c.Stdout, c.Stderr = &out, &errOut
	c.WaitDelay = 2 * time.Second
	hide(c)
	var act *Activity
	logged := len(args) > 0 && args[0] != "--no-optional-locks"
	if logged {
		act = activityFor(repo).begin(args, cancel, &out, &errOut)
	}
	err := c.Run()
	if logged {
		activityFor(repo).finish(act, err, errors.Is(ctx.Err(), context.DeadlineExceeded), timeout)
	}
	if err != nil {
		msg := strings.TrimSpace(errOut.String() + "\n" + out.String())
		if msg == "" {
			msg = err.Error()
		}
		err = errors.New(msg)
	}
	if len(args) > 0 && args[0] != "--no-optional-locks" { // show changes in the console
		configCache.Delete(repo)
		shown := ""
		if err == nil {
			shown = out.String() + errOut.String()
		}
		logGit(repo, args, shown, err)
	}
	return out.String(), err
}

// read is for commands that only look, so they never block the user's own git.
func read(repo string, args ...string) (string, error) {
	return gitIn(repo, 30*time.Second, "", append([]string{"--no-optional-locks"}, args...)...)
}

type Change struct {
	Path string `json:"path"`
	Orig string `json:"orig,omitempty"`
	Code string `json:"code"` // M, A, D, R, ? or U (conflict): the staged change when there is one, else the other
	// A file can be in both lists: changed in the index (staged) and changed again in the folder (unstaged).
	Staged   bool   `json:"staged"`      // the index differs from the last commit
	Unstaged bool   `json:"unstaged"`    // the folder differs from the index (a new file counts)
	X        string `json:"x,omitempty"` // what the staged change is: M, A, D, R
	Y        string `json:"y,omitempty"` // what the unstaged change is: M, D, ? (new) or U (conflict)
}

// parseChanges reads "git status --porcelain=v2 -z".
func parseChanges(out string) []Change {
	list := []Change{}
	items := strings.Split(out, "\x00")
	for i := 0; i < len(items); i++ {
		l := items[i]
		if len(l) < 3 {
			continue
		}
		switch l[0] {
		case '?':
			list = append(list, Change{Path: l[2:], Code: "?", Unstaged: true, Y: "?"})
		case '1', '2', 'u':
			n := map[byte]int{'1': 9, '2': 10, 'u': 11}[l[0]]
			f := strings.SplitN(l, " ", n)
			if len(f) != n {
				continue
			}
			x, y := f[1][0], f[1][1]
			c := Change{Path: f[n-1], Code: string(x), Staged: x != '.', Unstaged: y != '.'}
			if x != '.' {
				c.X = string(x)
			}
			if y != '.' {
				c.Y = string(y)
			}
			if x == '.' {
				c.Code = string(y)
			}
			if l[0] == 'u' {
				c.Code, c.Staged, c.Unstaged, c.X, c.Y = "U", false, true, "", "U"
			}
			if l[0] == '2' && i+1 < len(items) {
				i++
				c.Orig = items[i]
			}
			list = append(list, c)
		}
	}
	return list
}

func changes(repo string) ([]Change, error) {
	out, err := read(repo, "status", "--porcelain=v2", "-z", "--untracked-files=all")
	return parseChanges(out), err
}

type Commit struct {
	Hash    string   `json:"hash"`
	Parents []string `json:"parents"`
	Author  string   `json:"author"`
	Date    string   `json:"date"`
	Email   string   `json:"email"`
	Refs    []string `json:"refs"`
	Subject string   `json:"subject"`
	Col     int      `json:"col"`
	// Lines inside this row: [from column, to column, 0 top half or 1 bottom half, colour].
	Lines [][4]int `json:"lines"`
}

// layout places commits (children before parents) into columns, like a git graph.
func layout(commits []Commit) (width int) {
	lanes := []string{} // the commit each column is waiting for
	free := func() int {
		if i := slices.Index(lanes, ""); i >= 0 {
			return i
		}
		lanes = append(lanes, "")
		return len(lanes) - 1
	}
	for k := range commits {
		c := &commits[k]
		col := slices.Index(lanes, c.Hash)
		if col < 0 {
			col = free()
		}
		c.Col, c.Lines = col, [][4]int{}
		for i, want := range lanes {
			switch {
			case want == c.Hash:
				c.Lines = append(c.Lines, [4]int{i, col, 0, i})
				lanes[i] = ""
			case want != "":
				c.Lines = append(c.Lines, [4]int{i, i, 0, i}, [4]int{i, i, 1, i})
			}
		}
		for n, parent := range c.Parents {
			j := slices.Index(lanes, parent)
			// The first parent stays in the leftmost column, so the main line runs straight.
			if j < 0 || n == 0 && j > col {
				if n == 0 {
					j = col
				} else {
					j = free()
					if j == col { // keep the commit's own column for its first parent
						lanes = append(lanes, "")
						j = len(lanes) - 1
					}
				}
				lanes[j] = parent
			}
			c.Lines = append(c.Lines, [4]int{col, j, 1, j})
		}
		width = max(width, len(lanes), col+1)
		for len(lanes) > 0 && lanes[len(lanes)-1] == "" {
			lanes = lanes[:len(lanes)-1]
		}
	}
	return
}

func history(repo string, limit int) ([]Commit, bool, error) {
	commits := []Commit{}
	args := []string{"log", "--topo-order", "--decorate=full", "--no-show-signature", "-n", strconv.Itoa(limit + 1),
		"--pretty=format:%H%x00%P%x00%an%x00%aI%x00%D%x00%s%x00%ae%x1e", "--branches", "--tags", "--remotes"}
	out, err := read(repo, append(slices.Clone(args), "HEAD", "--")...)
	if err != nil { // a repository without any commit has no HEAD yet
		out, err = read(repo, append(args, "--")...)
	}
	if err != nil {
		return commits, false, err
	}
	for _, rec := range strings.Split(out, "\x1e") {
		f := strings.Split(strings.TrimLeft(rec, "\n"), "\x00")
		if len(f) != 7 {
			continue
		}
		c := Commit{Hash: f[0], Parents: strings.Fields(f[1]), Author: f[2], Date: f[3], Refs: []string{}, Subject: f[5], Email: f[6]}
		if f[4] != "" {
			c.Refs = strings.Split(f[4], ", ")
		}
		commits = append(commits, c)
	}
	more := len(commits) > limit
	if more {
		commits = commits[:limit]
	}
	return commits, more, nil
}

type View struct {
	Branch    string    `json:"branch"` // empty when HEAD is detached
	Upstream  string    `json:"upstream"`
	Head      string    `json:"head"`
	PublishTo string    `json:"publishTo"`
	Ahead     int       `json:"ahead"`
	Behind    int       `json:"behind"`
	Operation string    `json:"operation"` // merge, rebase, cherry-pick, revert or empty
	Refs      []Ref     `json:"refs"`
	Stashes   []Stash   `json:"stashes"`
	Changes   []Change  `json:"changes"`
	Commits   []Commit  `json:"commits"`
	Width     int       `json:"width"`
	More      bool      `json:"more"`
	Undo      *UndoInfo `json:"undo"`
}

type UndoInfo struct {
	ID     string `json:"id"`
	Kind   string `json:"kind"`
	Detail string `json:"detail"`
}

func gitPathExists(repo, name string) bool {
	dir := gitDir(repo)
	if dir == "" {
		return false
	}
	_, err := os.Stat(filepath.Join(dir, name))
	return err == nil
}

func operation(repo string) string {
	for _, x := range [][2]string{{"rebase-merge", "rebase"}, {"rebase-apply", "rebase"}, {"MERGE_HEAD", "merge"},
		{"CHERRY_PICK_HEAD", "cherry-pick"}, {"REVERT_HEAD", "revert"}} {
		if gitPathExists(repo, x[0]) {
			return x[1]
		}
	}
	return ""
}

func aheadBehind(repo string) (ahead, behind int) {
	if out, err := read(repo, "rev-list", "--left-right", "--count", "HEAD...@{upstream}"); err == nil {
		fmt.Sscan(out, &ahead, &behind)
	}
	return
}

func view(repo string, limit int) (v View, err error) {
	limit = min(max(limit, 200), 5000)
	var status string
	var statusErr, historyErr, refsErr error
	together(
		func() {
			status, statusErr = read(repo, "status", "--porcelain=v2", "-z", "--branch", "--untracked-files=all")
		},
		func() { v.Commits, v.More, historyErr = history(repo, limit) },
		func() { v.Refs, v.Stashes, refsErr = refs(repo) },
		func() { repoSettings(repo) },
	)
	if err = errors.Join(statusErr, historyErr, refsErr); err != nil {
		return
	}
	v.Changes = parseChanges(status)
	v.Width = layout(v.Commits)
	upstream, tracked := "", false
	for _, item := range strings.Split(status, "\x00") {
		f := strings.Fields(item)
		if len(f) < 3 || f[0] != "#" {
			continue
		}
		switch f[1] {
		case "branch.oid":
			if hashRe.MatchString(f[2]) {
				v.Head = f[2]
			}
		case "branch.head":
			if f[2] != "(detached)" {
				v.Branch = f[2]
			}
		case "branch.upstream":
			upstream = f[2]
		case "branch.ab":
			if len(f) == 4 {
				tracked = true
				v.Ahead, _ = strconv.Atoi(strings.TrimPrefix(f[2], "+"))
				v.Behind, _ = strconv.Atoi(strings.TrimPrefix(f[3], "-"))
			}
		}
	}
	if tracked {
		v.Upstream = upstream
	}
	v.Operation = operation(repo)
	v.PublishTo = publishRemote(repo, v.Branch)
	if u := lastUndo(repo); u != nil {
		v.Undo = &UndoInfo{u.ID, u.Kind, u.Detail}
	}
	return
}

var hashRe = regexp.MustCompile(`^[0-9a-f]{40,64}$`)

// Person is someone named in a commit: the author, the committer or a co-author.
type Person struct {
	Name  string `json:"name"`
	Email string `json:"email"`
}

type CommitInfo struct {
	Hash    string   `json:"hash"`
	Author  string   `json:"author"` // "Name <email>", as before
	Date    string   `json:"date"`
	Message string   `json:"message"`
	Files   []Change `json:"files"`
	// Who and where, for the detail panel.
	AuthorP       Person   `json:"authorPerson"`
	Committer     Person   `json:"committer"`
	CommittedDate string   `json:"committedDate"`
	Parents       []string `json:"parents"`
	CoAuthors     []Person `json:"coAuthors"`
}

var coAuthorRe = regexp.MustCompile(`(?im)^co-authored-by:[ \t]*(.*?)[ \t]*<([^<>\s]+@[^<>\s]+)>[ \t]*$`)

// coAuthors reads the "Co-authored-by" lines of a message. The same person is listed once.
func coAuthors(message string) []Person {
	list := []Person{}
	seen := map[string]bool{}
	for _, m := range coAuthorRe.FindAllStringSubmatch(message, -1) {
		key := strings.ToLower(m[2])
		if seen[key] {
			continue
		}
		seen[key] = true
		name := strings.TrimSpace(m[1])
		if name == "" {
			name = m[2]
		}
		list = append(list, Person{Name: name, Email: m[2]})
	}
	return list
}

func commitInfo(repo, hash string) (info CommitInfo, err error) {
	if !hashRe.MatchString(hash) {
		return info, errors.New("unknown commit")
	}
	out, err := read(repo, "log", "-1", "--no-show-signature", "--pretty=format:%an <%ae>%x00%aI%x00%an%x00%ae%x00%cn%x00%ce%x00%cI%x00%P%x00%B", hash, "--")
	if err != nil {
		return info, err
	}
	f := strings.SplitN(out, "\x00", 9)
	if len(f) != 9 {
		return info, errors.New("unknown commit")
	}
	msg := strings.TrimSpace(f[8])
	info = CommitInfo{Hash: hash, Author: f[0], Date: f[1], Message: msg, Files: []Change{},
		AuthorP: Person{Name: f[2], Email: f[3]}, Committer: Person{Name: f[4], Email: f[5]}, CommittedDate: f[6],
		Parents: strings.Fields(f[7]), CoAuthors: coAuthors(msg)}
	// A merge is compared with its first parent: what it brought into the branch.
	out, err = read(repo, "show", "--format=", "--name-status", "-z", "-M", "--diff-merges=first-parent", hash, "--")
	if err != nil {
		return info, err
	}
	items := strings.Split(strings.TrimLeft(out, "\n"), "\x00")
	for i := 0; i+1 < len(items); i += 2 {
		code := strings.TrimSpace(items[i])
		if code == "" {
			break
		}
		c := Change{Code: code[:1], Path: items[i+1]}
		if (c.Code == "R" || c.Code == "C") && i+2 < len(items) {
			c.Orig, c.Path = items[i+1], items[i+2]
			i++
		}
		info.Files = append(info.Files, c)
	}
	return info, nil
}

func clip(s string) string {
	if len(s) <= diffLimit {
		return s
	}
	s = s[:diffLimit]
	for !utf8.ValidString(s[len(s)-1:]) && len(s) > diffLimit-4 {
		s = s[:len(s)-1]
	}
	return s + "\n[diff shortened]"
}

// diffOf shows one file, either in a commit or in the uncommitted changes.
// The file must be one git itself reported, so nothing outside the repository can be read.
func diffOf(repo, hash, path string) (string, error) {
	base := []string{"--no-color", "--no-ext-diff", "--no-textconv", "-M"}
	if hash != "" {
		info, err := commitInfo(repo, hash)
		if err != nil {
			return "", err
		}
		for _, c := range info.Files {
			if c.Path == path {
				args := append([]string{"show", "--format=", "--diff-merges=first-parent"}, base...)
				out, err := read(repo, append(args, hash, "--", c.Path, orDefault(c.Orig, c.Path))...)
				return clip(out), err
			}
		}
		return "", errors.New("file is no longer in the list, refresh")
	}
	list, err := changes(repo)
	if err != nil {
		return "", err
	}
	for _, c := range list {
		if c.Path != path {
			continue
		}
		if c.Code == "?" {
			return newFile(filepath.Join(repo, filepath.FromSlash(c.Path)))
		}
		args := append([]string{"diff"}, base...)
		if _, e := read(repo, "rev-parse", "--verify", "-q", "HEAD"); e == nil {
			args = append(args, "HEAD")
		} else {
			args = append(args, "--cached")
		}
		out, err := read(repo, append(args, "--", c.Path, orDefault(c.Orig, c.Path))...)
		return clip(out), err
	}
	return "", errors.New("file is no longer in the list, refresh")
}

func orDefault(s, d string) string {
	if s == "" {
		return d
	}
	return s
}

func newFile(path string) (string, error) {
	s, err := os.Lstat(path)
	if err != nil {
		return "", err
	}
	if !s.Mode().IsRegular() {
		return "[not a regular file]", nil
	}
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, diffLimit+1))
	if err != nil {
		return "", err
	}
	if bytes.IndexByte(b, 0) >= 0 {
		return "[binary file]", nil
	}
	return clip("+" + strings.ReplaceAll(strings.TrimSuffix(string(b), "\n"), "\n", "\n+")), nil
}

// one lock per repository so two clicks cannot change it at the same time
var repoLocks sync.Map

func lockRepo(repo string) func() {
	m, _ := repoLocks.LoadOrStore(repo, &sync.Mutex{})
	m.(*sync.Mutex).Lock()
	return m.(*sync.Mutex).Unlock
}

// commit records exactly the chosen files. Unchosen files stay as they are.
func commit(repo string, files []string, title, body string) error {
	return commitFiles(repo, files, title, body, false, nil)
}

func commitFiles(repo string, files []string, title, body string, amend bool, parts []Part) error {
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
	var add, all []string
	chosen := 0
	partial, err := checkParts(files, parts, amend, op)
	if err != nil {
		return err
	}
	exists := func(p string) bool {
		_, err := os.Lstat(filepath.Join(repo, filepath.FromSlash(p)))
		return err == nil
	}
	for _, c := range list {
		if c.Code == "U" {
			return errors.New("resolve the conflicts first")
		}
		if !slices.Contains(files, c.Path) {
			continue
		}
		// Git would re-read these files from disk and record something other than what is shown.
		if c.Code == "D" && !c.Unstaged && exists(c.Path) {
			return fmt.Errorf("%s was removed from Git but is still on disk. Commit this one from a terminal", c.Path)
		}
		chosen++
		if partial[c.Path] {
			if c.Code != "M" || c.Orig != "" {
				return fmt.Errorf("only a file that was already committed and only changed can be committed in parts: %s", c.Path)
			}
			continue
		}
		all = append(all, c.Path)
		if c.Code == "R" && c.Orig != "" {
			if !strings.EqualFold(c.Orig, c.Path) && exists(c.Orig) && !slices.Contains(files, c.Orig) {
				return fmt.Errorf("a new file now exists at %s. Tick it too, or move it away first", c.Orig)
			}
			all = append(all, c.Orig)
		}
		if c.Unstaged {
			add = append(add, c.Path)
		}
	}
	if chosen != len(files) {
		return errors.New("the files changed in the meantime, refresh and try again")
	}
	if op == "merge" && chosen != len(list) {
		return errors.New("a merge commit must include all files")
	}
	if amend {
		if err := checkAmend(repo, op); err != nil {
			return err
		}
	}
	if chosen == 0 && op != "merge" && !amend {
		return errors.New("select at least one file")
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
	// Lists go through stdin so that many files do not overflow the Windows command line.
	fromStdin := []string{"--pathspec-from-file=-", "--pathspec-file-nul"}
	if len(parts) > 0 {
		return commitWithParts(repo, msg.Name(), all, parts)
	}
	if len(add) > 0 {
		if _, err := gitIn(repo, 5*time.Minute, strings.Join(add, "\x00"), append([]string{"add", "-A"}, fromStdin...)...); err != nil {
			return err
		}
	}
	args := []string{"commit", "--cleanup=whitespace", "-F", msg.Name()}
	input := ""
	if amend {
		args = append(args, "--amend")
		if len(all) == 0 {
			args = append(args, "--only") // change the message and nothing else
		}
	}
	if op != "merge" && len(all) > 0 {
		args, input = append(args, fromStdin...), strings.Join(all, "\x00")
	}
	_, err = gitIn(repo, 5*time.Minute, input, args...)
	return err
}

var errOtherName = errors.New("the branch follows a branch with another name")

// push sends only the current branch, to the branch of the same name, and never forces.
func push(repo string) error {
	out, err := read(repo, "symbolic-ref", "-q", "--short", "HEAD")
	if err != nil {
		return errors.New("you are not on a branch, so there is nothing to push")
	}
	branch := strings.TrimSpace(out)
	setting := func(key string) string {
		v, err := read(repo, "config", "--get", key)
		if err != nil {
			return ""
		}
		return strings.TrimSpace(v)
	}
	remote, merge := setting("branch."+branch+".remote"), setting("branch."+branch+".merge")
	target := "refs/heads/" + branch
	args := []string{"push", "--no-follow-tags"}
	if other := orDefault(setting("branch."+branch+".pushRemote"), setting("remote.pushDefault")); other != "" {
		remote = other
	} else if merge != "" && merge != target {
		return fmt.Errorf("%w: %s follows %s", errOtherName, branch, strings.TrimPrefix(merge, "refs/heads/"))
	} else if merge == "" {
		remote = orDefault(remote, "origin")
		args = append(args, "-u")
	}
	if remote == "" || remote == "." || strings.HasPrefix(remote, "-") {
		return errors.New("this branch has no remote to push to")
	}
	_, err = gitIn(repo, 10*time.Minute, "", append(args, remote, "refs/heads/"+branch+":"+target)...)
	return err
}

type SyncResult struct {
	Message  string
	Diverged bool
}

func syncRepo(repo, op string) (r SyncResult, err error) {
	switch op {
	case "fetch":
		_, err = gitIn(repo, 10*time.Minute, "", "fetch", "--all", "--prune")
		r.Message = "Fetched"
	case "push":
		err = push(repo)
		r.Message = "Pushed"
	case "pull":
		r.Message = "Pulled"
		branch := currentBranch(repo)
		all := repoSettings(repo).all
		remote := orDefault(all["branch."+branch+".remote"], "origin")
		if strings.HasPrefix(remote, "-") {
			return r, errors.New("this branch has no remote to pull from")
		}
		if _, err = gitIn(repo, 10*time.Minute, "", "fetch", "--prune", remote); err != nil {
			return
		}
		if _, e := read(repo, "rev-parse", "--verify", "-q", "@{upstream}"); e != nil {
			return r, fmt.Errorf("your configuration specifies to merge with the ref '%s' from the remote, but no such ref was fetched", all["branch."+branch+".merge"])
		}
		if _, behind := aheadBehind(repo); behind > 0 {
			if err = keepsUntracked(repo, "HEAD", "@{upstream}"); err != nil {
				return
			}
		}
		_, err = gitIn(repo, 10*time.Minute, "", "merge", "--ff-only", "--no-autostash", "@{upstream}")
		if err != nil {
			if a, b := aheadBehind(repo); a > 0 && b > 0 {
				return SyncResult{Diverged: true}, nil
			}
		}
	case "pull-merge", "pull-rebase":
		var ref string
		if ref, err = restoreAt(repo, "HEAD"); err != nil {
			return
		}
		how := "--no-rebase"
		if op == "pull-rebase" {
			how = "--rebase"
		}
		all := repoSettings(repo).all
		remote := orDefault(all["branch."+currentBranch(repo)+".remote"], "origin")
		if strings.HasPrefix(remote, "-") {
			return r, errors.New("this branch has no remote to pull from")
		}
		if _, err = gitIn(repo, 10*time.Minute, "", "fetch", "--prune", remote); err != nil {
			return
		}
		from := "HEAD"
		if how == "--no-rebase" {
			if base, e := read(repo, "merge-base", "HEAD", "@{upstream}"); e == nil {
				from = strings.TrimSpace(base)
			}
		}
		if err = keepsUntracked(repo, from, "@{upstream}"); err != nil {
			return
		}
		if how == "--rebase" {
			_, err = gitIn(repo, 10*time.Minute, "", "rebase", "--no-autostash", "@{upstream}")
		} else {
			_, err = gitIn(repo, 10*time.Minute, "", "merge", "--no-edit", "--no-autostash", "@{upstream}")
		}
		r.Message = "Pulled. Restore point: " + ref
		if err != nil {
			if hasConflicts(repo) {
				return SyncResult{Message: "Conflicts found. Resolve them or abort. Restore point: " + ref}, nil
			}
			err = undoStoppedMerge(repo, err)
		}
	case "abort":
		current := operation(repo)
		if current == "" {
			return r, errors.New("nothing to abort")
		}
		_, err = gitIn(repo, time.Minute, "", current, "--abort")
		r.Message = "Aborted"
	default:
		err = errors.New("unknown action")
	}
	return
}

type gitRequest struct {
	Op    string   `json:"op"`
	Hash  string   `json:"hash"`
	File  string   `json:"file"`
	Files []string `json:"files"`
	Title string   `json:"title"`
	Body  string   `json:"body"`
	Push  bool     `json:"push"`
	Limit int      `json:"limit"`
	// what the user was looking at when they clicked
	Branch    string `json:"branch"`
	Operation string `json:"operation"`
	Ref       string `json:"ref"`
	Name      string `json:"name"`
	Offset    int    `json:"offset"`
	Patch     string `json:"patch"` // base64
	Mode      string `json:"mode"`
	Confirmed bool   `json:"confirmed"` // the user accepted a warning
	Command   string `json:"command"`
	Lines     []int  `json:"lines"` // numbers of the lines chosen inside a hunk
	Entry     int    `json:"entry"` // one command of the activity log
	Parts     []Part `json:"parts"` // files of which only some changes are committed
	Index     bool   `json:"index"` // commit exactly what is staged, not a list of files
}

// isRepoRoot stops git from silently using a parent repository.
func isRepoRoot(path string) bool {
	if dir := gitDir(path); dir != "" {
		if _, err := os.Stat(filepath.Join(dir, "HEAD")); err == nil && repoSettings(path).get("core.worktree") == "" {
			return true
		}
	}
	out, err := read(path, "rev-parse", "--show-toplevel")
	if err != nil {
		return false
	}
	a, e1 := os.Stat(path)
	b, e2 := os.Stat(strings.TrimSpace(out))
	return e1 == nil && e2 == nil && os.SameFile(a, b)
}

// gitProblem is the answer when Git fails: an explanation and possible fixes.
func gitProblem(repo string, err error) map[string]any {
	p := explain(err)
	if operation(repo) != "" { // stashing now would silently end the merge
		p.Fixes = slices.DeleteFunc(p.Fixes, func(f Fix) bool { return f == fixStash })
	}
	if errors.Is(err, errOtherName) {
		p = Problem{"The branch follows a branch with another name", "Publishing creates a branch with the same name on the remote and links to it.", p.Details, []Fix{fixPublish}}
	}
	return map[string]any{"problem": p}
}

// gitAction serves the project drawer. The caller has already checked that repo is a known project.
func gitAction(name, repo string, q gitRequest) (map[string]any, error) {
	// the console stays usable even when Git itself is unhappy
	if name == "git-output" || name == "git-stop" {
		if name == "git-stop" {
			stop(repo)
		}
		return shellFor(repo).since(q.Offset), nil
	}
	if !isRepoRoot(repo) {
		if _, err := read(repo, "rev-parse", "--git-dir"); err != nil {
			return gitProblem(repo, err), nil
		}
		return nil, errors.New("this folder is no longer a Git repository")
	}
	writes := slices.Contains([]string{"git-commit", "git-sync", "git-branch", "git-discard", "git-patch", "git-undo", "git-do"}, name)
	changing := writes && !(name == "git-sync" && q.Op == "fetch") && !(name == "git-branch" && q.Op == "unlock")
	if writes {
		// Lock before checking, so nothing can change between the check and the action.
		defer lockRepo(repo)()
	}
	if changing && (currentBranch(repo) != q.Branch || operation(repo) != q.Operation) {
		return nil, errors.New("the repository changed in the meantime, refresh and try again")
	}
	switch name {
	case "git-view":
		v, err := view(repo, q.Limit)
		if err != nil {
			return gitProblem(repo, err), nil
		}
		return map[string]any{"view": v}, nil
	case "git-info":
		info, err := commitInfo(repo, q.Hash)
		return map[string]any{"info": info}, err
	case "git-diff":
		if q.Mode == "staged" || q.Mode == "unstaged" {
			d, err := diffSide(repo, q.File, q.Mode)
			return map[string]any{"diff": d}, err
		}
		d, err := diffOf(repo, q.Hash, q.File)
		return map[string]any{"diff": d}, err
	case "git-commit":
		before, merging := headOf(repo), operation(repo) != ""
		files := q.Files
		if q.Index {
			files = stagedPaths(repo) // what is staged is what goes in
		}
		if !q.Confirmed {
			if found := risks(repo, files); len(found) > 0 {
				return map[string]any{"risks": found}, nil
			}
		}
		amend := q.Op == "amend"
		var cerr error
		if q.Index {
			cerr = commitStaged(repo, q.Title, q.Body, amend)
		} else {
			cerr = commitFiles(repo, q.Files, q.Title, q.Body, amend, q.Parts)
		}
		if cerr != nil {
			return gitProblem(repo, cerr), nil
		}
		if merging {
			forgetUndo(repo)
		} else {
			if amend {
				if _, err := restoreAt(repo, before); err != nil {
					forgetUndo(repo)
				}
			}
			remember(repo, undoRecord{Kind: "commit", Detail: strings.TrimSpace(q.Title), Branch: currentBranch(repo), Before: before, After: headOf(repo)})
		}
		if !q.Push {
			return map[string]any{"message": "Committed", "committed": true}, nil
		}
		if _, err := syncRepo(repo, "push"); err != nil {
			res := gitProblem(repo, err)
			res["committed"], res["message"] = true, "Committed, but not pushed"
			return res, nil
		}
		return map[string]any{"message": "Committed and pushed", "committed": true}, nil
	case "git-sync":
		if q.Op == "pull" && q.Branch != "" {
			if _, err := read(repo, "config", "--get", "branch."+q.Branch+".merge"); err != nil {
				return map[string]any{"problem": noUpstream(repo, q.Branch)}, nil
			}
		}
		before := headOf(repo)
		r, err := syncRepo(repo, q.Op)
		switch {
		case q.Op == "abort" || operation(repo) != "":
			forgetUndo(repo)
		case strings.HasPrefix(q.Op, "pull") && headOf(repo) != before:
			u := undoRecord{Kind: "pull", Detail: q.Branch, Branch: currentBranch(repo), Before: before, After: headOf(repo)}
			tip, e := read(repo, "rev-parse", "--verify", "-q", "@{upstream}")
			u.Created = e != nil || strings.TrimSpace(tip) != u.After
			remember(repo, u)
		}
		if err != nil {
			return gitProblem(repo, err), nil
		}
		return map[string]any{"message": r.Message, "diverged": r.Diverged}, nil
	case "git-branch":
		msg, err := tracked(repo, q.Op, q.Ref, q.Name)
		if err != nil {
			return gitProblem(repo, err), nil
		}
		return map[string]any{"message": msg}, nil
	case "git-discard":
		msg, err := discard(repo, q.Files)
		if err != nil {
			return gitProblem(repo, err), nil
		}
		return map[string]any{"message": msg}, nil
	case "git-patch":
		files, msg, err := applyPatch(repo, q.Patch, q.Name, q.Op == "check")
		if err != nil {
			return gitProblem(repo, err), nil
		}
		return map[string]any{"message": msg, "files": files}, nil
	case "git-undo":
		msg, err := undo(repo, q.Ref)
		if err != nil {
			return gitProblem(repo, err), nil
		}
		return map[string]any{"message": msg}, nil
	case "git-query":
		res, err := query(repo, q)
		if err != nil {
			return gitProblem(repo, err), nil
		}
		return res, nil
	case "git-do":
		msg, err := change(repo, q)
		if err != nil {
			return gitProblem(repo, err), nil
		}
		return map[string]any{"message": msg}, nil
	case "git-run":
		if err := start(repo, q.Command, consoleEnv(repo)); err != nil {
			return nil, err
		}
		return shellFor(repo).since(q.Offset), nil
	}
	return nil, errors.New("unknown action")
}
