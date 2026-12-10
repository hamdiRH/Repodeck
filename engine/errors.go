package main

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// Fix is a one-click remedy. The interface knows what each ID does.
type Fix struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

type Problem struct {
	Title   string `json:"title"`
	Help    string `json:"help"`
	Details string `json:"details"`
	Fixes   []Fix  `json:"fixes"`
}

var (
	fixPull    = Fix{"pull", "Pull first"}
	fixStash   = Fix{"stash-retry", "Stash my changes and try again"}
	fixSignIn  = Fix{"signin", "Sign in again"}
	fixPublish = Fix{"publish", "Publish this branch"}
	fixTrack   = Fix{"track-pull", "Link to the remote branch and pull"}
	fixUnlock  = Fix{"unlock", "Remove the lock file"}
	fixForce   = Fix{"delete-force", "Delete anyway"}
	fixDetach  = Fix{"untrack", "Stop following the missing branch"}
)

type rule struct {
	match, title, help string
	fixes              []Fix
}

// Checked in order, so the more specific messages come first.
var problemRules = []rule{
	{`exists here but is not tracked`, "A file of yours would be overwritten", "Nothing was changed. Rename or move that file, then try again.", nil},
	{`still has conflict markers`, "The file is not solved yet", "Open it, keep what you want and remove the <<<<<<< and >>>>>>> lines.", nil},
	{`patch check failed|corrupt patch|no valid patches|patch does not apply`, "The patch does not apply", "Nothing was changed. The patch may be for another version of these files, or may be damaged.", nil},
	{`cannot be undone safely|undoing it would need a force push|nothing to undo any more`, "This cannot be undone", "Read the details below. Your files and commits were not changed.", nil},
	{`not uptodate|could not reset index`, "Uncommitted changes are in the way", "Commit or discard those changes first.", nil},
	{`index\.lock|another git process seems to be running`, "Git is locked", "Another Git program is working here, or one stopped unexpectedly. Close other Git tools first, then remove the lock.", []Fix{fixUnlock}},
	{`detected dubious ownership`, "Git does not trust this folder", "The folder belongs to another Windows user. If you trust it, run the command shown in the details.", nil},
	{`please tell me who you are|unable to auto-detect email|empty ident name`, "No commit identity", "Choose an account for this project, or set a default account.", nil},
	{`gh007|publish a private email`, "GitHub blocked your private email", "Use your GitHub no-reply email in this account, or change the email setting on GitHub.", nil},
	{`gh001|large files detected|exceeds github's file size limit`, "A file is too large for GitHub", "Files over 100 MB are refused. Remove the file from the commit, or use Git LFS.", nil},
	{`push cannot contain secrets|secret scanning|gh013.*secret`, "GitHub found a secret in your commits", "A token or password is inside a commit you are pushing, so GitHub refused the push. Remove it from that commit (the details name the file and line), then push again. If it is safe, GitHub gives a link to allow it.", nil},
	{`gh006|gh013|protected branch|repository rule violations`, "The branch is protected", "GitHub does not accept a direct push here. Create another branch and open a pull request.", nil},
	{`permission denied \(publickey\)`, "SSH key refused", "Add this account's public key to GitHub, then use Test SSH on the Accounts tab.", nil},
	{`host key verification failed`, "Unknown SSH server", "Run \"ssh -T git@github.com\" in the console and confirm GitHub's fingerprint in an external terminal.", nil},
	{`repository not found|permission to .* denied|authentication failed|returned error: 403|returned error: 401|could not read username|invalid username or password`, "GitHub refused access", "The signed-in account may be wrong, expired or without rights on this repository.", []Fix{fixSignIn}},
	{`could not resolve host|failed to connect|connection timed out|connection was reset|network is unreachable`, "Cannot reach GitHub", "Check your internet connection, VPN or proxy, then try again.", nil},
	{`there is no tracking information|has no upstream branch`, "This branch is not linked to a remote branch", "Publish it, or link it to an existing remote branch.", []Fix{fixPublish}},
	{`couldn't find remote ref|no such ref was fetched`, "The remote branch no longer exists", "It was probably deleted or renamed on GitHub.", []Fix{fixPublish, fixDetach}},
	{`non-fast-forward|fetch first|updates were rejected|\[rejected\]`, "The remote has newer commits", "Bring them in before pushing. Nothing was overwritten.", []Fix{fixPull}},
	{`would be overwritten|you have unstaged changes|please commit your changes or stash|your index contains uncommitted changes`, "Uncommitted changes are in the way", "Commit them, or put them aside in a stash. A stash can be restored from the left panel.", []Fix{fixStash}},
	{`not fully merged`, "The branch has commits found nowhere else", "Merge it first. Deleting saves a restore point.", []Fix{fixForce}},
	{`already used by worktree|already checked out at`, "The branch is open in another worktree", "Switch that worktree to another branch first.", nil},
	{`already exists`, "That name is already used", "Choose another name.", nil},
	{`refusing to merge unrelated histories`, "The two histories are unrelated", "This usually means the wrong remote address. Check it before merging by hand.", nil},
	{`not possible to fast-forward|diverging branches`, "Both sides have new commits", "Use Pull and choose Merge or Rebase.", []Fix{fixPull}},
	{`conflict|needs merge|unmerged files`, "There are conflicts", "Resolve them in VS Code, then press Continue, or Abort.", nil},
	{`nothing to commit`, "Nothing to commit", "Refresh to see the current files.", nil},
}

var secretRe = regexp.MustCompile(`(https?://)[^/\s@]+@`)

// scrub hides user names and tokens that Git may print inside addresses.
func scrub(s string) string { return secretRe.ReplaceAllString(s, "$1***@") }

// explain turns any Git failure into something the user can act on.
func explain(err error) Problem {
	text := scrub(err.Error())
	low := strings.ToLower(text)
	for _, r := range problemRules {
		if regexp.MustCompile(r.match).MatchString(low) {
			return Problem{r.title, r.help, text, append([]Fix{}, r.fixes...)}
		}
	}
	return Problem{"Git could not finish", "Read the details below. You can also run commands in the console.", text, []Fix{}}
}

// remoteName is "origin" if present, otherwise the only remote.
func remoteName(repo string) string {
	list := []string{}
	for key := range repoSettings(repo).all {
		if name, ok := strings.CutPrefix(key, "remote."); ok {
			if name, ok = strings.CutSuffix(name, ".url"); ok {
				list = append(list, name)
			}
		}
	}
	for _, r := range list {
		if r == "origin" {
			return r
		}
	}
	if len(list) == 1 {
		return list[0]
	}
	return ""
}

func currentBranch(repo string) string {
	b, err := os.ReadFile(filepath.Join(gitDir(repo), "HEAD"))
	if err != nil {
		return ""
	}
	name, ok := strings.CutPrefix(strings.TrimSpace(string(b)), "ref: refs/heads/")
	if !ok || name == ".invalid" { // newer ref storage keeps the real value elsewhere
		out, err := read(repo, "symbolic-ref", "-q", "--short", "HEAD")
		if err != nil {
			return ""
		}
		return strings.TrimSpace(out)
	}
	return name
}

func refExists(repo, ref string) bool {
	_, err := read(repo, "show-ref", "--verify", "-q", ref)
	return err == nil
}

// publishRemote respects the branch's own settings before falling back to origin.
func publishRemote(repo, branch string) string {
	all := repoSettings(repo).all
	for _, key := range []string{"branch." + branch + ".pushRemote", "remote.pushDefault", "branch." + branch + ".remote"} {
		// git lists the last part of a key in lower case
		i := strings.LastIndex(key, ".")
		if r := strings.TrimSpace(all[key[:i+1]+strings.ToLower(key[i+1:])]); r != "" && r != "." && !strings.HasPrefix(r, "-") {
			return r
		}
	}
	return remoteName(repo)
}

// noUpstream describes a branch that cannot be pulled yet.
func noUpstream(repo, branch string) *Problem {
	remote := publishRemote(repo, branch)
	if remote == "" {
		return &Problem{"No remote is set up", "Add one in the console: git remote add origin <address>", "", []Fix{}}
	}
	p := Problem{"This branch is not linked to a remote branch", "It exists only on this PC. Publish it to put it on GitHub.", "", []Fix{fixPublish}}
	if refExists(repo, "refs/remotes/"+remote+"/"+branch) {
		p.Help = "A branch with the same name exists on the remote. Link them to pull from it."
		p.Details = fmt.Sprintf("%s/%s", remote, branch)
		p.Fixes = []Fix{fixTrack}
	}
	return &p
}
