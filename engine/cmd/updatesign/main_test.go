package main

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"ghm/internal/update"
)

func fixedNow() time.Time { return time.Date(2026, 12, 10, 10, 0, 0, 0, time.UTC) }

func keys(t *testing.T) (pub, priv string) {
	t.Helper()
	var out, errOut bytes.Buffer
	if err := run([]string{"keygen"}, func(string) string { return "" }, &out, &errOut, fixedNow); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(errOut.String(), "PRIVATE key secret") {
		t.Fatal("the warning about the private key is missing")
	}
	for _, l := range strings.Split(strings.TrimSpace(out.String()), "\n") {
		if v, ok := strings.CutPrefix(l, "PUBLIC="); ok {
			pub = v
		}
		if v, ok := strings.CutPrefix(l, "PRIVATE="); ok {
			priv = v
		}
	}
	if pub == "" || priv == "" {
		t.Fatalf("keygen output not understood: %q", out.String())
	}
	return
}

func TestMakeProducesAManifestTheAppAccepts(t *testing.T) {
	pubS, privS := keys(t)
	dir := t.TempDir()
	setup := filepath.Join(dir, "Repodeck-Setup-v0.3.0-build60-abcdef1.exe")
	portable := filepath.Join(dir, "Repodeck-Portable-v0.3.0-build60-abcdef1.exe")
	os.WriteFile(setup, []byte("setup bytes"), 0o644)
	os.WriteFile(portable, []byte("portable bytes!"), 0o644)
	notes := filepath.Join(dir, "notes.md")
	os.WriteFile(notes, []byte("- faster"), 0o644)
	srv := httptest.NewServer(http.NotFoundHandler())
	defer srv.Close()
	base := srv.URL + "/dl/"
	outFile := filepath.Join(dir, "update.json")
	var out bytes.Buffer
	err := run([]string{"make", "--version", "0.3.0", "--setup", setup, "--portable", portable, "--notes", notes, "--base", base, "--out", outFile},
		func(k string) string {
			if k == "UPDATE_SIGNING_KEY" {
				return privS
			}
			return ""
		}, &out, &out, fixedNow)
	if err != nil {
		t.Fatal(err)
	}
	data, _ := os.ReadFile(outFile)
	pub, _ := update.ParsePublicKey(pubS)
	p, err := update.Open(data, pub)
	if err != nil {
		t.Fatalf("the app would refuse our manifest: %v", err)
	}
	if p.Version != "0.3.0" || p.Notes != "- faster" || p.PublishedAt != "2026-12-10T10:00:00Z" {
		t.Fatalf("%+v", p)
	}
	if a := p.Assets[update.KindPortable]; a.Size != int64(len("portable bytes!")) || a.URL != base+"v0.3.0/"+filepath.Base(portable) || len(a.SHA256) != 64 {
		t.Fatalf("%+v", a)
	}
	// the same Check the app runs accepts it end to end
	mux := http.NewServeMux()
	s2 := httptest.NewServer(mux)
	defer s2.Close()
	mux.HandleFunc("/update.json", func(w http.ResponseWriter, r *http.Request) { w.Write(data) })
	cfg := update.Config{URL: s2.URL + "/update.json", Pub: pub, AssetPrefix: base, Client: s2.Client()}
	r, err := cfg.Check(context.Background(), "0.2.0", update.KindSetup)
	if err != nil || !r.Available || r.Asset.Name != filepath.Base(setup) {
		t.Fatalf("%+v %v", r, err)
	}
}

func TestMakeNeedsTheKeyAndTheFiles(t *testing.T) {
	var out bytes.Buffer
	none := func(string) string { return "" }
	if err := run([]string{"make"}, none, &out, &out, fixedNow); err == nil {
		t.Fatal("missing flags must fail")
	}
	_, privS := keys(t)
	withKey := func(string) string { return privS }
	if err := run([]string{"make", "--version", "0.3.0", "--setup", "nope.exe", "--portable", "nope2.exe", "--base", "https://x/"}, none, &out, &out, fixedNow); err == nil || !strings.Contains(err.Error(), "UPDATE_SIGNING_KEY") {
		t.Fatalf("missing key must be explained, got %v", err)
	}
	if err := run([]string{"make", "--version", "0.3.0", "--setup", "nope.exe", "--portable", "nope2.exe", "--base", "https://x/"}, withKey, &out, &out, fixedNow); err == nil {
		t.Fatal("missing files must fail")
	}
	if err := run([]string{"bogus"}, none, &out, &out, fixedNow); err == nil {
		t.Fatal("unknown command must fail")
	}
}

func TestVerifyMatchesTheKeyInTheApp(t *testing.T) {
	pubS, privS := keys(t)
	otherPub, _ := keys(t)
	dir := t.TempDir()
	setup := filepath.Join(dir, "Repodeck-Setup-v0.3.0-build60-abcdef1.exe")
	portable := filepath.Join(dir, "Repodeck-Portable-v0.3.0-build60-abcdef1.exe")
	os.WriteFile(setup, []byte("a"), 0o644)
	os.WriteFile(portable, []byte("b"), 0o644)
	manifest := filepath.Join(dir, "update.json")
	var out bytes.Buffer
	env := func(string) string { return privS }
	if err := run([]string{"make", "--version", "0.3.0", "--setup", setup, "--portable", portable, "--base", "https://x/", "--out", manifest}, env, &out, &out, fixedNow); err != nil {
		t.Fatal(err)
	}
	good, wrong, empty := filepath.Join(dir, "good.txt"), filepath.Join(dir, "wrong.txt"), filepath.Join(dir, "empty.txt")
	os.WriteFile(good, []byte(pubS+"\n"), 0o644)
	os.WriteFile(wrong, []byte(otherPub), 0o644)
	os.WriteFile(empty, nil, 0o644)
	if err := run([]string{"verify", "--pub-file", good, "--manifest", manifest}, env, &out, &out, fixedNow); err != nil {
		t.Fatalf("the right key must pass: %v", err)
	}
	if err := run([]string{"verify", "--pub-file", wrong, "--manifest", manifest}, env, &out, &out, fixedNow); err == nil {
		t.Fatal("another key must fail")
	}
	if err := run([]string{"verify", "--pub-file", empty, "--manifest", manifest}, env, &out, &out, fixedNow); err == nil || !strings.Contains(err.Error(), "public key") {
		t.Fatalf("an empty key file must be explained, got %v", err)
	}
}
