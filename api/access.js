// POST /api/access
// Тело: { initData, devTgId?, orderId? }
// Ответ: { ok, paid, paidAt, paymentId }
//
// Если доступа нет, но есть orderId (вернулись с оплаты) или незавершённые платежи —
// спрашиваем ЮKassa напрямую. Это страховка на случай, если вебхук не дошёл.

const { resolveUser } = require('./_lib/telegram')
const yookassa = require('./_lib/yookassa')
const store = require('./_lib/store')
const { grantFromPayment, priceRub } = require('./_lib/grant')

async function tryOrders(tgId, orderId) {
  const ids = []
  if (orderId) ids.push(String(orderId))
  try {
    const pending = await store.listPendingPayments(tgId)
    for (const item of pending) {
      if (!ids.includes(String(item.id))) ids.push(String(item.id))
    }
  } catch (error) {
    console.warn('Не удалось получить список платежей:', error.message)
  }

  for (const id of ids.slice(0, 5)) {
    try {
      const payment = await yookassa.getPayment(id)
      if (!payment) continue
      if (payment.status === 'canceled') {
        await store.setPaymentStatus(id, 'canceled').catch(() => {})
        continue
      }
      const granted = await grantFromPayment(payment)
      if (granted) return granted
    } catch (error) {
      console.warn('Не удалось проверить платёж', id, error.message)
    }
  }
  return null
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
    let access = await store.getAccess(user.id)
    if (!access) access = await tryOrders(user.id, body.orderId)

    res.status(200).json({
      ok: true,
      paid: Boolean(access),
      paidAt: access ? access.paidAt : null,
      paymentId: access ? access.paymentId : null,
      price: priceRub()
    })
  } catch (error) {
    console.error('Ошибка проверки доступа:', error.message)
    res.status(500).json({ ok: false, error: 'access_failed' })
  }
}
