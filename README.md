# Telegram Mini App — макет (Fitness Kama)

Собрано по загруженным изображениям.

## Что внутри
- `assets/bg-main.png` — общий фон (1‑е фото)
- `assets/plaska-title.png` — плашка‑заголовок на всех страницах (2‑е фото)
- `assets/btn-about.png` — кнопка «Обо мне»
- `assets/btn-path.png` — кнопка «Мой путь»
- `assets/btn-cases.png` — кнопка «Кейсы»
- `assets/btn-mini.png` — кнопка «Мини продукт»
- `assets/btn-consult.png` — кнопка «Консультация»

## Деплой
1. Залей содержимое папки в GitHub (чтобы `index.html` был в корне).
2. Vercel → Import repo → Deploy.

## Оплата и доступ к урокам (ЮKassa)

Доступ проверяется на сервере: страница уроков и адреса видео не отдаются без подтверждённой оплаты.

Файлы: `api/pay.js` (создание платежа), `api/access.js` (проверка доступа), `api/yookassa/webhook.js` (уведомления ЮKassa), `api/_lib/*` (ЮKassa, Telegram, хранилище).

### Локальная проверка без денег

```powershell
copy .env.example .env.local    # оставить MOCK_YOOKASSA=1 и ALLOW_DEV_AUTH=1
node server.js
# открыть http://localhost:3000/?dev_tg_id=1
```

Кнопка «Оплатить 7.900 ₽» → страница тестовой кассы → «Оплатить» → экран «Оплата получена» → в приложении появляется «Мои уроки».

### Проверка с реальным тестовым магазином

В `.env.local`:

```
MOCK_YOOKASSA=0
ALLOW_DEV_AUTH=1
YOOKASSA_SHOP_ID=<shopId тестового магазина>
YOOKASSA_SECRET_KEY=<test_...>
SITE_URL=http://localhost:3000
```

Оплата идёт тестовой картой (`5555 5555 5555 4477`, срок любой будущий, CVC любой). Реальные деньги не списываются.

### Переменные окружения на Vercel

`YOOKASSA_SHOP_ID`, `YOOKASSA_SECRET_KEY`, `TELEGRAM_BOT_TOKEN`, `SITE_URL`, `PRICE_RUB`,
`RECEIPT_REQUIRED`, `VAT_CODE`, и база — `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`
(либо `KV_REST_API_URL` + `KV_REST_API_TOKEN`, если база создана через Vercel KV;
либо `SUPABASE_URL` + `SUPABASE_SERVICE_KEY`).

Хранилище само выбирает драйвер: Upstash → Supabase → локальный файл (последний только для разработки,
на Vercel писать файлы нельзя).

(`ADMIN_IDS` появится вместе с админ-эндпоинтом ручной выдачи доступа на следующем шаге.)

`MOCK_YOOKASSA` и `ALLOW_DEV_AUTH` на проде должны быть выключены (или отсутствовать).

