// POST /api/admin/access
// Тело: { token, action: 'grant' | 'revoke', tgId }
// Нужен, когда человек оплатил, а доступ не выдался (оплата с другого аккаунта,
// сбой вебхука), или когда оформляется возврат.
//
// Защита: секрет ADMIN_TOKEN из переменных окружения. Без него эндпоинт отвечает 404 —
// то есть на неподготовленном окружении его как бы не существует.

const store = require('../_lib/store')

function priceRub() {
  return Number(process.env.PRICE_RUB || 7900)
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''))
  const right = Buffer.from(String(b || ''))
  if (left.length !== right.length) return false
  return require('node:crypto').timingSafeEqual(left, right)
}

module.exports = async function handler(req, res) {
  const secret = process.env.ADMIN_TOKEN
  if (!secret) {
    res.status(404).json({ ok: false, error: 'not_found' })
    return
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'method_not_allowed' })
    return
  }

  const body = req.body || {}
  if (!safeEqual(body.token, secret)) {
    res.status(401).json({ ok: false, error: 'unauthorized' })
    return
  }

  const tgId = Number(body.tgId)
  if (!Number.isFinite(tgId) || tgId <= 0) {
    res.status(400).json({ ok: false, error: 'bad_tg_id' })
    return
  }

  try {
    if (body.action === 'revoke') {
      await store.revokeAccess(tgId)
      res.status(200).json({ ok: true, action: 'revoke', tgId })
      return
    }

    const record = await store.grantAccess({
      tgId,
      paymentId: `manual:${Date.now()}`,
      amount: priceRub().toFixed(2),
      paidAt: new Date().toISOString()
    })
    res.status(200).json({ ok: true, action: 'grant', tgId, paidAt: record.paidAt })
  } catch (error) {
    console.error('Ошибка админ-доступа:', error.message)
    res.status(500).json({ ok: false, error: 'failed', message: error.message })
  }
}
