// POST /api/yookassa/webhook
// HTTP-уведомления ЮKassa. URL прописывается в личном кабинете:
// Настройки → HTTP-уведомления, события payment.succeeded / payment.canceled.
//
// Важно: телу запроса не верим. Берём из него только id платежа
// и перезапрашиваем платёж через API.

const yookassa = require('../_lib/yookassa')
const store = require('../_lib/store')
const { grantFromPayment } = require('../_lib/grant')

module.exports = async function handler(req, res) {
  // ЮKassa ждёт 200 и повторяет попытку при ошибке — отвечаем быстро и всегда 200,
  // иначе уведомление будет приходить по кругу.
  if (req.method !== 'POST') {
    res.status(200).json({ ok: true })
    return
  }

  const notification = req.body || {}
  const paymentId = notification.object && notification.object.id

  try {
    if (notification.event === 'payment.succeeded' && paymentId) {
      const payment = await yookassa.getPayment(paymentId)
      const granted = await grantFromPayment(payment)
      if (granted) {
        console.log('Доступ выдан по вебхуку:', paymentId, 'tg_id:', granted.tgId)
      } else {
        console.warn('Платёж не принят для выдачи доступа:', paymentId)
      }
      await store.setPaymentStatus(paymentId, 'succeeded').catch(() => {})
    } else if (notification.event === 'payment.canceled' && paymentId) {
      await store.setPaymentStatus(paymentId, 'canceled').catch(() => {})
    }
  } catch (error) {
    console.error('Ошибка обработки вебхука:', error.message)
  }

  res.status(200).json({ ok: true })
}
