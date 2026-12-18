// Package update checks for a newer Repodeck and downloads it safely.
//
// The release publishes one small file, update.json. It holds a payload (version, notes, and for each kind of
// install the file name, address, size and SHA-256) and an Ed25519 signature made with the update key.
// Only the public key is inside the app. Nothing is trusted before the signature is checked, and a downloaded
// file is only kept when its size and SHA-256 match the signed values.
package update

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	MaxManifest = 1 << 20   // update.json is small; refuse anything bigger
	MaxAsset    = 300 << 20 // refuse files bigger than 300 MB
	sigPrefix   = "repodeck-update-v1\n"
)

// Kinds of install. Each has its own file in a release.
const (
	KindSetup    = "setup"
	KindPortable = "portable"
)

var (
	ErrNoKey = errors.New("no update key is built into this version")
	semver   = regexp.MustCompile(`^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`)
	nameRe   = map[string]*regexp.Regexp{
		KindSetup:    regexp.MustCompile(`^Repodeck-Setup-v([0-9.]+)-build[0-9]+-[0-9a-f]{7}\.exe$`),
		KindPortable: regexp.MustCompile(`^Repodeck-Portable-v([0-9.]+)-build[0-9]+-[0-9a-f]{7}\.exe$`),
	}
)

type Asset struct {
	Name   string `json:"name"`
	URL    string `json:"url"`
	SHA256 string `json:"sha256"`
	Size   int64  `json:"size"`
}

type Payload struct {
	Schema      int              `json:"schema"`
	Version     string           `json:"version"`
	Notes       string           `json:"notes"`
	PublishedAt string           `json:"publishedAt"`
	Assets      map[string]Asset `json:"assets"`
}

type envelope struct {
	Payload   string `json:"payload"`   // base64 of the payload JSON, exactly the bytes that were signed
	Signature string `json:"signature"` // base64 Ed25519 signature
}

// GenerateKey makes a new update key pair. Both values are base64 text. Keep the private one secret.
func GenerateKey() (public, private string, err error) {
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		return "", "", err
	}
	return base64.StdEncoding.EncodeToString(pub), base64.StdEncoding.EncodeToString(priv.Seed()), nil
}

// decodeKey reads base64 with or without the trailing "=" padding (a copied key often loses it).
func decodeKey(s string) ([]byte, error) {
	return base64.RawStdEncoding.DecodeString(strings.TrimRight(strings.TrimSpace(s), "="))
}

// ParsePublicKey reads the base64 public key. Empty text gives ErrNoKey.
func ParsePublicKey(s string) (ed25519.PublicKey, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil, ErrNoKey
	}
	b, err := decodeKey(s)
	if err != nil || len(b) != ed25519.PublicKeySize {
		return nil, errors.New("the update public key is not valid")
	}
	return ed25519.PublicKey(b), nil
}

// ParsePrivateKey reads the base64 private key (the 32 byte seed made by GenerateKey).
func ParsePrivateKey(s string) (ed25519.PrivateKey, error) {
	b, err := decodeKey(s)
	if err != nil || len(b) != ed25519.SeedSize {
		return nil, errors.New("the update private key is not valid")
	}
	return ed25519.NewKeyFromSeed(b), nil
}

// Seal signs a payload and returns the bytes of update.json.
func Seal(priv ed25519.PrivateKey, p Payload) ([]byte, error) {
	raw, err := json.Marshal(p)
	if err != nil {
		return nil, err
	}
	sig := ed25519.Sign(priv, append([]byte(sigPrefix), raw...))
	return json.MarshalIndent(envelope{
		Payload:   base64.StdEncoding.EncodeToString(raw),
		Signature: base64.StdEncoding.EncodeToString(sig),
	}, "", "  ")
}

// Open checks the signature first, then reads and checks the payload.
func Open(data []byte, pub ed25519.PublicKey) (*Payload, error) {
	var env envelope
	if err := json.Unmarshal(data, &env); err != nil {
		return nil, errors.New("update.json is not valid")
	}
	raw, err1 := base64.StdEncoding.DecodeString(env.Payload)
	sig, err2 := base64.StdEncoding.DecodeString(env.Signature)
	if err1 != nil || err2 != nil || len(sig) != ed25519.SignatureSize {
		return nil, errors.New("update.json is not valid")
	}
	if !ed25519.Verify(pub, append([]byte(sigPrefix), raw...), sig) {
		return nil, errors.New("the update signature is wrong, the update was not used")
	}
	var p Payload
	if err := json.Unmarshal(raw, &p); err != nil {
		return nil, errors.New("update.json is not valid")
	}
	return &p, nil
}

func parseVer(v string) ([3]int, error) {
	var out [3]int
	m := semver.FindStringSubmatch(v)
	if m == nil {
		return out, fmt.Errorf("%q is not a version like 1.2.3", v)
	}
	for i := 0; i < 3; i++ {
		n, err := strconv.Atoi(m[i+1])
		if err != nil {
			return out, err
		}
		out[i] = n
	}
	return out, nil
}

// Newer reports whether candidate is a higher version than current.
func Newer(candidate, current string) (bool, error) {
	a, err := parseVer(candidate)
	if err != nil {
		return false, err
	}
	b, err := parseVer(current)
	if err != nil {
		return false, err
	}
	for i := 0; i < 3; i++ {
		if a[i] != b[i] {
			return a[i] > b[i], nil
		}
	}
	return false, nil
}

// Config says where updates come from. The app fills it in; tests give their own server.
type Config struct {
	URL         string                  // address of update.json
	Pub         ed25519.PublicKey       // the update key built into the app
	AssetPrefix string                  // every file address must start with this, e.g. https://github.com/OWNER/REPO/releases/download/
	Client      *http.Client            // nil = a safe default (https only, GitHub hosts only)
	OnProgress  func(done, total int64) // optional: called while a file downloads, so the window can show a bar
}

type Result struct {
	Available   bool   `json:"available"`
	Current     string `json:"current"`
	Latest      string `json:"latest"`
	Notes       string `json:"notes,omitempty"`
	PublishedAt string `json:"publishedAt,omitempty"`
	Asset       *Asset `json:"asset,omitempty"`
}

func githubHost(h string) bool {
	return h == "github.com" || strings.HasSuffix(h, ".githubusercontent.com")
}

func (c Config) client() *http.Client {
	if c.Client != nil {
		return c.Client
	}
	return &http.Client{
		Timeout: 10 * time.Minute,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) > 5 || req.URL.Scheme != "https" || !githubHost(req.URL.Hostname()) {
				return fmt.Errorf("refusing to follow a redirect to %s", req.URL.Host)
			}
			return nil
		},
	}
}

func (c Config) get(ctx context.Context, address string, limit int64) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Repodeck-updater")
	resp, err := c.client().Do(req)
	if err != nil {
		return nil, fmt.Errorf("cannot reach the update server: %w", err)
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return nil, fmt.Errorf("the update server answered %d", resp.StatusCode)
	}
	if resp.ContentLength > limit {
		resp.Body.Close()
		return nil, errors.New("the file is bigger than allowed")
	}
	return resp.Body, nil
}

func (c Config) validate(p *Payload, kind string) (*Asset, error) {
	if p.Schema != 1 {
		return nil, fmt.Errorf("update.json schema %d is not supported by this version", p.Schema)
	}
	if _, err := parseVer(p.Version); err != nil {
		return nil, err
	}
	re, ok := nameRe[kind]
	if !ok {
		return nil, fmt.Errorf("unknown install kind %q", kind)
	}
	a, ok := p.Assets[kind]
	if !ok {
		return nil, fmt.Errorf("this release has no %s file", kind)
	}
	m := re.FindStringSubmatch(a.Name)
	if m == nil || m[1] != p.Version {
		return nil, errors.New("the file name does not match the release version")
	}
	if a.URL != c.AssetPrefix+"v"+p.Version+"/"+a.Name {
		return nil, errors.New("the file address is not the expected release address")
	}
	if u, err := url.Parse(a.URL); err != nil || u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("the file address is not valid")
	}
	if b, err := hex.DecodeString(a.SHA256); err != nil || len(b) != sha256.Size {
		return nil, errors.New("the file checksum is not valid")
	}
	if a.Size <= 0 || a.Size > MaxAsset {
		return nil, errors.New("the file size is not valid")
	}
	return &a, nil
}

// Check reads update.json, verifies it, and says whether a newer version exists for this kind of install.
func (c Config) Check(ctx context.Context, current, kind string) (*Result, error) {
	if len(c.Pub) != ed25519.PublicKeySize {
		return nil, ErrNoKey
	}
	if _, err := parseVer(current); err != nil {
		return nil, err
	}
	body, err := c.get(ctx, c.URL, MaxManifest)
	if err != nil {
		return nil, err
	}
	defer body.Close()
	data, err := io.ReadAll(io.LimitReader(body, MaxManifest+1))
	if err != nil {
		return nil, fmt.Errorf("cannot read the update information: %w", err)
	}
	if len(data) > MaxManifest {
		return nil, errors.New("update.json is bigger than allowed")
	}
	p, err := Open(data, c.Pub)
	if err != nil {
		return nil, err
	}
	a, err := c.validate(p, kind)
	if err != nil {
		return nil, err
	}
	newer, err := Newer(p.Version, current)
	if err != nil {
		return nil, err
	}
	r := &Result{Available: newer, Current: current, Latest: p.Version, PublishedAt: p.PublishedAt}
	if newer {
		r.Notes, r.Asset = p.Notes, a
	}
	return r, nil
}

// Download checks for an update again (it never trusts an address from the caller), then downloads the file
// into dir, checks size and SHA-256, and returns its path. A file that does not match is deleted.
func (c Config) Download(ctx context.Context, current, kind, dir string) (string, *Result, error) {
	r, err := c.Check(ctx, current, kind)
	if err != nil {
		return "", nil, err
	}
	if !r.Available {
		return "", r, errors.New("there is no newer version to download")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", r, fmt.Errorf("cannot create %s: %w", dir, err)
	}
	final := filepath.Join(dir, r.Asset.Name)
	if ok, _ := fileMatches(final, r.Asset); ok { // already downloaded and intact
		return final, r, nil
	}
	body, err := c.get(ctx, r.Asset.URL, r.Asset.Size)
	if err != nil {
		return "", r, err
	}
	defer body.Close()
	part := final + ".part"
	f, err := os.OpenFile(part, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return "", r, fmt.Errorf("cannot write %s: %w", part, err)
	}
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, h, &countWriter{total: r.Asset.Size, on: c.OnProgress}), io.LimitReader(body, r.Asset.Size+1))
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(part)
		return "", r, fmt.Errorf("download failed: %w", err)
	}
	if n != r.Asset.Size || subtle.ConstantTimeCompare([]byte(hex.EncodeToString(h.Sum(nil))), []byte(strings.ToLower(r.Asset.SHA256))) != 1 {
		os.Remove(part)
		return "", r, errors.New("the downloaded file does not match its signed checksum and was deleted")
	}
	if err := os.Rename(part, final); err != nil {
		os.Remove(part)
		return "", r, fmt.Errorf("cannot place %s: %w", final, err)
	}
	removeOthers(dir, filepath.Base(final))
	return final, r, nil
}

// countWriter tells the caller how many bytes have arrived (at most about twenty times for a file, not for every chunk).
type countWriter struct {
	done, total, last int64
	on                func(done, total int64)
}

func (w *countWriter) Write(p []byte) (int, error) {
	w.done += int64(len(p))
	if w.on != nil && (w.done == w.total || w.done-w.last >= w.total/20) {
		w.last = w.done
		w.on(w.done, w.total)
	}
	return len(p), nil
}

func fileMatches(path string, a *Asset) (bool, error) {
	st, err := os.Stat(path)
	if err != nil || st.Size() != a.Size {
		return false, err
	}
	f, err := os.Open(path)
	if err != nil {
		return false, err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return false, err
	}
	return hex.EncodeToString(h.Sum(nil)) == strings.ToLower(a.SHA256), nil
}

func removeOthers(dir, keep string) {
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		if n := e.Name(); n != keep && (strings.HasSuffix(n, ".exe") || strings.HasSuffix(n, ".part")) {
			os.Remove(filepath.Join(dir, n))
		}
	}
}
