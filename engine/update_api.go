package main

import (
	"context"
	_ "embed"
	"errors"
	"path/filepath"
	"sync/atomic"

	"ghm/internal/update"
)

// The public update key. It stays empty until the release key is made (see docs/RELEASE-POLICY.md), and then
// updates are switched off with a clear message. The private key is never in the repository.
//
//go:embed update-pubkey.txt
var updatePubKey string

const (
	updateURL         = "https://github.com/hamdiRH/Repodeck/releases/latest/download/update.json"
	updateAssetPrefix = "https://github.com/hamdiRH/Repodeck/releases/download/"
)

// updateConfig is a variable so tests can point it at their own server.
var updateConfig = func() (update.Config, error) {
	pub, err := update.ParsePublicKey(updatePubKey)
	if err != nil {
		return update.Config{}, err
	}
	return update.Config{URL: updateURL, Pub: pub, AssetPrefix: updateAssetPrefix}, nil
}

func updateDir() string { return filepath.Join(filepath.Dir(configPath()), "updates") }

// updateKind accepts only the two install kinds; the window says which one this is.
func updateKind(k string) (string, error) {
	switch k {
	case update.KindSetup, update.KindPortable:
		return k, nil
	}
	return "", errors.New(`kind must be "setup" or "portable"`)
}

// How far the running download is. Read by update-progress, which does not take the lock.
var updateProg struct {
	active      atomic.Bool
	done, total atomic.Int64
}

func updateProgress() map[string]any {
	return map[string]any{"active": updateProg.active.Load(), "done": updateProg.done.Load(), "total": updateProg.total.Load()}
}

// updateCheck answers "is there a newer version?". Problems are reported as data, not as errors,
// so the window can show a calm message instead of a failure.
func updateCheck(ctx context.Context, q request) (map[string]any, error) {
	kind, err := updateKind(q.Kind)
	if err != nil {
		return nil, err
	}
	if channel == "dev" {
		return map[string]any{"enabled": false, "reason": "This is a local development build, it does not check for updates.", "current": version}, nil
	}
	cfg, err := updateConfig()
	if errors.Is(err, update.ErrNoKey) {
		return map[string]any{"enabled": false, "reason": "Updates are not switched on in this build yet.", "current": version}, nil
	}
	if err != nil {
		return nil, err
	}
	r, err := cfg.Check(ctx, version, kind)
	if err != nil {
		return map[string]any{"enabled": true, "failed": true, "reason": err.Error(), "current": version}, nil
	}
	return map[string]any{"enabled": true, "available": r.Available, "current": r.Current, "latest": r.Latest, "notes": r.Notes, "publishedAt": r.PublishedAt, "asset": r.Asset}, nil
}

// updateDownload downloads and verifies the update. The caller never gives an address: it is read again from
// the signed update.json, so a window (or anything that reaches the API) cannot make the engine fetch other things.
func updateDownload(ctx context.Context, q request) (map[string]any, error) {
	kind, err := updateKind(q.Kind)
	if err != nil {
		return nil, err
	}
	if channel == "dev" {
		return nil, errors.New("a local development build does not install updates")
	}
	cfg, err := updateConfig()
	if err != nil {
		return nil, errors.New("updates are not switched on in this build yet")
	}
	cfg.OnProgress = func(done, total int64) { updateProg.done.Store(done); updateProg.total.Store(total) }
	updateProg.done.Store(0)
	updateProg.total.Store(0)
	updateProg.active.Store(true)
	defer updateProg.active.Store(false)
	path, r, err := cfg.Download(ctx, version, kind, updateDir())
	if err != nil {
		return nil, err
	}
	return map[string]any{"path": path, "version": r.Latest, "sha256": r.Asset.SHA256}, nil
}
