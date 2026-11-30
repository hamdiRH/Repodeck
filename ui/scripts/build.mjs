// Builds dist/: index.html, app.js, app.css, build.json (the Build ID shown next to the title).
import { build } from 'esbuild'
import { mkdirSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const dist = join(root, 'dist')
mkdirSync(dist, { recursive: true })

const version = readFileSync(join(root, '../VERSION'), 'utf8').trim()
const buildId = process.env.BUILD_ID || `v${version} · dev`

await build({
  entryPoints: { app: join(root, 'src/main.tsx') },
  bundle: true,
  outdir: dist,
  format: 'esm',
  target: 'es2022',
  jsx: 'automatic',
  minify: true,
  sourcemap: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'css' },
  logLevel: 'info',
})
copyFileSync(join(root, 'index.html'), join(dist, 'index.html'))
writeFileSync(join(dist, 'build.json'), JSON.stringify({ version, buildId }) + '\n')
console.log('built dist/ with Build ID:', buildId)
