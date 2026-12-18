package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ghm/internal/update"
)

// updateFixture serves a signed update.json and a file, and points the engine at them.
// It sets the build to "staging" version 0.2.0 for the test, because local dev builds never check.
func updateFixture(t *testing.T, latest string) (apiURL string, body []byte) {
	t.Helper()
	oldChannel, oldVersion, oldCfg := channel, version, updateConfig
	channel, version = "staging", "0.2.0"
	t.Cleanup(func() { channel, version, updateConfig = oldChannel, oldVersion, oldCfg })

	pub, priv, _ := ed25519.GenerateKey(nil)
	body = []byte("pretend installer")
	sum := sha256.Sum256(body)
	mux := http.NewServeMux()
	fs := httptest.NewServer(mux)
	t.Cleanup(fs.Close)
	name := "Repodeck-Setup-v" + latest + "-build60-abcdef1.exe"
	prefix := fs.URL + "/dl/"
	manifest, err := update.Seal(priv, update.Payload{Schema: 1, Version: latest, Notes: "Notes", PublishedAt: "2026-12-10T10:00:00Z", Assets: map[string]update.Asset{
		update.KindSetup: {Name: name, URL: prefix + "v" + latest + "/" + name, SHA256: hex.EncodeToString(sum[:]), Size: int64(len(body))},
	}})
	if err != nil {
		t.Fatal(err)
	}
	mux.HandleFunc("/update.json", func(w http.ResponseWriter, r *http.Request) { w.Write(manifest) })
	mux.HandleFunc("/dl/v"+latest+"/"+name, func(w http.ResponseWriter, r *http.Request) { w.Write(body) })
	updateConfig = func() (update.Config, error) {
		return update.Config{URL: fs.URL + "/update.json", Pub: pub, AssetPrefix: prefix, Client: fs.Client()}, nil
	}
	return "", body
}

func callAPI(t *testing.T, srv *httptest.Server, action, body string) (int, map[string]any) {
	t.Helper()
	res, text := httpDo(t, "POST", srv.URL+"/api/"+action, map[string]string{"X-Token": "tok"}, body)
	var m map[string]any
	json.Unmarshal([]byte(text), &m)
	return res.StatusCode, m
}

func TestUpdateCheckReportsANewerVersion(t *testing.T) {
	srv := newTestServer(t, "tok", defaultOrigins)
	updateFixture(t, "0.3.0")
	code, m := callAPI(t, srv, "update-check", `{"kind":"setup"}`)
	if code != 200 || m["enabled"] != true || m["available"] != true || m["latest"] != "0.3.0" || m["current"] != "0.2.0" || m["notes"] != "Notes" {
		t.Fatalf("%d %v", code, m)
	}
}

func TestUpdateCheckSaysUpToDate(t *testing.T) {
	srv := newTestServer(t, "tok", defaultOrigins)
	updateFixture(t, "0.2.0")
	_, m := callAPI(t, srv, "update-check", `{"kind":"setup"}`)
	if m["available"] != false {
		t.Fatalf("%v", m)
	}
}

func TestUpdateCheckNeedsATokenAndAKnownKind(t *testing.T) {
	srv := newTestServer(t, "tok", defaultOrigins)
	updateFixture(t, "0.3.0")
	if res, _ := httpDo(t, "POST", srv.URL+"/api/update-check", nil, `{"kind":"setup"}`); res.StatusCode != 403 {
		t.Fatalf("no token got %d, want 403", res.StatusCode)
	}
	for _, k := range []string{`{}`, `{"kind":"msi"}`, `{"kind":"../x"}`} {
		if code, m := callAPI(t, srv, "update-check", k); code != 400 || m["error"] == nil {
			t.Fatalf("%s -> %d %v", k, code, m)
		}
	}
}

func TestUpdateCheckInADevBuildAndWithoutAKeyIsCalm(t *testing.T) {
	srv := newTestServer(t, "tok", defaultOrigins)
	old := channel
	t.Cleanup(func() { channel = old })
	channel = "dev"
	if _, m := callAPI(t, srv, "update-check", `{"kind":"setup"}`); m["enabled"] != false || m["reason"] == nil {
		t.Fatalf("dev: %v", m)
	}
	channel = "staging"
	oldKey := updatePubKey
	t.Cleanup(func() { updatePubKey = oldKey })
	updatePubKey = "" // a build without a key
	if _, m := callAPI(t, srv, "update-check", `{"kind":"setup"}`); m["enabled"] != false || !strings.Contains(m["reason"].(string), "not switched on") {
		t.Fatalf("no key: %v", m)
	}
}

func TestUpdateCheckReportsServerProblemsAsData(t *testing.T) {
	srv := newTestServer(t, "tok", defaultOrigins)
	updateFixture(t, "0.3.0")
	bad := httptest.NewServer(http.NotFoundHandler())
	defer bad.Close()
	pub, _, _ := ed25519.GenerateKey(nil)
	updateConfig = func() (update.Config, error) {
		return update.Config{URL: bad.URL, Pub: pub, AssetPrefix: bad.URL, Client: bad.Client()}, nil
	}
	code, m := callAPI(t, srv, "update-check", `{"kind":"setup"}`)
	if code != 200 || m["failed"] != true || m["reason"] == nil {
		t.Fatalf("%d %v", code, m)
	}
}

func TestUpdateDownloadKeepsTheVerifiedFileInTheDataFolder(t *testing.T) {
	srv := newTestServer(t, "tok", defaultOrigins)
	_, body := updateFixture(t, "0.3.0")
	code, m := callAPI(t, srv, "update-download", `{"kind":"setup","url":"https://evil.example/x.exe"}`) // an address from the caller is ignored
	if code != 200 {
		t.Fatalf("%d %v", code, m)
	}
	path, _ := m["path"].(string)
	if filepath.Base(filepath.Dir(path)) != "updates" || !strings.HasSuffix(path, "Repodeck-Setup-v0.3.0-build60-abcdef1.exe") {
		t.Fatalf("path %q", path)
	}
	if got, _ := os.ReadFile(path); string(got) != string(body) {
		t.Fatal("content differs")
	}
	if m["version"] != "0.3.0" {
		t.Fatalf("%v", m)
	}
}

func TestUpdateDownloadRefusesWhenNothingIsNewerOrBuildIsDev(t *testing.T) {
	srv := newTestServer(t, "tok", defaultOrigins)
	updateFixture(t, "0.2.0")
	if code, m := callAPI(t, srv, "update-download", `{"kind":"setup"}`); code != 400 || m["error"] == nil {
		t.Fatalf("%d %v", code, m)
	}
	channel = "dev"
	if code, _ := callAPI(t, srv, "update-download", `{"kind":"setup"}`); code != 400 {
		t.Fatalf("dev build must refuse, got %d", code)
	}
}

func TestTheReleaseKeyIsBuiltIn(t *testing.T) {
	pub, err := update.ParsePublicKey(updatePubKey)
	if err != nil || len(pub) != ed25519.PublicKeySize {
		t.Fatalf("engine/update-pubkey.txt must hold the release public key: %v", err)
	}
}

func TestPublicKeyFileIsEmptyOrAValidKey(t *testing.T) {
	if _, err := update.ParsePublicKey(updatePubKey); err != nil && err != update.ErrNoKey {
		t.Fatalf("engine/update-pubkey.txt must be empty or a valid public key: %v", err)
	}
}

func TestUpdateProgressStartsEmptyAndIsReadWithoutTheLock(t *testing.T) {
	p := updateProgress()
	if p["active"] != false || p["done"] != int64(0) || p["total"] != int64(0) {
		t.Fatalf("progress %v", p)
	}
}
