package update

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const setupName = "Repodeck-Setup-v0.3.0-build60-abcdef1.exe"

type fixture struct {
	srv      *httptest.Server
	cfg      Config
	priv     ed25519.PrivateKey
	body     []byte
	manifest []byte
	hits     map[string]int
}

func newFixture(t *testing.T, mutate func(p *Payload, body []byte, f *fixture)) *fixture {
	t.Helper()
	pub, priv, _ := ed25519.GenerateKey(nil)
	f := &fixture{priv: priv, body: []byte("pretend this is the installer"), hits: map[string]int{}}
	mux := http.NewServeMux()
	f.srv = httptest.NewServer(mux)
	t.Cleanup(f.srv.Close)
	sum := sha256.Sum256(f.body)
	prefix := f.srv.URL + "/dl/"
	p := &Payload{Schema: 1, Version: "0.3.0", Notes: "Faster start", PublishedAt: "2026-12-10T10:00:00Z", Assets: map[string]Asset{
		KindSetup: {Name: setupName, URL: prefix + "v0.3.0/" + setupName, SHA256: hex.EncodeToString(sum[:]), Size: int64(len(f.body))},
	}}
	if mutate != nil {
		mutate(p, f.body, f)
	}
	var err error
	if f.manifest == nil {
		if f.manifest, err = Seal(priv, *p); err != nil {
			t.Fatal(err)
		}
	}
	mux.HandleFunc("/update.json", func(w http.ResponseWriter, r *http.Request) { f.hits["manifest"]++; w.Write(f.manifest) })
	mux.HandleFunc("/dl/v0.3.0/"+setupName, func(w http.ResponseWriter, r *http.Request) { f.hits["file"]++; w.Write(f.body) })
	f.cfg = Config{URL: f.srv.URL + "/update.json", Pub: pub, AssetPrefix: prefix, Client: f.srv.Client()}
	return f
}

func TestNewer(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{{"0.3.0", "0.2.0", true}, {"0.2.0", "0.2.0", false}, {"0.2.0", "0.3.0", false}, {"1.0.0", "0.9.9", true}, {"0.10.0", "0.9.0", true}, {"0.2.10", "0.2.9", true}} {
		got, err := Newer(c.a, c.b)
		if err != nil || got != c.want {
			t.Errorf("Newer(%s,%s)=%v,%v want %v", c.a, c.b, got, err, c.want)
		}
	}
	for _, bad := range []string{"", "1.2", "v1.2.3", "1.2.3-rc1", "01.2.3", "1.2.3 "} {
		if _, err := Newer(bad, "0.1.0"); err == nil {
			t.Errorf("%q should be refused", bad)
		}
	}
}

func TestKeysRoundTrip(t *testing.T) {
	pubS, privS, err := GenerateKey()
	if err != nil {
		t.Fatal(err)
	}
	pub, err := ParsePublicKey(pubS)
	if err != nil {
		t.Fatal(err)
	}
	priv, err := ParsePrivateKey(privS)
	if err != nil {
		t.Fatal(err)
	}
	if !priv.Public().(ed25519.PublicKey).Equal(pub) {
		t.Fatal("public and private key do not belong together")
	}
	if _, err := ParsePublicKey("  \n"); err != ErrNoKey {
		t.Fatalf("empty key should be ErrNoKey, got %v", err)
	}
	if _, err := ParsePublicKey("not base64!"); err == nil {
		t.Fatal("garbage must be refused")
	}
	if _, err := ParsePrivateKey(pubS + "AA"); err == nil {
		t.Fatal("wrong length must be refused")
	}
}

func TestKeysAcceptMissingPadding(t *testing.T) {
	pubS, privS, _ := GenerateKey()
	for _, k := range []string{pubS, strings.TrimRight(pubS, "="), " " + pubS + "\n"} {
		if _, err := ParsePublicKey(k); err != nil {
			t.Errorf("public key %q: %v", k, err)
		}
	}
	for _, k := range []string{privS, strings.TrimRight(privS, "=")} {
		if _, err := ParsePrivateKey(k); err != nil {
			t.Errorf("private key %q: %v", k, err)
		}
	}
	if _, err := ParsePublicKey(strings.TrimRight(pubS, "=")[:40]); err == nil {
		t.Error("a cut key must be refused")
	}
}

func TestCheckFindsANewerVersion(t *testing.T) {
	f := newFixture(t, nil)
	r, err := f.cfg.Check(context.Background(), "0.2.0", KindSetup)
	if err != nil {
		t.Fatal(err)
	}
	if !r.Available || r.Latest != "0.3.0" || r.Notes != "Faster start" || r.Asset == nil || r.Asset.Name != setupName {
		t.Fatalf("unexpected result %+v", r)
	}
}

func TestCheckSaysNothingWhenCurrent(t *testing.T) {
	f := newFixture(t, nil)
	for _, cur := range []string{"0.3.0", "0.4.0"} {
		r, err := f.cfg.Check(context.Background(), cur, KindSetup)
		if err != nil || r.Available || r.Asset != nil || r.Notes != "" {
			t.Fatalf("%s: %+v %v", cur, r, err)
		}
	}
}

func TestCheckRefusesAWrongSignature(t *testing.T) {
	f := newFixture(t, nil)
	_, otherPriv, _ := ed25519.GenerateKey(nil)
	var p Payload
	raw, _ := Open(f.manifest, f.cfg.Pub)
	p = *raw
	f.manifest, _ = Seal(otherPriv, p) // signed by somebody else
	if _, err := f.cfg.Check(context.Background(), "0.2.0", KindSetup); err == nil || !strings.Contains(err.Error(), "signature") {
		t.Fatalf("a manifest signed by another key must be refused, got %v", err)
	}
}

func TestCheckRefusesATamperedPayload(t *testing.T) {
	f := newFixture(t, nil)
	f.manifest = []byte(strings.Replace(string(f.manifest), `"payload": "`, `"payload": "AAAA`, 1))
	if _, err := f.cfg.Check(context.Background(), "0.2.0", KindSetup); err == nil {
		t.Fatal("a changed payload must be refused")
	}
}

func TestCheckWithoutAKeyIsClear(t *testing.T) {
	f := newFixture(t, nil)
	f.cfg.Pub = nil
	if _, err := f.cfg.Check(context.Background(), "0.2.0", KindSetup); err != ErrNoKey {
		t.Fatalf("want ErrNoKey, got %v", err)
	}
}

func TestSignedButBadContentIsRefused(t *testing.T) {
	cases := map[string]func(p *Payload, body []byte, f *fixture){
		"address on another host": func(p *Payload, _ []byte, _ *fixture) {
			a := p.Assets[KindSetup]
			a.URL = "https://evil.example/" + setupName
			p.Assets[KindSetup] = a
		},
		"name does not match the version": func(p *Payload, _ []byte, _ *fixture) {
			a := p.Assets[KindSetup]
			a.Name = "Repodeck-Setup-v0.9.0-build60-abcdef1.exe"
			p.Assets[KindSetup] = a
		},
		"name with a path": func(p *Payload, _ []byte, _ *fixture) {
			a := p.Assets[KindSetup]
			a.Name = "..\\..\\evil.exe"
			p.Assets[KindSetup] = a
		},
		"bad checksum text": func(p *Payload, _ []byte, _ *fixture) {
			a := p.Assets[KindSetup]
			a.SHA256 = "zz"
			p.Assets[KindSetup] = a
		},
		"zero size": func(p *Payload, _ []byte, _ *fixture) {
			a := p.Assets[KindSetup]
			a.Size = 0
			p.Assets[KindSetup] = a
		},
		"too big": func(p *Payload, _ []byte, _ *fixture) {
			a := p.Assets[KindSetup]
			a.Size = MaxAsset + 1
			p.Assets[KindSetup] = a
		},
		"unknown schema": func(p *Payload, _ []byte, _ *fixture) { p.Schema = 2 },
		"bad version":    func(p *Payload, _ []byte, _ *fixture) { p.Version = "v0.3" },
		"no file for this kind": func(p *Payload, _ []byte, _ *fixture) {
			delete(p.Assets, KindSetup)
		},
	}
	for name, mutate := range cases {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t, mutate)
			if _, err := f.cfg.Check(context.Background(), "0.2.0", KindSetup); err == nil {
				t.Fatal("must be refused even though the signature is right")
			}
		})
	}
}

func TestUnknownKindIsRefused(t *testing.T) {
	f := newFixture(t, nil)
	if _, err := f.cfg.Check(context.Background(), "0.2.0", "msi"); err == nil {
		t.Fatal("unknown kind must be refused")
	}
}

func TestDownloadKeepsAnIntactFile(t *testing.T) {
	f := newFixture(t, nil)
	dir := filepath.Join(t.TempDir(), "updates")
	path, r, err := f.cfg.Download(context.Background(), "0.2.0", KindSetup, dir)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(path) != setupName || r.Latest != "0.3.0" {
		t.Fatalf("%s %+v", path, r)
	}
	if got, _ := os.ReadFile(path); string(got) != string(f.body) {
		t.Fatal("content differs")
	}
	if _, err := os.Stat(path + ".part"); err == nil {
		t.Fatal("no .part file may stay")
	}
	// a second call reuses the intact file and does not download again
	if _, _, err := f.cfg.Download(context.Background(), "0.2.0", KindSetup, dir); err != nil {
		t.Fatal(err)
	}
	if f.hits["file"] != 1 {
		t.Fatalf("file was downloaded %d times, want 1", f.hits["file"])
	}
}

func TestDownloadDeletesAFileThatDoesNotMatch(t *testing.T) {
	f := newFixture(t, nil)
	f.body = []byte("pretend this is a DIFFERENT installer") // the server now serves other bytes
	dir := t.TempDir()
	_, _, err := f.cfg.Download(context.Background(), "0.2.0", KindSetup, dir)
	if err == nil || !strings.Contains(err.Error(), "checksum") && !strings.Contains(err.Error(), "bigger") {
		t.Fatalf("want a checksum error, got %v", err)
	}
	if entries, _ := os.ReadDir(dir); len(entries) != 0 {
		t.Fatalf("nothing may be left in the folder, found %d file(s)", len(entries))
	}
}

func TestDownloadRemovesOlderFiles(t *testing.T) {
	f := newFixture(t, nil)
	dir := t.TempDir()
	old := filepath.Join(dir, "Repodeck-Setup-v0.2.5-build50-1234567.exe")
	os.WriteFile(old, []byte("old"), 0o600)
	os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("keep"), 0o600)
	if _, _, err := f.cfg.Download(context.Background(), "0.2.0", KindSetup, dir); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(old); err == nil {
		t.Fatal("the older installer should be removed")
	}
	if _, err := os.Stat(filepath.Join(dir, "notes.txt")); err != nil {
		t.Fatal("other files must stay")
	}
}

func TestDownloadWhenNothingIsNewer(t *testing.T) {
	f := newFixture(t, nil)
	if _, _, err := f.cfg.Download(context.Background(), "0.3.0", KindSetup, t.TempDir()); err == nil {
		t.Fatal("nothing to download")
	}
	if f.hits["file"] != 0 {
		t.Fatal("must not download")
	}
}

func TestServerErrorsAreClear(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Error(w, "no", 404) }))
	defer srv.Close()
	pub, _, _ := ed25519.GenerateKey(nil)
	_, err := Config{URL: srv.URL, Pub: pub, AssetPrefix: srv.URL, Client: srv.Client()}.Check(context.Background(), "0.2.0", KindSetup)
	if err == nil || !strings.Contains(err.Error(), "404") {
		t.Fatalf("got %v", err)
	}
}

func TestDefaultClientOnlyFollowsGitHubHttps(t *testing.T) {
	c := Config{}.client()
	for host, ok := range map[string]bool{"https://github.com/x": true, "https://objects.githubusercontent.com/x": true, "https://evil.example/x": false, "http://github.com/x": false, "https://github.com.evil.example/x": false} {
		req, _ := http.NewRequest("GET", host, nil)
		err := c.CheckRedirect(req, nil)
		if (err == nil) != ok {
			t.Errorf("%s: allowed=%v want %v", host, err == nil, ok)
		}
	}
}

func TestDownloadReportsProgressUpToTheWholeFile(t *testing.T) {
	f := newFixture(t, nil)
	var last, total int64
	calls := 0
	f.cfg.OnProgress = func(done, tot int64) { calls++; last, total = done, tot }
	if _, _, err := f.cfg.Download(context.Background(), "0.2.0", KindSetup, t.TempDir()); err != nil {
		t.Fatal(err)
	}
	if calls == 0 || last != int64(len(f.body)) || total != int64(len(f.body)) {
		t.Fatalf("calls %d last %d total %d, want the whole file %d", calls, last, total, len(f.body))
	}
}
