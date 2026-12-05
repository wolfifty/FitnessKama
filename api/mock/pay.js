// POST /api/mock/pay — только для локальных тестов с MOCK_YOOKASSA=1.
// Имитирует успешную оплату, чтобы прогнать весь сценарий без денег.

const store = require('../_lib/store')

module.exports = async function handler(req, res) {
  if (process.env.MOCK_YOOKASSA !== '1') {
    res.status(404).json({ ok: false, error: 'not_found' })
    return
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'method_not_allowed' })
    return
  }

  const orderId = String((req.body && req.body.orderId) || '')
  const record = await store.getPayment(orderId)
  if (!record) {
    res.status(404).json({ ok: false, error: 'payment_not_found' })
    return
  }

  await store.setPaymentStatus(orderId, 'succeeded')
  res.status(200).json({ ok: true })
}
