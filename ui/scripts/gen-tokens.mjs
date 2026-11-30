// Makes src/tokens.css from docs/design/tokens.json. `--check` fails if the file is out of date.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const tokensPath = join(here, '../../docs/design/tokens.json')
const outPath = join(here, '../src/tokens.css')

export const kebab = (s) => s.replace(/([a-z])([A-Z0-9])/g, '$1-$2').toLowerCase()

export function makeCss(tokens) {
  const block = (sel, map) =>
    `${sel} {\n${Object.entries(map).map(([k, v]) => `  --${kebab(k)}: ${v};`).join('\n')}\n}\n`
  const dark = tokens.dark
  const light = { ...tokens.dark, ...tokens.light } // light falls back to dark for keys it does not set
  const lanes = Object.fromEntries(tokens.graphLanes.map((c, i) => [`lane${i + 1}`, c]))
  const shared = {
    fontTitle: `"${tokens.fonts.title}", "Segoe UI", system-ui, sans-serif`,
    fontUi: `"${tokens.fonts.ui}", "Segoe UI", system-ui, sans-serif`,
    fontMono: `"${tokens.fonts.mono}", Consolas, "Cascadia Mono", monospace`,
    ...Object.fromEntries(tokens.spacing.map((v, i) => [`space${i + 1}`, `${v}px`])),
    ...Object.fromEntries(tokens.radius.map((v, i) => [`radius${i + 1}`, `${v}px`])),
    ...Object.fromEntries(tokens.motionMs.map((v, i) => [`motion${i + 1}`, `${v}ms`])),
    ...lanes,
  }
  return (
    '/* Generated from docs/design/tokens.json by scripts/gen-tokens.mjs. Do not edit by hand. */\n' +
    block(':root', shared) +
    block(':root,\n[data-theme="dark"]', dark) +
    block('[data-theme="light"]', light)
  )
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const css = makeCss(JSON.parse(readFileSync(tokensPath, 'utf8')))
  if (process.argv.includes('--check')) {
    const current = existsSync(outPath) ? readFileSync(outPath, 'utf8') : ''
    if (current !== css) {
      console.error('src/tokens.css is out of date. Run: npm run tokens')
      process.exit(1)
    }
    console.log('tokens.css is up to date')
  } else {
    writeFileSync(outPath, css)
    console.log('wrote src/tokens.css')
  }
}
