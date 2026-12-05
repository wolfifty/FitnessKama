// Локальный сервер для проверки мини-аппа вместе с API.
// На Vercel не используется: там каждый файл из api/ — отдельная функция.
//
// Запуск:  node server.js
// Открыть: http://localhost:3000/?dev_tg_id=1

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = __dirname

function loadEnv(file) {
  if (!fs.existsSync(file)) return
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (process.env[key] === undefined) process.env[key] = value
  }
}

loadEnv(path.join(ROOT, '.env.local'))
loadEnv(path.join(ROOT, '.env'))

const routes = {
  '/api/pay': require('./api/pay.js'),
  '/api/access': require('./api/access.js'),
  '/api/yookassa/webhook': require('./api/yookassa/webhook.js'),
  '/api/admin/access': require('./api/admin/access.js'),
  '/api/mock/pay': require('./api/mock/pay.js')
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon'
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = ''
    req.on('data', (chunk) => { raw += chunk })
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {})
      } catch {
        resolve({})
      }
    })
  })
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)

  if (url.pathname.startsWith('/api/')) {
    const handler = routes[url.pathname]
    if (!handler) {
      sendJson(res, 404, { ok: false, error: 'no_route' })
      return
    }
    req.body = await readBody(req)
    res.status = (code) => ({ json: (data) => sendJson(res, code, data), end: (data) => { res.statusCode = code; res.end(data) } })
    try {
      await handler(req, res)
    } catch (error) {
      console.error('Ошибка обработчика', url.pathname, error)
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'server_error' })
    }
    return
  }

  let relative = decodeURIComponent(url.pathname)
  if (relative === '/' || relative === '') relative = '/index.html'

  const filePath = path.join(ROOT, path.normalize(relative).replace(/^(\.\.[/\\])+/, ''))
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403)
    res.end('Forbidden')
    return
  }

  fs.stat(filePath, (error, stat) => {
    if (error || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Не найдено: ' + relative)
      return
    }
    const ext = path.extname(filePath).toLowerCase()
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
    fs.createReadStream(filePath).pipe(res)
  })
})

const port = Number(process.env.PORT || 3000)
server.listen(port, () => {
  const mode = process.env.MOCK_YOOKASSA === '1'
    ? 'ФЕЙКОВАЯ КАССА (MOCK_YOOKASSA=1) — реальные деньги не списываются'
    : (process.env.YOOKASSA_SHOP_ID ? 'ЮKassa: ключи найдены' : 'ЮKassa: ключей нет, оплата не сработает')
  console.log(`\n  Fitness Kama — локальный сервер`)
  console.log(`  http://localhost:${port}/?dev_tg_id=1`)
  console.log(`  Режим: ${mode}`)
  console.log(`  Хранилище: ${process.env.SUPABASE_URL ? 'Supabase' : (process.env.STORE_FILE || '.data/store.json')}\n`)
})
