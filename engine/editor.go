package main

import (
	"errors"
	"path/filepath"
	"slices"
	"strings"
)

// editorKind is the editor the Open in editor button starts. VS Code until another one is chosen.
func editorKind(c Config) string {
	if c.Editor == "" {
		return "code"
	}
	return c.Editor
}

// checkEditor validates an editor choice. A custom editor must be the full path of a program that exists.
func checkEditor(kind, path string) (string, string, error) {
	if !slices.Contains([]string{"code", "cursor", "custom"}, kind) {
		return "", "", errors.New("unknown editor")
	}
	path = strings.Trim(strings.TrimSpace(path), `"`)
	if kind != "custom" {
		return kind, "", nil
	}
	if path == "" {
		return "", "", errors.New("choose the program of your editor")
	}
	if !filepath.IsAbs(path) {
		return "", "", errors.New("the editor must be given with its full path")
	}
	if !isFile(path) {
		return "", "", errors.New("the editor program was not found: " + path)
	}
	return kind, path, nil
}
