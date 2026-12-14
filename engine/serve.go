package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// Headless mode for the desktop app: `engine --serve`.
// The window program starts the engine, reads one JSON line from its output,
// and keeps its input open. When that input closes, the engine exits.
//
//	{"event":"ready","port":53211,"token":"<48 hex>","version":"0.2.0","buildId":"v0.2.0 · dev"}
//
// --port and --token exist only for tests.
type serveOptions struct {
	serve   bool
	port    int
	token   string
	origins []string
	dataDir string
	// nativeTray shows the tray icon from the engine (the desktop app asks for it); appExe is the program that Start with Windows must start.
	nativeTray bool
	appExe     string
}

type originList []string

func (o *originList) String() string     { return strings.Join(*o, ",") }
func (o *originList) Set(v string) error { *o = append(*o, v); return nil }

// defaultOrigins are the pages of the desktop window (Tauri on Windows and elsewhere).
var defaultOrigins = []string{"tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"}

func parseServeFlags(args []string) (serveOptions, error) {
	fs := flag.NewFlagSet("engine", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	var opt serveOptions
	var extra originList
	fs.BoolVar(&opt.serve, "serve", false, "run without a window or tray")
	fs.IntVar(&opt.port, "port", 0, "test only: fixed port")
	fs.StringVar(&opt.token, "token", "", "test only: fixed token")
	fs.Var(&extra, "allow-origin", "extra page origin allowed to call the API (repeatable)")
	fs.StringVar(&opt.dataDir, "data-dir", "", "keep settings in this folder (Portable)")
	fs.Bool("tray", false, "started with Windows")
	fs.BoolVar(&opt.nativeTray, "native-tray", false, "show the tray icon (with --serve)")
	fs.StringVar(&opt.appExe, "app-exe", "", "the desktop program, started by Start with Windows (with --serve)")
	if err := fs.Parse(args); err != nil {
		return opt, err
	}
	if (opt.port != 0 || opt.token != "") && !opt.serve {
		return opt, fmt.Errorf("--port and --token only work with --serve")
	}
	if opt.dataDir == "" {
		opt.dataDir = os.Getenv("REPODECK_DATA_DIR")
	}
	if opt.dataDir != "" && !filepath.IsAbs(opt.dataDir) {
		return opt, fmt.Errorf("--data-dir must be a full path, got %q", opt.dataDir)
	}
	if (opt.nativeTray || opt.appExe != "") && !opt.serve {
		return opt, fmt.Errorf("--native-tray and --app-exe only work with --serve")
	}
	if opt.appExe != "" && !filepath.IsAbs(opt.appExe) {
		return opt, fmt.Errorf("--app-exe must be a full path, got %q", opt.appExe)
	}
	if opt.dataDir != "" && !opt.serve {
		return opt, fmt.Errorf("--data-dir only works with --serve")
	}
	opt.origins = append(append([]string{}, defaultOrigins...), extra...)
	return opt, nil
}

// readyLine is the single line the window program waits for.
func readyLine(port int, token string) string {
	b, _ := json.Marshal(map[string]any{"event": "ready", "port": port, "token": token, "version": version, "buildId": buildID()})
	return string(b)
}

// withCORS lets only the listed page origins call the API from a browser window, and answers preflight requests.
func withCORS(next http.Handler, allowed []string) http.Handler {
	ok := map[string]bool{}
	for _, o := range allowed {
		ok[o] = true
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" {
			if !ok[origin] {
				http.Error(w, "forbidden origin", http.StatusForbidden)
				return
			}
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Vary", "Origin")
			h.Set("Access-Control-Allow-Headers", "X-Token, Content-Type")
			h.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			h.Set("Access-Control-Max-Age", "600")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// healthHandler answers GET /api/v1/health with no token: the window program uses it to know the engine is up.
func healthHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "version": version, "buildId": buildID(), "channel": channel})
}

// apiRouter adds the versioned public routes in front of the MVP handler.
func apiRouter(host string, inner http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/health" {
			if r.Host != host { // same rebinding protection as every other route
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			healthHandler(w, r)
			return
		}
		inner.ServeHTTP(w, r)
	})
}

// runHeadless serves the API with no window and no single-instance file. The tray icon only appears with --native-tray.
func runHeadless(opt serveOptions) {
	if wantsSingleInstance(opt) && !appFirstInstance() {
		focusApp() // show the copy that is already running, even from the tray
		os.Exit(exitAlreadyRunning)
	}
	if opt.dataDir != "" {
		if err := os.MkdirAll(opt.dataDir, 0o700); err != nil {
			fmt.Fprintln(os.Stderr, "cannot use the data folder:", err)
			os.Exit(1)
		}
		dataDirOverride = opt.dataDir
	}
	l, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", opt.port))
	if err != nil {
		fmt.Fprintln(os.Stderr, "cannot listen:", err)
		os.Exit(1)
	}
	token := opt.token
	if token == "" {
		token = randomHex(24)
	}
	host := l.Addr().String()
	quit := func() { os.Exit(0) }
	appExePath = opt.appExe
	if opt.nativeTray {
		go startNativeTray(quit)
	}
	h := withCORS(apiRouter(host, handler(host, token, quit)), opt.origins)
	go func() { // the parent closed our input, so it has gone: stop
		io.Copy(io.Discard, os.Stdin)
		os.Exit(0)
	}()
	fmt.Println(readyLine(l.Addr().(*net.TCPAddr).Port, token))
	if err := http.Serve(l, h); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
