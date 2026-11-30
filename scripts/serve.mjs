#!/usr/bin/env node
/**
 * 本地预览。先 build 再跑这个。
 * 用法：node scripts/serve.mjs [端口]
 */

import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { join, extname, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'site')
const PORT = Number(process.argv[2] || 4173)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
}

const server = createServer((req, res) => {
  let path = decodeURIComponent((req.url || '/').split('?')[0])
  if (path.endsWith('/')) path += 'index.html'
  let file = join(ROOT, path)

  // 防止路径穿越
  if (!resolve(file).startsWith(ROOT)) {
    res.writeHead(403).end('forbidden')
    return
  }

  if (!existsSync(file) || statSync(file).isDirectory()) {
    const alt = file + '.html'
    if (existsSync(alt)) file = alt
    else {
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' })
      res.end('<h1>404</h1><p>没有这个页面。先跑 node scripts/build.mjs。</p>')
      return
    }
  }

  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' })
  res.end(readFileSync(file))
})

server.listen(PORT, () => {
  console.log(`预览：http://localhost:${PORT}`)
  console.log('（改完 md 要重新 build 再刷新）')
})
