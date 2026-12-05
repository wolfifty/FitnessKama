// POST /api/pay
// Тело: { initData, devTgId?, receiptEmail? }
// Ответ: { ok, paid: true } — уже оплачено, либо { ok, paid: false, paymentId, confirmationUrl }

const { resolveUser } = require('./_lib/telegram')
const yookassa = require('./_lib/yookassa')
const store = require('./_lib/store')
const { priceRub } = require('./_lib/grant')

const DESCRIPTION = 'Доступ к видеокурсу «Интимная гимнастика + Камасутра»'

function siteUrl() {
  const url = process.env.SITE_URL || 'http://localhost:3000'
  return url.replace(/\/+$/, '')
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim())
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'method_not_allowed' })
    return
  }

  const body = req.body || {}
  const user = resolveUser(body)
  if (!user) {
    res.status(401).json({ ok: false, error: 'unauthorized' })
    return
  }

  try {
    const existing = await store.getAccess(user.id)
    if (existing) {
      res.status(200).json({ ok: true, paid: true, paidAt: existing.paidAt })
      return
    }

    const receiptEmail = String(body.receiptEmail || '').trim()
    const receiptRequired = process.env.RECEIPT_REQUIRED === '1'
    if (receiptRequired && !isEmail(receiptEmail)) {
      res.status(400).json({ ok: false, error: 'email_required' })
      return
    }

    const payment = await yookassa.createPayment({
      amountRub: priceRub(),
      description: DESCRIPTION,
      returnUrl: `${siteUrl()}/paid.html`,
      metadata: { tg_id: String(user.id) },
      receipt: receiptRequired
        ? {
            customer: { email: receiptEmail },
            items: [{
              description: DESCRIPTION,
              quantity: '1.00',
              amount: { value: priceRub().toFixed(2), currency: 'RUB' },
              vat_code: Number(process.env.VAT_CODE || 1),
              payment_subject: 'service',
              payment_mode: 'full_payment'
            }]
          }
        : null,
      idempotenceKey: `pay-${user.id}-${Date.now()}`
    })

    await store.savePayment({
      id: payment.id,
      tgId: user.id,
      status: payment.status || 'pending',
      amount: priceRub().toFixed(2),
      description: DESCRIPTION,
      createdAt: new Date().toISOString()
    })

    res.status(200).json({
      ok: true,
      paid: false,
      paymentId: payment.id,
      confirmationUrl: payment.confirmation && payment.confirmation.confirmation_url,
      mock: yookassa.mockEnabled()
    })
  } catch (error) {
    console.error('Ошибка создания платежа:', error.message, error.data || '')
    res.status(502).json({ ok: false, error: 'payment_create_failed', message: error.message })
  }
}
