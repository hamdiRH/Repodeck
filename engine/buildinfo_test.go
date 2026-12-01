package main

import "testing"

func TestBuildIDFor(t *testing.T) {
	cases := []struct{ ver, num, sha, ch, want string }{
		{"0.2.0", "57", "a1b2c3d4e5f6", "stable", "v0.2.0 · build 57 · a1b2c3d"},
		{"0.2.0", "58", "a1b2c3d", "staging", "v0.2.0 · build 58 · a1b2c3d · staging"},
		{"0.2.0", "0", "dev", "dev", "v0.2.0 · dev"},
		{"0.2.0", "", "", "", "v0.2.0 · dev"},
		{"1.0.0", "3", "abc", "dev", "v1.0.0 · build 3 · abc"},
	}
	for _, c := range cases {
		if got := buildIDFor(c.ver, c.num, c.sha, c.ch); got != c.want {
			t.Errorf("buildIDFor(%q,%q,%q,%q) = %q, want %q", c.ver, c.num, c.sha, c.ch, got, c.want)
		}
	}
}

func TestDefaultBuildIDIsLocal(t *testing.T) {
	if got := buildIDFor(version, "0", "dev", "dev"); got != "v"+version+" · dev" {
		t.Fatalf("unexpected local build id %q", got)
	}
}
