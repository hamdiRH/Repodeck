// updatesign makes the update key and signs releases. It runs in the release workflow, never inside the app.
//
//	go run ./cmd/updatesign keygen
//	UPDATE_SIGNING_KEY=<private key> go run ./cmd/updatesign make --version 0.3.0 --setup S.exe --portable P.exe --notes notes.md --base https://github.com/OWNER/REPO/releases/download/ --out update.json
package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"ghm/internal/update"
)

func main() {
	if err := run(os.Args[1:], os.Getenv, os.Stdout, os.Stderr, time.Now); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func run(args []string, getenv func(string) string, out, errOut io.Writer, now func() time.Time) error {
	if len(args) == 0 {
		return errors.New("use: keygen | make | verify")
	}
	switch args[0] {
	case "keygen":
		pub, priv, err := update.GenerateKey()
		if err != nil {
			return err
		}
		fmt.Fprintln(errOut, "Keep the PRIVATE key secret: store it as the GitHub secret UPDATE_SIGNING_KEY and nowhere else.")
		fmt.Fprintln(errOut, "The PUBLIC key is safe to share: it goes into engine/update-pubkey.txt.")
		fmt.Fprintf(out, "PUBLIC=%s\nPRIVATE=%s\n", pub, priv)
		return nil
	case "make":
		return make_(args[1:], getenv, out, now)
	case "verify":
		return verify(args[1:], out)
	}
	return fmt.Errorf("unknown command %q (use keygen, make or verify)", args[0])
}

// verify checks update.json against the public key that is built into the app (engine/update-pubkey.txt).
// The release runs it before publishing, so a wrong or missing key cannot ship an update nobody can install.
func verify(args []string, out io.Writer) error {
	fs := flag.NewFlagSet("verify", flag.ContinueOnError)
	pubFile := fs.String("pub-file", "", "the public key file, engine/update-pubkey.txt")
	manifest := fs.String("manifest", "update.json", "the update.json to check")
	if err := fs.Parse(args); err != nil {
		return err
	}
	text, err := os.ReadFile(*pubFile)
	if err != nil {
		return err
	}
	pub, err := update.ParsePublicKey(string(text))
	if err != nil {
		return fmt.Errorf("%s: %w. Put the public key from keygen in that file first", *pubFile, err)
	}
	data, err := os.ReadFile(*manifest)
	if err != nil {
		return err
	}
	p, err := update.Open(data, pub)
	if err != nil {
		return fmt.Errorf("the app's public key does not match the key that signed this release: %w", err)
	}
	fmt.Fprintf(out, "ok: v%s is signed with the key that is built into the app\n", p.Version)
	return nil
}

func fileAsset(path, base, version string) (update.Asset, error) {
	f, err := os.Open(path)
	if err != nil {
		return update.Asset{}, err
	}
	defer f.Close()
	h := sha256.New()
	n, err := io.Copy(h, f)
	if err != nil {
		return update.Asset{}, err
	}
	name := filepath.Base(path)
	return update.Asset{Name: name, URL: base + "v" + version + "/" + name, SHA256: hex.EncodeToString(h.Sum(nil)), Size: n}, nil
}

func make_(args []string, getenv func(string) string, out io.Writer, now func() time.Time) error {
	fs := flag.NewFlagSet("make", flag.ContinueOnError)
	version := fs.String("version", "", "version without v, e.g. 0.3.0")
	setup := fs.String("setup", "", "path of the Setup file")
	portable := fs.String("portable", "", "path of the Portable file")
	notes := fs.String("notes", "", "text file with the release notes")
	base := fs.String("base", "", "release download address, ends with /")
	outFile := fs.String("out", "update.json", "where to write update.json")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *version == "" || *setup == "" || *portable == "" || *base == "" {
		return errors.New("--version, --setup, --portable and --base are required")
	}
	priv, err := update.ParsePrivateKey(getenv("UPDATE_SIGNING_KEY"))
	if err != nil {
		return errors.New("set UPDATE_SIGNING_KEY to the private key (see: keygen)")
	}
	p := update.Payload{Schema: 1, Version: *version, PublishedAt: now().UTC().Format(time.RFC3339), Assets: map[string]update.Asset{}}
	if *notes != "" {
		b, err := os.ReadFile(*notes)
		if err != nil {
			return err
		}
		p.Notes = string(b)
	}
	for kind, path := range map[string]string{update.KindSetup: *setup, update.KindPortable: *portable} {
		if p.Assets[kind], err = fileAsset(path, *base, *version); err != nil {
			return err
		}
	}
	data, err := update.Seal(priv, p)
	if err != nil {
		return err
	}
	// Check our own work the way the app will, before anything is published.
	pub := priv.Public().(ed25519.PublicKey)
	if _, err := update.Open(data, pub); err != nil {
		return fmt.Errorf("self-check failed: %w", err)
	}
	if err := os.WriteFile(*outFile, append(data, '\n'), 0o644); err != nil {
		return err
	}
	fmt.Fprintf(out, "wrote %s for v%s (setup %d bytes, portable %d bytes)\n", *outFile, *version, p.Assets[update.KindSetup].Size, p.Assets[update.KindPortable].Size)
	return nil
}
