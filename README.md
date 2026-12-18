# Практична робота 4. Проєктування та документування REST API

Бровинський Максим, 23ПР2 · Web-програмування · **Варіант 4: Замовлення — Клієнти — Товари у замовленні**

REST API інтернет-магазину на Express 5 з контрактом OpenAPI 3.0.3, інтерактивною документацією
Swagger UI, фільтруванням, сортуванням за білим списком, пагінацією та умовними запитами (ETag).

## Запуск

```bash
npm install
npm start            # http://localhost:3000/api/v1/orders
npm run dev          # з автоперезапуском
npm run lint:api     # Redocly CLI: перевірка openapi.yaml
npm test             # 35 тестів node:test, відповіді перевіряються за схемами (ajv)
```

Документація: <http://localhost:3000/docs> · специфікація JSON: <http://localhost:3000/openapi.json>

## Маршрути (`/api/v1`)

| Метод | Шлях | Призначення | Коди |
|---|---|---|---|
| GET | `/orders` | список: `q`, `customerId`, `status`, `createdFrom`, `createdTo`, `sort`, `page`, `limit` | 200, 400 |
| POST | `/orders` | створити | 201 + Location, 400, 409 |
| GET | `/orders/{id}` | отримати (ETag, `If-None-Match` → 304) | 200, 304, 400, 404 |
| PUT | `/orders/{id}` | повна заміна, потрібен `If-Match` | 200, 400, 404, 409, 412, 428 |
| PATCH | `/orders/{id}` | часткова зміна | 200, 400, 404, 409, 412 |
| DELETE | `/orders/{id}` | видалити (каскадно з позиціями) | 204, 400, 404 |
| GET | `/orders/{orderId}/items` | позиції замовлення | 200, 400, 404 |
| POST | `/orders/{orderId}/items` | додати позицію | 201 + Location, 400, 404 |
| GET | `/orders/{orderId}/items/{itemId}` | отримати позицію | 200, 400, 404 |
| DELETE | `/orders/{orderId}/items/{itemId}` | видалити позицію | 204, 400, 404 |
| GET | `/customers` | список клієнтів: `q`, `sort`, `page`, `limit` | 200, 400 |
| POST | `/customers` | створити клієнта | 201 + Location, 400, 409 |
| GET | `/customers/{id}` | отримати клієнта | 200, 400, 404 |
| DELETE | `/customers/{id}` | видалити (якщо немає замовлень) | 204, 400, 404, 409 |
| GET | `/customers/{id}/orders` | замовлення клієнта | 200, 400, 404 |

Непідтримуваний метод для наявного шляху → 405 з заголовком `Allow`.
Формат помилки: `{ "error": { "code", "message", "requestId", "details" } }`.

## Структура

```
openapi.yaml          контракт API (OpenAPI 3.0.3)
src/
├── server.js         запуск
├── app.js            createApp({ store }), Swagger UI на /docs
├── store.js          дані в пам'яті, toPublicOrder (без приватних полів, total обчислюється)
├── query.js          page/limit, sort з білим списком, paginate, q
├── validate.js       правила полів, validateBody (POST/PUT/PATCH), parseId
├── errors.js         AppError
├── middleware/       requestLogger, notFound, errorHandler (з ПР3), methodNotAllowed (405)
└── routes/           orders.js, items.js, customers.js
test/api.test.js      35 тестів
```
