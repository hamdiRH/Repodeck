package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"
)

const consoleLimit = 200_000

// shell is the scrolling output of one project: the app's own Git commands and the user's.
type shell struct {
	sync.Mutex
	text    []byte
	dropped int // bytes removed from the front
	running *exec.Cmd
}

var shells sync.Map

func shellFor(repo string) *shell {
	s, _ := shells.LoadOrStore(repo, &shell{})
	return s.(*shell)
}

func (s *shell) Write(p []byte) (int, error) {
	s.Lock()
	defer s.Unlock()
	s.text = append(s.text, p...)
	if over := len(s.text) - consoleLimit; over > 0 {
		s.text = s.text[over:]
		s.dropped += over
	}
	return len(p), nil
}

// since returns the output after offset.
func (s *shell) since(offset int) map[string]any {
	s.Lock()
	defer s.Unlock()
	i := min(max(offset-s.dropped, 0), len(s.text))
	return map[string]any{"text": scrub(strings.ToValidUTF8(string(s.text[i:]), "?")), "offset": s.dropped + len(s.text), "running": s.running != nil}
}

func logGit(repo string, args []string, out string, err error) {
	line := "$ git " + strings.Join(args, " ") + "\n"
	if out = strings.TrimSpace(out); out != "" {
		line += out + "\n"
	}
	if err != nil {
		line += "[failed]\n" + err.Error() + "\n"
	}
	fmt.Fprint(shellFor(repo), scrub(line))
}

// start runs a command typed by the user in the project folder. There is no keyboard input.
func start(repo, command string, env []string) error {
	command = strings.TrimSpace(command)
	if command == "" || strings.ContainsAny(command, "\r\n\x00") {
		return errors.New("type one command")
	}
	s := shellFor(repo)
	c := shellCommand(command)
	c.Dir = repo
	// Fail quickly instead of waiting for a prompt, editor or pager that cannot be shown.
	c.Env = append(env, "GIT_TERMINAL_PROMPT=0", "GIT_EDITOR=false", "GIT_PAGER=cat", "PAGER=cat", "GH_PAGER=cat", "GH_PROMPT_DISABLED=1")
	c.Stdout, c.Stderr = s, s
	c.WaitDelay = 2 * time.Second
	s.Lock()
	if s.running != nil {
		s.Unlock()
		return errors.New("a command is already running, press Stop first")
	}
	s.running = c
	s.Unlock()
	fmt.Fprintf(s, "> %s\n", command)
	if err := c.Start(); err != nil {
		s.Lock()
		s.running = nil
		s.Unlock()
		return err
	}
	go func() {
		err := c.Wait()
		if err != nil {
			fmt.Fprintf(s, "[%v]\n", err)
		}
		s.Lock()
		s.running = nil
		s.Unlock()
	}()
	return nil
}

func stop(repo string) {
	s := shellFor(repo)
	s.Lock()
	c := s.running
	s.Unlock()
	if c != nil && c.Process != nil {
		killTree(c)
	}
}

// consoleEnv makes gh in the console use the project's account, when it has a login.
func consoleEnv(repo string) []string {
	env := os.Environ()
	id, ok := get(repo, "ghmanager.account")
	if !ok {
		id, _ = get("", "ghmanager.account")
	}
	mu.Lock()
	c, _ := loadConfig()
	mu.Unlock()
	if p, err := find(c, id); err == nil && userRe.MatchString(p.Username) {
		if token, err := run(10*time.Second, "gh", "auth", "token", "--hostname", "github.com", "--user", p.Username); err == nil {
			return terminalEnv(env, token)
		}
	}
	return env
}
