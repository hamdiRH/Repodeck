package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseServeFlags(t *testing.T) {
	o, err := parseServeFlags([]string{"--serve", "--allow-origin", "http://127.0.0.1:4173"})
	if err != nil || !o.serve {
		t.Fatalf("serve flag: %v %+v", err, o)
	}
	want := append(append([]string{}, defaultOrigins...), "http://127.0.0.1:4173")
	if strings.Join(o.origins, ",") != strings.Join(want, ",") {
		t.Fatalf("origins = %v", o.origins)
	}
	if o, err := parseServeFlags(nil); err != nil || o.serve {
		t.Fatalf("no flags must not serve: %v %+v", err, o)
	}
	if o, err := parseServeFlags([]string{"--tray"}); err != nil || o.serve {
		t.Fatalf("--tray must still be accepted: %v %+v", err, o)
	}
	if _, err := parseServeFlags([]string{"--port", "5000"}); err == nil {
		t.Fatal("--port without --serve must be refused")
	}
	if _, err := parseServeFlags([]string{"--token", "x"}); err == nil {
		t.Fatal("--token without --serve must be refused")
	}
	if _, err := parseServeFlags([]string{"--nope"}); err == nil {
		t.Fatal("unknown flag must be refused")
	}
}

func TestReadyLine(t *testing.T) {
	var m map[string]any
	if err := json.Unmarshal([]byte(readyLine(5123, "abc")), &m); err != nil {
		t.Fatal(err)
	}
	if m["event"] != "ready" || m["port"] != float64(5123) || m["token"] != "abc" || m["buildId"] == "" || m["version"] != version {
		t.Fatalf("ready line = %v", m)
	}
	if strings.Contains(readyLine(1, "t"), "\n") {
		t.Fatal("the ready line must be a single line")
	}
}

func newTestServer(t *testing.T, token string, origins []string) *httptest.Server {
	t.Helper()
	dir := t.TempDir() // never touch the real settings of whoever runs the tests
	for _, k := range []string{"HOME", "USERPROFILE", "APPDATA", "XDG_CONFIG_HOME"} {
		t.Setenv(k, dir)
	}
	srv := httptest.NewUnstartedServer(nil)
	srv.Start()
	host := strings.TrimPrefix(srv.URL, "http://")
	srv.Config.Handler = withCORS(apiRouter(host, handler(host, token, func() {})), origins)
	t.Cleanup(srv.Close)
	return srv
}

func httpDo(t *testing.T, method, url string, hdr map[string]string, body string) (*http.Response, string) {
	t.Helper()
	req, _ := http.NewRequest(method, url, strings.NewReader(body))
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res, string(b)
}

func TestHealthNeedsNoTokenAndShowsBuildID(t *testing.T) {
	srv := newTestServer(t, "tok", defaultOrigins)
	res, body := httpDo(t, "GET", srv.URL+"/api/v1/health", nil, "")
	if res.StatusCode != 200 {
		t.Fatalf("status %d", res.StatusCode)
	}
	var m map[string]any
	json.Unmarshal([]byte(body), &m)
	if m["ok"] != true || m["buildId"] != buildID() || m["version"] != version {
		t.Fatalf("health = %v", m)
	}
	if res, _ := httpDo(t, "POST", srv.URL+"/api/v1/health", nil, ""); res.StatusCode != 405 {
		t.Fatalf("POST health = %d, want 405", res.StatusCode)
	}
}

func TestHealthRefusesAWrongHost(t *testing.T) {
	srv := newTestServer(t, "tok", defaultOrigins)
	req, _ := http.NewRequest("GET", srv.URL+"/api/v1/health", nil)
	req.Host = "evil.example"
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != 403 {
		t.Fatalf("wrong host got %d, want 403", res.StatusCode)
	}
}

func TestAPIRequiresTheToken(t *testing.T) {
	srv := newTestServer(t, "tok", defaultOrigins)
	for _, name := range []string{"state", "status", "git-status", "clone", "quit", "unknown-thing"} {
		if res, _ := httpDo(t, "POST", srv.URL+"/api/"+name, nil, "{}"); res.StatusCode != 403 {
			t.Errorf("%s without token = %d, want 403", name, res.StatusCode)
		}
		if res, _ := httpDo(t, "POST", srv.URL+"/api/"+name, map[string]string{"X-Token": "wrong"}, "{}"); res.StatusCode != 403 {
			t.Errorf("%s with a wrong token = %d, want 403", name, res.StatusCode)
		}
	}
	if res, _ := httpDo(t, "GET", srv.URL+"/api/state", map[string]string{"X-Token": "tok"}, ""); res.StatusCode != 403 {
		t.Errorf("GET on an action must be refused")
	}
	res, body := httpDo(t, "POST", srv.URL+"/api/state", map[string]string{"X-Token": "tok"}, "{}")
	if res.StatusCode != 200 {
		t.Fatalf("state with the token = %d %s", res.StatusCode, body)
	}
	var m map[string]any
	if err := json.Unmarshal([]byte(body), &m); err != nil || m["buildId"] != buildID() || m["version"] != version {
		t.Fatalf("state must carry version and buildId: %v %v", err, m)
	}
}

func TestCORS(t *testing.T) {
	srv := newTestServer(t, "tok", append([]string{"http://127.0.0.1:4173"}, defaultOrigins...))
	// preflight from an allowed page
	res, _ := httpDo(t, "OPTIONS", srv.URL+"/api/state", map[string]string{"Origin": "tauri://localhost", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-token"}, "")
	if res.StatusCode != 204 || res.Header.Get("Access-Control-Allow-Origin") != "tauri://localhost" || !strings.Contains(res.Header.Get("Access-Control-Allow-Headers"), "X-Token") {
		t.Fatalf("preflight = %d %v", res.StatusCode, res.Header)
	}
	// real call from an allowed page carries the header
	res, _ = httpDo(t, "POST", srv.URL+"/api/state", map[string]string{"Origin": "http://127.0.0.1:4173", "X-Token": "tok"}, "{}")
	if res.StatusCode != 200 || res.Header.Get("Access-Control-Allow-Origin") != "http://127.0.0.1:4173" {
		t.Fatalf("allowed origin = %d %v", res.StatusCode, res.Header)
	}
	// any other web page is refused, even with a correct token
	for _, origin := range []string{"https://evil.example", "http://localhost:4173", "null"} {
		res, _ = httpDo(t, "POST", srv.URL+"/api/state", map[string]string{"Origin": origin, "X-Token": "tok"}, "{}")
		if res.StatusCode != 403 || res.Header.Get("Access-Control-Allow-Origin") != "" {
			t.Errorf("origin %q got %d %v", origin, res.StatusCode, res.Header)
		}
		res, _ = httpDo(t, "OPTIONS", srv.URL+"/api/state", map[string]string{"Origin": origin}, "")
		if res.StatusCode != 403 {
			t.Errorf("preflight from %q got %d", origin, res.StatusCode)
		}
	}
	// no Origin (the engine called by a program, not a page) is fine
	if res, _ = httpDo(t, "POST", srv.URL+"/api/state", map[string]string{"X-Token": "tok"}, "{}"); res.StatusCode != 200 {
		t.Errorf("no origin = %d", res.StatusCode)
	}
}

func TestDataDirFlag(t *testing.T) {
	dir := t.TempDir()
	o, err := parseServeFlags([]string{"--serve", "--data-dir", dir})
	if err != nil || o.dataDir != dir {
		t.Fatalf("data dir: %v %+v", err, o)
	}
	if _, err := parseServeFlags([]string{"--serve", "--data-dir", "relative/path"}); err == nil {
		t.Fatal("a relative data dir must be refused")
	}
	if _, err := parseServeFlags([]string{"--data-dir", dir}); err == nil {
		t.Fatal("--data-dir without --serve must be refused")
	}
	t.Setenv("REPODECK_DATA_DIR", dir)
	if o, err := parseServeFlags([]string{"--serve"}); err != nil || o.dataDir != dir {
		t.Fatalf("env var must work too: %v %+v", err, o)
	}
}

func TestConfigLivesInTheDataDirWhenSet(t *testing.T) {
	dir := t.TempDir()
	home := t.TempDir()
	for _, k := range []string{"HOME", "USERPROFILE", "APPDATA", "XDG_CONFIG_HOME"} {
		t.Setenv(k, home)
	}
	old := dataDirOverride
	dataDirOverride = dir
	t.Cleanup(func() { dataDirOverride = old })
	if got := configPath(); got != filepath.Join(dir, "config.json") {
		t.Fatalf("configPath = %q", got)
	}
	if err := saveConfig(Config{Favorites: []string{"x"}}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "config.json")); err != nil {
		t.Fatalf("config not in the data dir: %v", err)
	}
	entries, _ := os.ReadDir(home)
	if len(entries) != 0 {
		t.Fatalf("nothing may be written to the user folder, found %d entries", len(entries))
	}
	c, err := loadConfig()
	if err != nil || len(c.Favorites) != 1 {
		t.Fatalf("reload: %v %+v", err, c)
	}
}
