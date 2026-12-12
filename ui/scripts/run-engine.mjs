// Builds the engine and runs it headless for the e2e tests. Keeps its input open (the engine exits when that closes).
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, '.engine')
mkdirSync(outDir, { recursive: true })
const port = process.env.ENGINE_PORT || '4180'
// one binary per port, so two engines can start at the same time without writing the same file
const bin = join(outDir, `repodeck-engine-${port}${process.platform === 'win32' ? '.exe' : ''}`)

const build = spawnSync('go', ['build', '-o', bin, '.'], { cwd: join(root, '../engine'), stdio: 'inherit' })
if (build.status !== 0) process.exit(build.status ?? 1)

const token = process.env.ENGINE_TOKEN || 'e2e-token-0123456789'
const origin = process.env.UI_ORIGIN || 'http://127.0.0.1:4173'
const home = mkdtempSync(join(tmpdir(), 'repodeck-e2e-')) // the engine must not touch the real settings
const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, XDG_CONFIG_HOME: home }
delete env.GIT_CONFIG_COUNT
// the first-run Welcome would cover every screen the tests look at, so these engines start with it already done
mkdirSync(join(home, 'GitHubAccountManager'), { recursive: true })
writeFileSync(join(home, 'GitHubAccountManager', 'config.json'), JSON.stringify({ welcome: true }))

const child = spawn(bin, ['--serve', '--port', port, '--token', token, '--allow-origin', origin], { stdio: ['pipe', 'inherit', 'inherit'], env })
child.on('exit', (code) => process.exit(code ?? 0))
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { child.kill(); process.exit(0) })
process.on('exit', () => child.kill())
