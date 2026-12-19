//go:build !windows

package main

import (
	"errors"
	"fmt"
	"os/exec"
	"syscall"
)

func shellCommand(command string) *exec.Cmd {
	c := exec.Command("sh", "-c", command)
	c.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	return c
}

func killTree(c *exec.Cmd) { syscall.Kill(-c.Process.Pid, syscall.SIGKILL) }

func hide(*exec.Cmd) {}

func openWindow(url string) error { fmt.Println(url); return nil }

func drives() []string { return []string{"/"} }

func console(title, command, dir string, env []string) error {
	fmt.Println("console:", title, command, dir)
	return nil
}

func openTerminal(kind, cmderPath, user, token, dir string) error {
	fmt.Println("terminal:", kind, user, dir)
	return nil
}

func openEditor(kind, exePath, target string) error {
	fmt.Println("editor:", kind, exePath, target)
	return nil
}

func openApp(app, target string) error {
	fmt.Println("open:", app, target)
	return nil
}

func autostart() bool { return false }

func setAutostart(bool) error { return errors.New("only available on Windows") }
