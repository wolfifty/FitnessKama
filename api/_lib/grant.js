// Выдача доступа по объекту платежа ЮKassa.
// Единственное место, где решается «оплачено → доступ открыт»:
// и вебхук, и проверка после возврата с оплаты вызывают эту функцию.

const store = require('./store')

function priceRub() {
  return Number(process.env.PRICE_RUB || 7900)
}

// Возвращает запись доступа или null, если платёж не годится.
async function grantFromPayment(payment) {
  if (!payment || payment.status !== 'succeeded' || payment.paid !== true) return null

  const tgId = Number(payment.metadata && payment.metadata.tg_id)
  if (!Number.isFinite(tgId) || tgId <= 0) {
    console.warn('Платёж без tg_id в metadata:', payment.id)
    return null
  }

  const value = Number(payment.amount && payment.amount.value)
  if (!Number.isFinite(value) || Math.abs(value - priceRub()) > 0.01) {
    console.warn('Сумма платежа не совпадает с ценой:', payment.id, value)
    return null
  }

  return store.grantAccess({
    tgId,
    paymentId: payment.id,
    amount: value.toFixed(2),
    paidAt: payment.captured_at || new Date().toISOString()
  })
}

module.exports = { grantFromPayment, priceRub }
