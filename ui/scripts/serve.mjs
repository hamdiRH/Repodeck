// Tiny static server for the e2e tests. No dependencies.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join, extname, normalize } from 'node:path'

const dist = join(dirname(fileURLToPath(import.meta.url)), '../dist')
const port = Number(process.env.PORT || 4173)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json' }

createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost')
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '') || 'index.html'
  if (rel.startsWith('..')) { res.writeHead(403).end(); return }
  try {
    const body = await readFile(join(dist, rel))
    res.writeHead(200, { 'content-type': types[extname(rel)] || 'application/octet-stream' }).end(body)
  } catch {
    res.writeHead(404).end('not found')
  }
}).listen(port, '127.0.0.1', () => console.log(`serving dist on http://127.0.0.1:${port}`))
