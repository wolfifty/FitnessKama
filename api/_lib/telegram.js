// Проверка подлинности данных, которые Telegram передаёт мини-приложению.
// initData подписан токеном бота: подделать user.id снаружи нельзя.

const crypto = require('node:crypto')

function validateTelegramInitData(initData, botToken) {
  if (!initData || !botToken) return null
  const params = new URLSearchParams(initData)
  const hash = params.get('hash')
  if (!hash) return null
  params.delete('hash')

  const pairs = []
  for (const [key, value] of params.entries()) pairs.push(`${key}=${value}`)
  pairs.sort()
  const dataCheckString = pairs.join('\n')

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest()
  const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex')

  if (computedHash.length !== hash.length) return null
  if (!crypto.timingSafeEqual(Buffer.from(computedHash), Buffer.from(hash))) return null

  const userJson = params.get('user')
  if (!userJson) return null
  try {
    const user = JSON.parse(userJson)
    return user && user.id ? user : null
  } catch {
    return null
  }
}

// Возвращает { id, name, dev } или null.
// В дев-режиме (ALLOW_DEV_AUTH=1) разрешён вход по devTgId — только для локальных тестов.
function resolveUser(body) {
  const token = process.env.TELEGRAM_BOT_TOKEN
  const user = validateTelegramInitData(body && body.initData, token)
  if (user) return { id: Number(user.id), name: user.username || user.first_name || null, dev: false }

  if (process.env.ALLOW_DEV_AUTH === '1') {
    const devId = Number(body && body.devTgId)
    if (Number.isFinite(devId) && devId > 0) return { id: devId, name: 'dev', dev: true }
  }
  return null
}

module.exports = { validateTelegramInitData, resolveUser }
