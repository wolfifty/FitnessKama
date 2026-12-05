// Обёртка над API ЮKassa (v3).
// Ключи живут только в переменных окружения — в клиентский код они не попадают.

const store = require('./store')

const API_BASE = 'https://api.yookassa.ru/v3'

function mockEnabled() {
  return process.env.MOCK_YOOKASSA === '1'
}

function authHeader() {
  const shopId = process.env.YOOKASSA_SHOP_ID
  const secret = process.env.YOOKASSA_SECRET_KEY
  if (!shopId || !secret) {
    throw new Error('Не заданы YOOKASSA_SHOP_ID / YOOKASSA_SECRET_KEY')
  }
  return `Basic ${Buffer.from(`${shopId}:${secret}`).toString('base64')}`
}

async function callApi(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: authHeader(),
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  })

  const text = await response.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }

  if (!response.ok) {
    const message = data?.description || data?.error || text || `HTTP ${response.status}`
    const error = new Error(`ЮKassa: ${message}`)
    error.status = response.status
    error.data = data
    throw error
  }
  return data
}

// Создание платежа. Возвращает объект платежа ЮKassa (id, status, confirmation.confirmation_url).
async function createPayment({ amountRub, description, returnUrl, metadata, receipt, idempotenceKey }) {
  if (mockEnabled()) return mockCreatePayment({ amountRub, description, returnUrl, metadata })

  const payload = {
    amount: { value: Number(amountRub).toFixed(2), currency: 'RUB' },
    capture: true,
    confirmation: { type: 'redirect', return_url: returnUrl },
    description,
    metadata
  }
  if (receipt) payload.receipt = receipt

  return callApi('/payments', {
    method: 'POST',
    headers: { 'Idempotence-Key': idempotenceKey },
    body: JSON.stringify(payload)
  })
}

// Информация о платеже. Нужна для перепроверки статуса:
// ни телу вебхука, ни параметрам после редиректа доверять нельзя.
async function getPayment(paymentId) {
  if (mockEnabled()) return mockGetPayment(paymentId)
  return callApi(`/payments/${encodeURIComponent(paymentId)}`, { method: 'GET' })
}

// --- фейковая касса для локальных тестов (MOCK_YOOKASSA=1) ---

async function mockCreatePayment({ amountRub, description, returnUrl, metadata }) {
  const id = `mock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  await store.savePayment({
    id,
    tgId: Number(metadata.tg_id),
    status: 'pending',
    amount: Number(amountRub).toFixed(2),
    description,
    createdAt: new Date().toISOString()
  })
  return {
    id,
    status: 'pending',
    paid: false,
    amount: { value: Number(amountRub).toFixed(2), currency: 'RUB' },
    description,
    metadata,
    confirmation: {
      type: 'redirect',
      confirmation_url: `/mock-pay.html?orderId=${encodeURIComponent(id)}`,
      return_url: returnUrl
    }
  }
}

async function mockGetPayment(paymentId) {
  const record = await store.getPayment(paymentId)
  if (!record) return null
  return {
    id: record.id,
    status: record.status === 'succeeded' ? 'succeeded' : 'pending',
    paid: record.status === 'succeeded',
    amount: { value: record.amount, currency: 'RUB' },
    metadata: { tg_id: String(record.tgId) }
  }
}

module.exports = { createPayment, getPayment, mockEnabled }
