package main

import "fmt"

// Set by the build with: -ldflags "-X main.version=... -X main.buildNumber=... -X main.buildCommit=... -X main.channel=..."
// The defaults are what a local `go build` shows. version must equal the VERSION file (checked by scripts/check_repo.py).
var (
	version     = "0.5.0"
	buildNumber = "0"
	buildCommit = "dev"
	channel     = "dev" // dev, staging or stable
)

// buildID is the text shown next to the app title, e.g. "v0.2.0 · build 57 · a1b2c3d".
// A staging build adds " · staging". A local build shows "v0.2.0 · dev".
func buildID() string {
	return buildIDFor(version, buildNumber, buildCommit, channel)
}

func buildIDFor(ver, number, sha, ch string) string {
	if number == "" || number == "0" || sha == "" || sha == "dev" {
		return fmt.Sprintf("v%s · dev", ver)
	}
	if len(sha) > 7 {
		sha = sha[:7]
	}
	id := fmt.Sprintf("v%s · build %s · %s", ver, number, sha)
	if ch == "staging" {
		id += " · staging"
	}
	return id
}
