//go:build !windows

package main

func startTray(open, quit func()) bool     { return false }
func removeTray()                          {}
func firstInstance() bool                  { return true }
func focusWindow() bool                    { return false }
func focusApp() bool                       { return false }
func setTrayAlert(bool)                    {}
func appFirstInstance() bool               { return true }
func showBalloon(kind, title, text string) {}
