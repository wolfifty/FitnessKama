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

  // Если доступ снимали вручную (возврат), платежи, созданные до этого, больше не работают.
  const revokedAt = await store.getRevokedAt(tgId)
  if (revokedAt) {
    const createdAt = payment.created_at || payment.captured_at
    if (!createdAt || new Date(createdAt).getTime() <= new Date(revokedAt).getTime()) {
      console.warn('Платёж создан до снятия доступа, пропускаем:', payment.id)
      return null
    }
  }

  const record = await store.grantAccess({
    tgId,
    paymentId: payment.id,
    amount: value.toFixed(2),
    paidAt: payment.captured_at || new Date().toISOString()
  })

  // Чтобы платёж больше не считался «ожидающим проверки» и не выдавал доступ повторно.
  await store.setPaymentStatus(payment.id, 'succeeded').catch(() => {})

  return record
}

module.exports = { grantFromPayment, priceRub }
