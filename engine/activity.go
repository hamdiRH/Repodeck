package main

import (
	"bytes"
	"context"
	"errors"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	activityKeep   = 200    // commands remembered per project
	activityOutput = 40_000 // bytes of output kept per command (the end of it)
)

// lockedBuf is a buffer that can be read while Git is still writing to it.
type lockedBuf struct {
	sync.Mutex
	b bytes.Buffer
}

func (l *lockedBuf) Write(p []byte) (int, error) {
	l.Lock()
	defer l.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuf) String() string {
	l.Lock()
	defer l.Unlock()
	return l.b.String()
}

// Activity is one Git command that Repodeck ran for the user.
type Activity struct {
	ID      int    `json:"id"`
	Command string `json:"command"`
	Started string `json:"started"`
	Ms      int    `json:"ms"`
	Status  string `json:"status"` // running, ok, failed or stopped
	Bytes   int    `json:"bytes"`  // size of the output, so the screen knows when it changed

	started time.Time
	output  string
	cancel  context.CancelFunc
	out     *lockedBuf
	errOut  *lockedBuf
	stopped bool
}

type activityLog struct {
	sync.Mutex
	next int
	list []*Activity
}

var activities sync.Map

func activityFor(repo string) *activityLog {
	a, _ := activities.LoadOrStore(repo, &activityLog{})
	return a.(*activityLog)
}

// quoteArg shows an argument the way a person would type it.
func quoteArg(a string) string {
	if a == "" || strings.ContainsAny(a, " \t\"'") {
		return `"` + strings.ReplaceAll(a, `"`, `\"`) + `"`
	}
	return a
}

func commandText(args []string) string {
	parts := make([]string, len(args))
	for i, a := range args {
		parts[i] = quoteArg(a)
	}
	return scrub("git " + strings.Join(parts, " "))
}

// tail keeps the last n bytes without cutting a character in half.
func tail(s string, n int) string {
	if len(s) <= n {
		return s
	}
	s = s[len(s)-n:]
	for len(s) > 0 && !utf8.RuneStart(s[0]) {
		s = s[1:]
	}
	return "…\n" + s
}

func (l *activityLog) begin(args []string, cancel context.CancelFunc, out, errOut *lockedBuf) *Activity {
	l.Lock()
	defer l.Unlock()
	l.next++
	now := time.Now()
	a := &Activity{ID: l.next, Command: commandText(args), Started: now.UTC().Format(time.RFC3339), Status: "running", started: now, cancel: cancel, out: out, errOut: errOut}
	l.list = append(l.list, a)
	if over := len(l.list) - activityKeep; over > 0 {
		l.list = l.list[over:]
	}
	return a
}

// finish records how the command ended. A nil entry (a command that is not logged) is ignored.
func (l *activityLog) finish(a *Activity, err error, timedOut bool, limit time.Duration) {
	if a == nil {
		return
	}
	l.Lock()
	defer l.Unlock()
	text := a.out.String() + a.errOut.String()
	switch {
	case a.stopped:
		a.Status = "stopped"
		text += "\nStopped by you."
	case timedOut:
		a.Status = "failed"
		text += "\nTook longer than " + limit.String() + " and was stopped."
	case err != nil:
		a.Status = "failed"
		if !strings.Contains(text, err.Error()) {
			text += "\n" + err.Error()
		}
	default:
		a.Status = "ok"
	}
	a.output = tail(scrub(strings.ToValidUTF8(strings.TrimSpace(text), "?")), activityOutput)
	a.Bytes = len(a.output)
	a.Ms = int(time.Since(a.started).Milliseconds())
	a.cancel, a.out, a.errOut = nil, nil, nil
}

// snapshot is the text of a command so far (or all of it, once it has ended).
func (a *Activity) snapshot() string {
	if a.out != nil {
		return tail(scrub(strings.ToValidUTF8(strings.TrimSpace(a.out.String()+a.errOut.String()), "?")), activityOutput)
	}
	return a.output
}

// activityList gives every remembered command, newest last, without the output.
func activityList(repo string) []Activity {
	l := activityFor(repo)
	l.Lock()
	defer l.Unlock()
	out := make([]Activity, 0, len(l.list))
	for _, a := range l.list {
		c := *a
		if a.out != nil {
			c.Ms = int(time.Since(a.started).Milliseconds())
			c.Bytes = len(a.out.String()) + len(a.errOut.String())
		}
		out = append(out, c)
	}
	return out
}

func activityFind(repo string, id int) (*Activity, error) {
	l := activityFor(repo)
	for _, a := range l.list {
		if a.ID == id {
			return a, nil
		}
	}
	return nil, errors.New("this command is no longer in the list")
}

// activityOutputOf gives the text of one command.
func activityOutputOf(repo string, id int) (string, error) {
	l := activityFor(repo)
	l.Lock()
	defer l.Unlock()
	a, err := activityFind(repo, id)
	if err != nil {
		return "", err
	}
	return a.snapshot(), nil
}

// activityStop ends a command that is still running.
func activityStop(repo string, id int) error {
	l := activityFor(repo)
	l.Lock()
	defer l.Unlock()
	a, err := activityFind(repo, id)
	if err != nil {
		return err
	}
	if a.cancel == nil {
		return errors.New("this command has already ended")
	}
	a.stopped = true
	a.cancel()
	return nil
}

// activityClear forgets the commands that have ended.
func activityClear(repo string) {
	l := activityFor(repo)
	l.Lock()
	defer l.Unlock()
	keep := l.list[:0]
	for _, a := range l.list {
		if a.cancel != nil {
			keep = append(keep, a)
		}
	}
	l.list = keep
}

// activityText is the whole log as plain text, oldest first, for Copy log.
func activityText(repo string) string {
	l := activityFor(repo)
	l.Lock()
	defer l.Unlock()
	var b strings.Builder
	for _, a := range l.list {
		b.WriteString("$ " + a.Command + "  [" + a.Status + ", " + strconv.Itoa(a.durationMs()) + " ms]\n")
		if text := a.snapshot(); text != "" {
			b.WriteString(text + "\n")
		}
		b.WriteString("\n")
	}
	return b.String()
}

func (a *Activity) durationMs() int {
	if a.out != nil {
		return int(time.Since(a.started).Milliseconds())
	}
	return a.Ms
}
