//go:build !windows

package main

func startTray(open, quit func()) bool { return false }
func removeTray()                      {}
func firstInstance() bool              { return true }
func focusWindow() bool                { return false }
