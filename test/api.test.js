import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import Ajv from 'ajv'
import addFormats from 'ajv-formats'
import { createApp, spec } from '../src/app.js'

// ---------- Перевірка відповідей за схемами з openapi.yaml (рівень «відмінно») ----------
const ajv = new Ajv({ allErrors: true, strict: false })
addFormats(ajv)
ajv.addSchema({ $id: 'openapi.json', components: spec.components })
const validators = new Map()
function assertSchema(body, name) {
  if (!validators.has(name)) validators.set(name, ajv.compile({ $ref: `openapi.json#/components/schemas/${name}` }))
  const validate = validators.get(name)
  assert.ok(validate(body), `відповідь не відповідає схемі ${name}: ${ajv.errorsText(validate.errors)}`)
}

// ---------- Запуск застосунку зі свіжим сховищем ----------
async function start() {
  const server = createApp().listen(0)
  await new Promise((r) => server.once('listening', r))
  const base = `http://localhost:${server.address().port}/api/v1`
  return { base, close: () => new Promise((r) => server.close(r)) }
}

const silence = () => {
  const { log, error } = console
  console.log = () => {}
  console.error = () => {}
  return () => Object.assign(console, { log, error })
}

const json = (method, body, headers = {}) => ({
  method,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
})

const validOrder = {
  number: 'ORD-2026-0099',
  customerId: 2,
  deliveryAddress: 'Харків, вул. Сумська, 25',
  deliveryDate: '2099-01-15',
  comment: 'Тестове замовлення',
}

/** Запит, що має завершитися помилкою з певним статусом і кодом у єдиному форматі. */
async function expectError(res, status, code) {
  assert.equal(res.status, status)
  const body = await res.json()
  assertSchema(body, 'Error')
  assert.equal(body.error.code, code)
  return body.error
}

let srv
let restore
before(() => {
  restore = silence()
})
after(() => restore())

// ===================================================================
describe('Успішні сценарії: список, пагінація, фільтри, сортування', () => {
  before(async () => (srv = await start()))
  after(() => srv.close())

  it('1. GET /orders — список з метаданими пагінації', async () => {
    const res = await fetch(`${srv.base}/orders`)
    assert.equal(res.status, 200)
    const body = await res.json()
    assertSchema(body, 'OrderPage')
    assert.deepEqual(body.meta, { page: 1, limit: 10, total: 4, pages: 1 })
  })

  it('2. Пагінація: page=2&limit=3 → 1 запис, pages = 2', async () => {
    const body = await (await fetch(`${srv.base}/orders?page=2&limit=3`)).json()
    assert.equal(body.data.length, 1)
    assert.deepEqual(body.meta, { page: 2, limit: 3, total: 4, pages: 2 })
  })

  it('3. Фільтри: customerId=1&status=new', async () => {
    const body = await (await fetch(`${srv.base}/orders?customerId=1&status=new`)).json()
    assert.deepEqual(body.data.map((o) => o.number), ['ORD-2026-0003'])
  })

  it('4. Пошук q без урахування регістру і фільтр за датою створення', async () => {
    const byQ = await (await fetch(`${srv.base}/orders?q=${encodeURIComponent('одеса')}`)).json()
    assert.equal(byQ.meta.total, 2)
    const byDate = await (await fetch(`${srv.base}/orders?createdFrom=2026-12-01&createdTo=2026-12-12`)).json()
    assert.deepEqual(byDate.data.map((o) => o.id).sort(), [2, 3])
  })

  it('5. Сортування sort=-total (за спаданням суми)', async () => {
    const body = await (await fetch(`${srv.base}/orders?sort=-total`)).json()
    const totals = body.data.map((o) => o.total)
    assert.deepEqual(totals, [...totals].sort((a, b) => b - a))
    assert.equal(body.data[0].number, 'ORD-2026-0004')
  })

  it('6. Відповідь не містить приватного поля internalNote', async () => {
    const body = await (await fetch(`${srv.base}/orders/1`)).json()
    assert.equal('internalNote' in body, false)
    assertSchema(body, 'Order')
  })

  it('7. Вкладені маршрути: позиції замовлення і замовлення клієнта', async () => {
    const items = await (await fetch(`${srv.base}/orders/3/items?sort=-unitPrice`)).json()
    assertSchema(items, 'ItemPage')
    assert.equal(items.meta.total, 3)
    assert.equal(items.data[0].productName, 'Миша ігрова')
    const orders = await (await fetch(`${srv.base}/customers/1/orders`)).json()
    assertSchema(orders, 'OrderPage')
    assert.equal(orders.meta.total, 2)
  })

  it('8. GET /customers і GET /customers/{id}', async () => {
    const list = await (await fetch(`${srv.base}/customers?sort=-createdAt&limit=1`)).json()
    assertSchema(list, 'CustomerPage')
    assert.equal(list.data[0].name, 'Ірина Бондар')
    const one = await (await fetch(`${srv.base}/customers/1`)).json()
    assertSchema(one, 'Customer')
  })
})

// ===================================================================
describe('Створення, заміна, зміна, видалення', () => {
  before(async () => (srv = await start()))
  after(() => srv.close())

  it('9. POST /orders → 201, Location, ETag; за Location ресурс читається', async () => {
    const res = await fetch(`${srv.base}/orders`, json('POST', validOrder))
    assert.equal(res.status, 201)
    const location = res.headers.get('location')
    assert.equal(location, '/api/v1/orders/5')
    assert.ok(res.headers.get('etag'))
    const body = await res.json()
    assertSchema(body, 'Order')
    assert.equal(body.status, 'new')
    const again = await fetch(`http://localhost:${new URL(srv.base).port}${location}`)
    assert.equal(again.status, 200)
  })

  it('10. PUT — повна заміна: поле comment, якого немає в тілі, зникає', async () => {
    const etag = (await fetch(`${srv.base}/orders/5`)).headers.get('etag')
    const { comment, ...withoutComment } = validOrder
    const res = await fetch(`${srv.base}/orders/5`, json('PUT', { ...withoutComment, status: 'paid' }, { 'If-Match': etag }))
    assert.equal(res.status, 200)
    const body = await res.json()
    assertSchema(body, 'Order')
    assert.equal(body.status, 'paid')
    assert.equal('comment' in body, false)
  })

  it('11. PATCH з одним полем зберігає решту полів', async () => {
    const before = await (await fetch(`${srv.base}/orders/1`)).json()
    const res = await fetch(`${srv.base}/orders/1`, json('PATCH', { status: 'cancelled' }))
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.status, 'cancelled')
    assert.equal(body.comment, before.comment)
    assert.equal(body.deliveryAddress, before.deliveryAddress)
  })

  it('12. DELETE → 204 з порожнім тілом, позиції видаляються каскадно', async () => {
    const res = await fetch(`${srv.base}/orders/3`, { method: 'DELETE' })
    assert.equal(res.status, 204)
    assert.equal(await res.text(), '')
    assert.equal((await fetch(`${srv.base}/orders/3/items`)).status, 404)
  })

  it('13. Позиції: POST → 201 + Location, DELETE → 204', async () => {
    const res = await fetch(`${srv.base}/orders/1/items`, json('POST', { productName: 'Кабель USB-C', quantity: 2, unitPrice: 199.99 }))
    assert.equal(res.status, 201)
    const item = await res.json()
    assertSchema(item, 'Item')
    assert.equal(res.headers.get('location'), `/api/v1/orders/1/items/${item.id}`)
    const total = (await (await fetch(`${srv.base}/orders/1`)).json()).total
    assert.equal(total, 2398 + 399.98)
    assert.equal((await fetch(`${srv.base}/orders/1/items/${item.id}`, { method: 'DELETE' })).status, 204)
  })

  it('14. POST /customers → 201 + Location; DELETE клієнта без замовлень → 204', async () => {
    const res = await fetch(`${srv.base}/customers`, json('POST', { name: 'Петро Шевчук', email: 'Petro@Example.com' }))
    assert.equal(res.status, 201)
    const c = await res.json()
    assertSchema(c, 'Customer')
    assert.equal(c.email, 'petro@example.com')
    assert.equal(res.headers.get('location'), `/api/v1/customers/${c.id}`)
    assert.equal((await fetch(`${srv.base}/customers/${c.id}`, { method: 'DELETE' })).status, 204)
  })
})

// ===================================================================
describe('Помилки клієнта (400, 409)', () => {
  before(async () => (srv = await start()))
  after(() => srv.close())

  it('15. page=0 і page за межами безпечного цілого → 400 INVALID_PAGINATION', async () => {
    await expectError(await fetch(`${srv.base}/orders?page=0`), 400, 'INVALID_PAGINATION')
    await expectError(await fetch(`${srv.base}/orders?page=461974438254751339643005829120`), 400, 'INVALID_PAGINATION')
  })

  it('16. limit=1000 → 400 INVALID_PAGINATION', async () => {
    const err = await expectError(await fetch(`${srv.base}/orders?limit=1000`), 400, 'INVALID_PAGINATION')
    assert.equal(err.details[0].field, 'limit')
  })

  it('17. sort=price і sort=internalNote → 400 INVALID_SORT (білий список)', async () => {
    const err = await expectError(await fetch(`${srv.base}/orders?sort=price`), 400, 'INVALID_SORT')
    assert.ok(err.details.allowed.includes('total'))
    await expectError(await fetch(`${srv.base}/orders?sort=-internalNote`), 400, 'INVALID_SORT')
  })

  it('18. Порожня адреса і дата доставки в минулому → 400 з усіма помилками', async () => {
    const res = await fetch(`${srv.base}/orders`, json('POST', { ...validOrder, deliveryAddress: '', deliveryDate: '2020-01-01' }))
    const err = await expectError(res, 400, 'VALIDATION_ERROR')
    assert.deepEqual(err.details.map((d) => d.field).sort(), ['deliveryAddress', 'deliveryDate'])
  })

  it('19. Неіснуючий customerId → 400 UNKNOWN_CUSTOMER', async () => {
    await expectError(await fetch(`${srv.base}/orders`, json('POST', { ...validOrder, customerId: 999 })), 400, 'UNKNOWN_CUSTOMER')
  })

  it('20. Дубль номера замовлення → 409 DUPLICATE_NUMBER', async () => {
    await expectError(await fetch(`${srv.base}/orders`, json('POST', { ...validOrder, number: 'ORD-2026-0001' })), 409, 'DUPLICATE_NUMBER')
  })

  it('21. Невідоме або службове поле в тілі (id, total) → 400', async () => {
    const err = await expectError(await fetch(`${srv.base}/orders`, json('POST', { ...validOrder, id: 77, total: 1 })), 400, 'VALIDATION_ERROR')
    assert.deepEqual(err.details.map((d) => d.field).sort(), ['id', 'total'])
  })

  it('22. Позиція з quantity 0 і ціною з 3 знаками після коми → 400', async () => {
    const res = await fetch(`${srv.base}/orders/1/items`, json('POST', { productName: 'Товар', quantity: 0, unitPrice: 10.555 }))
    const err = await expectError(res, 400, 'VALIDATION_ERROR')
    assert.deepEqual(err.details.map((d) => d.field).sort(), ['quantity', 'unitPrice'])
  })

  it('23. Дубль e-mail → 409; видалення клієнта із замовленнями → 409', async () => {
    await expectError(await fetch(`${srv.base}/customers`, json('POST', { name: 'Копія', email: 'olena.koval@example.com' })), 409, 'DUPLICATE_EMAIL')
    await expectError(await fetch(`${srv.base}/customers/1`, { method: 'DELETE' }), 409, 'CUSTOMER_HAS_ORDERS')
  })

  it('24. PATCH з порожнім тілом → 400', async () => {
    await expectError(await fetch(`${srv.base}/orders/1`, json('PATCH', {})), 400, 'VALIDATION_ERROR')
  })

  it('24а. Знахідки Schemathesis: порожній sort і q > 100 символів → 400, ціна 0.29 приймається', async () => {
    await expectError(await fetch(`${srv.base}/orders?sort=`), 400, 'INVALID_SORT')
    await expectError(await fetch(`${srv.base}/customers?q=${'а'.repeat(101)}`), 400, 'INVALID_FILTER')
    const res = await fetch(`${srv.base}/orders/1/items`, json('POST', { productName: 'Наліпка', quantity: 1, unitPrice: 0.29 }))
    assert.equal(res.status, 201)
  })
})

// ===================================================================
describe('Неіснуючі ресурси (404) і некоректні id', () => {
  before(async () => (srv = await start()))
  after(() => srv.close())

  it('25. GET /orders/999 → 404 ORDER_NOT_FOUND', async () => {
    await expectError(await fetch(`${srv.base}/orders/999`), 404, 'ORDER_NOT_FOUND')
  })

  it('26. DELETE /orders/999 → 404', async () => {
    await expectError(await fetch(`${srv.base}/orders/999`, { method: 'DELETE' }), 404, 'ORDER_NOT_FOUND')
  })

  it('27. Нечисловий id і id понад 2^53 − 1 → 400 INVALID_ID', async () => {
    await expectError(await fetch(`${srv.base}/orders/abc`), 400, 'INVALID_ID')
    await expectError(await fetch(`${srv.base}/orders/9223372036854775808`), 400, 'INVALID_ID')
    await expectError(await fetch(`${srv.base}/orders/1/items/x`), 400, 'INVALID_ID')
  })

  it('28. Позиція з іншого замовлення → 404 ITEM_NOT_FOUND', async () => {
    await expectError(await fetch(`${srv.base}/orders/2/items/1`), 404, 'ITEM_NOT_FOUND')
  })

  it('29. Невідомий маршрут → 404 у форматі JSON', async () => {
    await expectError(await fetch(`${srv.base}/createOrder`), 404, 'ROUTE_NOT_FOUND')
  })

  it('29а. Непідтримуваний метод для наявного шляху → 405 з Allow; неіснуюча дата у фільтрі → 400', async () => {
    const res = await fetch(`${srv.base}/orders/1`, { method: 'POST' })
    assert.equal(res.headers.get('allow'), 'GET, PUT, PATCH, DELETE, HEAD')
    await expectError(res, 405, 'METHOD_NOT_ALLOWED')
    await expectError(await fetch(`${srv.base}/orders?createdFrom=2026-13-45`), 400, 'INVALID_FILTER')
  })
})

// ===================================================================
describe('Умовні запити: ETag, If-None-Match, If-Match (рівень «добре»)', () => {
  before(async () => (srv = await start()))
  after(() => srv.close())

  it('30. If-None-Match з поточним ETag → 304 без тіла', async () => {
    const etag = (await fetch(`${srv.base}/orders/2`)).headers.get('etag')
    const res = await fetch(`${srv.base}/orders/2`, { headers: { 'If-None-Match': etag } })
    assert.equal(res.status, 304)
    assert.equal(await res.text(), '')
  })

  it('31. PUT без If-Match → 428, із застарілим ETag → 412', async () => {
    const body = { ...validOrder, number: 'ORD-2026-0002', customerId: 2 }
    await expectError(await fetch(`${srv.base}/orders/2`, json('PUT', body)), 428, 'PRECONDITION_REQUIRED')
    const old = (await fetch(`${srv.base}/orders/2`)).headers.get('etag')
    await fetch(`${srv.base}/orders/2`, json('PATCH', { status: 'delivered' })) // хтось інший змінив замовлення
    await expectError(await fetch(`${srv.base}/orders/2`, json('PUT', body, { 'If-Match': old })), 412, 'PRECONDITION_FAILED')
  })

  it('32. Повторний однаковий PUT не змінює стан і ETag (ідемпотентність)', async () => {
    const body = { ...validOrder, number: 'ORD-2026-0002', customerId: 2, status: 'shipped' }
    const e1 = (await fetch(`${srv.base}/orders/2`)).headers.get('etag')
    const first = await fetch(`${srv.base}/orders/2`, json('PUT', body, { 'If-Match': e1 }))
    const e2 = first.headers.get('etag')
    const s1 = await first.json()
    const second = await fetch(`${srv.base}/orders/2`, json('PUT', body, { 'If-Match': e2 }))
    assert.equal(second.status, 200)
    assert.equal(second.headers.get('etag'), e2)
    assert.deepEqual(await second.json(), s1)
  })
})

// ===================================================================
describe('Документація', () => {
  before(async () => (srv = await start()))
  after(() => srv.close())

  it('33. /openapi.json віддає специфікацію, /docs — Swagger UI', async () => {
    const origin = new URL(srv.base).origin
    const specRes = await fetch(`${origin}/openapi.json`)
    assert.equal(specRes.status, 200)
    assert.equal((await specRes.json()).openapi, '3.0.3')
    const docs = await fetch(`${origin}/docs/`)
    assert.equal(docs.status, 200)
    assert.match(await docs.text(), /swagger-ui/)
  })
})
