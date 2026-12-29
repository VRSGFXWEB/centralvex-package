import http from 'http'
import fs from 'fs'
import path from 'path'

// Server lokal sementara (127.0.0.1) supaya file bisa dikirim format { url } tanpa upload ke internet
export function serveFiles(files) {
  return new Promise((resolve, reject) => {
    const map = Object.fromEntries(files.map(f => [path.basename(f), f]))
    const server = http.createServer((req, res) => {
      const f = map[path.basename(req.url.split('?')[0])]
      if (!f || !fs.existsSync(f)) { res.writeHead(404); return res.end() }
      res.writeHead(200, { 'Content-Length': fs.statSync(f).size })
      fs.createReadStream(f).pipe(res)
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      const urls = Object.fromEntries(files.map(f => [f, `http://127.0.0.1:${port}/${path.basename(f)}`]))
      resolve({ urls, close: () => server.close() })
    })
  })
}
