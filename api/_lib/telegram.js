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

// Токенов может быть несколько: пока mini app открывается из одного бота, но
// при переезде на основной бот можно указать оба и не ломать тех, кто уже в приложении.
function botTokens() {
  const tokens = []
  const list = process.env.TELEGRAM_BOT_TOKENS
  if (list) {
    for (const item of list.split(',')) {
      const value = item.trim()
      if (value) tokens.push(value)
    }
  }
  if (process.env.TELEGRAM_BOT_TOKEN) tokens.push(process.env.TELEGRAM_BOT_TOKEN.trim())
  return [...new Set(tokens)]
}

// Возвращает { id, name, dev } или null.
// В дев-режиме (ALLOW_DEV_AUTH=1) разрешён вход по devTgId — только для локальных тестов.
function resolveUser(body) {
  const initData = body && body.initData
  for (const token of botTokens()) {
    const user = validateTelegramInitData(initData, token)
    if (user) return { id: Number(user.id), name: user.username || user.first_name || null, dev: false }
  }

  if (process.env.ALLOW_DEV_AUTH === '1') {
    const devId = Number(body && body.devTgId)
    if (Number.isFinite(devId) && devId > 0) return { id: devId, name: 'dev', dev: true }
  }
  return null
}

module.exports = { validateTelegramInitData, resolveUser }
