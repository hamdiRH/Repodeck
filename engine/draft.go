package main

import (
	"errors"
	"os"
	"slices"
	"strings"
)

// draftActions are the sign-in steps of the "Add account" dialog. They run before the account is saved,
// because saving needs the commit name, email and colour that come in later steps. They only use the
// username (and for the SSH test, the key file) from the request; nothing is stored.
var draftActions = []string{"login", "gh-login", "keygen", "test-ssh", "verify"}

// accountFor returns the account an action works on. With no account id, a sign-in action uses a
// temporary account built from the request. The second result says it is temporary.
func accountFor(c Config, name string, q request) (Profile, bool, error) {
	if q.ID != "" || !slices.Contains(draftActions, name) {
		p, err := find(c, q.ID)
		return p, false, err
	}
	d := Profile{Username: strings.TrimSpace(q.Profile.Username), Email: strings.TrimSpace(q.Profile.Email), SSHKey: strings.Trim(strings.TrimSpace(q.Profile.SSHKey), `"`)}
	if !userRe.MatchString(d.Username) {
		return Profile{}, false, errors.New("enter the GitHub username (not the email)")
	}
	if strings.ContainsAny(d.Email+d.SSHKey, "\r\n\x00") {
		return Profile{}, false, errors.New("fields cannot contain line breaks")
	}
	if d.SSHKey != "" {
		if s, err := os.Stat(d.SSHKey); err != nil || s.IsDir() {
			return Profile{}, false, errors.New("SSH key file not found: " + d.SSHKey)
		}
		if strings.HasSuffix(d.SSHKey, ".pub") {
			return Profile{}, false, errors.New("choose the private key, not the .pub file")
		}
	}
	return d, true, nil
}
