package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
)

// The program Git. When it is not on the PATH, the person can choose git.exe by hand (card "Git was not found").
// The choice is kept in the config and put in front of the PATH of this process, so every Git call finds it.

var (
	pathMu   sync.Mutex
	basePath = os.Getenv("PATH") // the PATH as Windows gave it to us
	appliedG string
)

// applyGitExe puts the folder of the chosen git.exe in front of the PATH, or restores the original PATH when none is chosen.
func applyGitExe(exe string) {
	pathMu.Lock()
	defer pathMu.Unlock()
	if exe == appliedG {
		return
	}
	appliedG = exe
	if exe == "" {
		os.Setenv("PATH", basePath)
		return
	}
	os.Setenv("PATH", filepath.Dir(exe)+string(os.PathListSeparator)+basePath)
}

// gitFound says whether a Git program can be started now.
func gitFound() bool {
	_, err := exec.LookPath("git")
	return err == nil
}

// checkGitExe validates a chosen program: a full path to a file that answers "git version". "" clears the choice.
func checkGitExe(path string) (string, error) {
	path = strings.Trim(strings.TrimSpace(path), `"`)
	if path == "" {
		return "", nil
	}
	if !filepath.IsAbs(path) {
		return "", errors.New("give git.exe with its full path")
	}
	if !isFile(path) {
		return "", errors.New("the file was not found: " + path)
	}
	out, err := run(15e9, path, "--version")
	if err != nil || !strings.Contains(strings.ToLower(out), "git version") {
		return "", errors.New("that file is not Git: it did not answer \"git version\"")
	}
	return path, nil
}
