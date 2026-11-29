# Engine (from MVP 0.1.0)

The Go engine of Repodeck: Git safety rules, accounts, scan, undo, local API. It is the MVP code moved here unchanged (module name `ghm`, old window UI included). In Sprint 3 it moves behind the new React + TypeScript UI (backlog S3-05).

    cd engine
    go vet ./... && go test -count=1 ./...
    GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-H=windowsgui -s -w" -o ../dist/engine.exe .

Standard library only. `tests-ui/` holds the old browser scenarios (Playwright), not run in CI yet.
