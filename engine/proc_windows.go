package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
)

// hide stops console windows from flashing when we run git.
func hide(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}

func openWindow(url string) error {
	for _, base := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LocalAppData")} {
		for _, rel := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
			p := filepath.Join(base, rel)
			if _, err := os.Stat(p); base != "" && err == nil {
				return exec.Command(p, "--app="+url, "--window-size=1150,780").Start()
			}
		}
	}
	return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}

func drives() (out []string) {
	for l := 'C'; l <= 'Z'; l++ {
		p := string(l) + `:\`
		if _, err := os.Stat(p); err == nil {
			out = append(out, p)
		}
	}
	return
}

// console opens a visible terminal. "start" gives the new window its own input and output,
// which a windowless app cannot pass on. command must only contain trusted text.
func console(title, command, dir string, env []string) error {
	c := exec.Command("cmd.exe")
	c.SysProcAttr = &syscall.SysProcAttr{CmdLine: `cmd.exe /c start "` + title + `" cmd.exe /k "` + command + `"`,
		HideWindow: true, CreationFlags: 0x08000000}
	c.Dir, c.Env = dir, env
	return c.Run()
}

func findWT() string {
	if p, err := exec.LookPath("wt.exe"); err == nil {
		return p
	}
	// wt.exe is an app alias, which a normal file check can miss.
	p := filepath.Join(os.Getenv("LocalAppData"), `Microsoft\WindowsApps\wt.exe`)
	if _, err := os.Lstat(p); err == nil {
		return p
	}
	return ""
}

// openTerminal opens the chosen terminal in dir, signed in to gh as user.
func openTerminal(kind, cmderPath, user, token, dir string) error {
	if kind == "cmder" {
		exe := findCmder(cmderPath)
		if exe == "" {
			return errors.New("Cmder.exe was not found. Enter its folder next to the terminal choice")
		}
		// A new Cmder instance inherits our environment.
		c := exec.Command(exe, "/START", dir)
		c.Env = terminalEnv(os.Environ(), token)
		return c.Start()
	}
	script, err := writeScript(user)
	if err != nil {
		return err
	}
	if kind == "wt" || kind == "" || kind == "auto" {
		if wt := findWT(); wt != "" {
			return exec.Command(wt, wtArgs(dir, script)...).Start()
		}
		if kind == "wt" {
			return errors.New("Windows Terminal was not found. Install it from the Microsoft Store or choose another terminal")
		}
	}
	return console("GitHub - "+user, `call "`+script+`"`, dir, os.Environ())
}

func findVSCode() string {
	tries := []string{
		filepath.Join(os.Getenv("LocalAppData"), `Programs\Microsoft VS Code\Code.exe`),
		filepath.Join(os.Getenv("ProgramFiles"), `Microsoft VS Code\Code.exe`),
	}
	if p, err := exec.LookPath("code.cmd"); err == nil {
		tries = append(tries, filepath.Join(filepath.Dir(p), "..", "Code.exe"))
	}
	for _, t := range tries {
		if filepath.IsAbs(t) && isFile(t) {
			return t
		}
	}
	return ""
}

// shellCommand runs one line with cmd, with UTF-8 output. /s keeps the user's own quotes.
func shellCommand(command string) *exec.Cmd {
	c := exec.Command("cmd.exe")
	c.SysProcAttr = &syscall.SysProcAttr{CmdLine: `cmd.exe /d /s /c "chcp 65001>nul & ` + command + `"`,
		HideWindow: true, CreationFlags: 0x08000000}
	return c
}

func killTree(c *exec.Cmd) {
	k := exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(c.Process.Pid))
	hide(k)
	k.Run()
}

// findCursor looks for the Cursor editor in its usual places.
func findCursor() string {
	tries := []string{filepath.Join(os.Getenv("LocalAppData"), `Programs\cursor\Cursor.exe`), filepath.Join(os.Getenv("ProgramFiles"), `Cursor\Cursor.exe`)}
	if p, err := exec.LookPath("cursor.exe"); err == nil {
		tries = append(tries, p)
	}
	for _, t := range tries {
		if filepath.IsAbs(t) && isFile(t) {
			return t
		}
	}
	return ""
}

// openEditor starts the chosen editor on a project folder.
func openEditor(kind, exePath, target string) error {
	var exe string
	switch kind {
	case "cursor":
		if exe = findCursor(); exe == "" {
			return errors.New("Cursor was not found")
		}
	case "custom":
		if !isFile(exePath) {
			return errors.New("the editor program was not found: " + exePath)
		}
		exe = exePath
	default:
		if exe = findVSCode(); exe == "" {
			return errors.New("VS Code was not found")
		}
	}
	return exec.Command(exe, target).Start()
}

func openApp(app, target string) error {
	switch app {
	case "code":
		exe := findVSCode()
		if exe == "" {
			return errors.New("VS Code was not found")
		}
		return exec.Command(exe, target).Start()
	case "explorer":
		return exec.Command("explorer.exe", target).Start()
	}
	return exec.Command("rundll32", "url.dll,FileProtocolHandler", target).Start()
}

const runKey = `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`

// autostart reports whether the app starts with Windows.
func autostart() bool {
	c := exec.Command("reg", "query", runKey, "/v", "GitHubAccountManager")
	hide(c)
	return c.Run() == nil
}

func setAutostart(on bool) error {
	args := []string{"delete", runKey, "/v", "GitHubAccountManager", "/f"}
	if on {
		exe, err := autostartExe()
		if err != nil {
			return err
		}
		args = []string{"add", runKey, "/v", "GitHubAccountManager", "/t", "REG_SZ", "/d", autostartCommand(exe), "/f"}
	} else if !autostart() {
		return nil
	}
	c := exec.Command("reg", args...)
	hide(c)
	if err := c.Run(); err != nil {
		return errors.New("Windows refused the change")
	}
	return nil
}
