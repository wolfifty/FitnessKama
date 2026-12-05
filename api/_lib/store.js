// Хранилище доступов и платежей.
//
// Драйверы (по приоритету переменных окружения):
//   upstash  — UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (бесплатный тариф, REST по HTTPS);
//   supabase — SUPABASE_URL + SUPABASE_SERVICE_KEY;
//   file     — локальная разработка (JSON-файл; на Vercel писать нельзя).
//
// Ключи в Upstash:
//   access:<tg_id>    — JSON { tgId, paymentId, amount, paidAt }
//   payment:<id>      — JSON { id, tgId, status, amount, description, createdAt }
//   pending:<tg_id>   — set из id незавершённых платежей (страховка, если вебхук не дошёл)

const fs = require('node:fs')
const path = require('node:path')

function upstashUrl() {
  return process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL
}

function upstashToken() {
  return process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN
}

// Поддерживаются оба набора имён: чистый Upstash и Vercel KV (это тот же Upstash).
function useUpstash() {
  return Boolean(upstashUrl() && upstashToken())
}

function useSupabase() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY)
}

function accessKey(tgId) { return `access:${tgId}` }
function paymentKey(id) { return `payment:${id}` }
function pendingKey(tgId) { return `pending:${tgId}` }

// --- Upstash Redis (REST) ---

async function redis(...command) {
  const response = await fetch(upstashUrl(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${upstashToken()}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(command)
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data || data.error) {
    throw new Error(`Upstash: ${(data && data.error) || response.status}`)
  }
  return data.result
}

async function redisGetJson(key) {
  const raw = await redis('GET', key)
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

// --- файловое хранилище (только локально) ---

function filePath() {
  return process.env.STORE_FILE || path.join(process.cwd(), '.data', 'store.json')
}

function readFile() {
  try {
    return JSON.parse(fs.readFileSync(filePath(), 'utf8'))
  } catch {
    return { access: {}, payments: {} }
  }
}

function writeFile(data) {
  const target = filePath()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
  fs.renameSync(tmp, target)
}

// --- Supabase (REST) ---

async function supabase(pathAndQuery, options = {}) {
  const key = process.env.SUPABASE_SERVICE_KEY
  const response = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`Supabase ${response.status}: ${text}`)
  return text ? JSON.parse(text) : null
}

// --- публичный интерфейс ---

async function getAccess(tgId) {
  if (useUpstash()) return redisGetJson(accessKey(tgId))

  if (useSupabase()) {
    const rows = await supabase(`access?tg_id=eq.${encodeURIComponent(tgId)}&select=*&limit=1`)
    return rows && rows[0] ? { paidAt: rows[0].paid_at, paymentId: rows[0].payment_id, tgId: Number(tgId) } : null
  }

  return readFile().access[String(tgId)] || null
}

async function grantAccess({ tgId, paymentId, amount, paidAt }) {
  const record = { tgId: Number(tgId), paymentId, amount, paidAt: paidAt || new Date().toISOString() }

  if (useUpstash()) {
    await redis('SET', accessKey(tgId), JSON.stringify(record))
    await redis('SREM', pendingKey(tgId), String(paymentId)).catch(() => {})
    return record
  }

  if (useSupabase()) {
    await supabase('access?on_conflict=tg_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([{ tg_id: Number(tgId), payment_id: paymentId, amount, paid_at: record.paidAt }])
    })
    return record
  }

  const data = readFile()
  data.access[String(tgId)] = record
  writeFile(data)
  return record
}

async function savePayment(record) {
  const stored = {
    id: record.id,
    tgId: Number(record.tgId),
    status: record.status || 'pending',
    amount: record.amount,
    description: record.description,
    createdAt: record.createdAt || new Date().toISOString()
  }

  if (useUpstash()) {
    await redis('SET', paymentKey(stored.id), JSON.stringify(stored))
    if (stored.status === 'pending') await redis('SADD', pendingKey(stored.tgId), stored.id)
    return stored
  }

  if (useSupabase()) {
    await supabase('payments?on_conflict=id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([{
        id: stored.id,
        tg_id: stored.tgId,
        status: stored.status,
        amount: stored.amount,
        description: stored.description,
        created_at: stored.createdAt
      }])
    })
    return stored
  }

  const data = readFile()
  data.payments[stored.id] = stored
  writeFile(data)
  return stored
}

async function getPayment(id) {
  if (useUpstash()) return redisGetJson(paymentKey(id))

  if (useSupabase()) {
    const rows = await supabase(`payments?id=eq.${encodeURIComponent(id)}&select=*&limit=1`)
    if (!rows || !rows[0]) return null
    const row = rows[0]
    return { id: row.id, tgId: row.tg_id, status: row.status, amount: row.amount, description: row.description, createdAt: row.created_at }
  }

  return readFile().payments[id] || null
}

async function setPaymentStatus(id, status) {
  if (useUpstash()) {
    const record = await redisGetJson(paymentKey(id))
    if (!record) return
    record.status = status
    await redis('SET', paymentKey(id), JSON.stringify(record))
    if (status !== 'pending') await redis('SREM', pendingKey(record.tgId), String(id)).catch(() => {})
    return
  }

  if (useSupabase()) {
    await supabase(`payments?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status })
    })
    return
  }

  const data = readFile()
  if (data.payments[id]) {
    data.payments[id].status = status
    writeFile(data)
  }
}

// Незавершённые платежи пользователя — чтобы поймать оплату, если вебхук не дошёл.
async function listPendingPayments(tgId, limit = 5) {
  if (useUpstash()) {
    const ids = (await redis('SMEMBERS', pendingKey(tgId))) || []
    const result = []
    for (const id of ids.slice(-limit)) {
      const record = await redisGetJson(paymentKey(id))
      if (record) result.push(record)
    }
    return result
  }

  if (useSupabase()) {
    const rows = await supabase(
      `payments?tg_id=eq.${encodeURIComponent(tgId)}&status=eq.pending&order=created_at.desc&limit=${limit}&select=*`
    )
    return (rows || []).map((row) => ({ id: row.id, tgId: row.tg_id, status: row.status, amount: row.amount }))
  }

  const data = readFile()
  return Object.values(data.payments)
    .filter((item) => Number(item.tgId) === Number(tgId) && item.status === 'pending')
    .slice(-limit)
}

// Ручное снятие доступа (возврат, ошибочная выдача).
// Ставит «зарубку» revoked:<tg_id>: платежи, созданные до неё, доступ больше не открывают.
// Иначе старый успешный платёж при следующем открытии приложения выдал бы доступ заново.
async function revokeAccess(tgId) {
  const revokedAt = new Date().toISOString()

  if (useUpstash()) {
    await redis('DEL', accessKey(tgId))
    await redis('DEL', pendingKey(tgId))
    await redis('SET', `revoked:${tgId}`, revokedAt)
    return { revokedAt }
  }

  if (useSupabase()) {
    await supabase(`access?tg_id=eq.${encodeURIComponent(tgId)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
    await supabase('revoked?on_conflict=tg_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([{ tg_id: Number(tgId), revoked_at: revokedAt }])
    })
    return { revokedAt }
  }

  const data = readFile()
  delete data.access[String(tgId)]
  data.revoked = data.revoked || {}
  data.revoked[String(tgId)] = revokedAt
  writeFile(data)
  return { revokedAt }
}

// Когда доступ был снят вручную (ISO-строка) или null.
async function getRevokedAt(tgId) {
  if (useUpstash()) return (await redis('GET', `revoked:${tgId}`)) || null

  if (useSupabase()) {
    const rows = await supabase(`revoked?tg_id=eq.${encodeURIComponent(tgId)}&select=revoked_at&limit=1`)
    return rows && rows[0] ? rows[0].revoked_at : null
  }

  const data = readFile()
  return (data.revoked && data.revoked[String(tgId)]) || null
}

function driver() {
  if (useUpstash()) return 'upstash'
  if (useSupabase()) return 'supabase'
  return 'file'
}

module.exports = { getAccess, grantAccess, revokeAccess, getRevokedAt, savePayment, getPayment, setPaymentStatus, listPendingPayments, driver }
