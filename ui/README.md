# Repodeck UI

React 19 + TypeScript. Built with esbuild into `dist/`. In S3-05 the engine serves it; in S3-04 to S3-08 it runs inside the Tauri window.

    cd ui
    npm install
    npm run tokens      # regenerate src/tokens.css after editing ../docs/design/tokens.json
    npm test            # typecheck, unit tests, build, Playwright e2e
    BUILD_ID="v0.2.0 · build 57 · a1b2c3d" npm run build

- The title bar reads the Build ID from `dist/build.json` (written by the build). In S3-05 it comes from the engine API.
- Window buttons are drawn but do nothing in a normal browser; the Tauri window wires them in S3-08.
- Fonts (Space Grotesk, Inter, JetBrains Mono) are not bundled yet; the UI falls back to Segoe UI. Bundling them (works offline) is a follow-up before 1.0.
