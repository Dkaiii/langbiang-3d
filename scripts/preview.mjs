// Standalone Windows handoff. Only built assets are served on the loopback interface.
// No dependencies, install, or internet connection are needed to view an extracted ZIP.
import { spawn } from 'node:child_process'
import { createReadStream, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream'

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.geojson': 'application/geo+json',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.bin': 'application/octet-stream',
}
const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const files = new Map()
function register(dir, prefix) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    const key = prefix + encodeURIComponent(entry.name)
    if (entry.isDirectory()) register(path, key + '/')
    else if (entry.isFile() && Object.hasOwn(mime, extname(path))) files.set(key, path)
  }
}
register(dist, '/')
if (!files.has('/index.html')) throw new Error('Thiếu dist/index.html. Hãy dựng lại ứng dụng.')
files.set('/', files.get('/index.html'))

const server = createServer((request, response) => {
  const file = files.get(request.url.split('?')[0])
  if (!file || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(file ? 405 : 404).end()
    return
  }
  response.writeHead(200, {
    'Content-Type': mime[extname(file)],
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  if (request.method === 'HEAD') response.end()
  else pipeline(createReadStream(file), response, () => {})
})
const host = '127.0.0.1'
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') server.listen(0, host)
  else throw err
})
server.once('listening', () => {
  const url = `http://${host}:${server.address().port}/`
  console.log('Langbiang 3D ·', url)
  console.log('Giữ cửa sổ này mở trong khi xem. Nhấn Ctrl+C để dừng.')
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore' }).on('error', () => {
      console.log('Hãy mở địa chỉ trên trong trình duyệt.')
    })
  }
})
server.listen(4173, host)
