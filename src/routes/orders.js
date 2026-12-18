import { createHash } from 'node:crypto'
import { Router } from 'express'
import { AppError } from '../errors.js'
import { paginate, parsePagination, parseSearch, parseSort, sortItems } from '../query.js'
import { toPublicOrder } from '../store.js'
import { isValidDate, ORDER_STATUSES, parseId, rules, validateBody } from '../validate.js'

const SORT_FIELDS = ['createdAt', 'number', 'total', 'deliveryDate', 'status']
const BASE = '/api/v1/orders'

/** JSON із відсортованими ключами: однакові дані дають однаковий рядок незалежно від порядку полів. */
const canonical = (obj) => JSON.stringify(Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b))))

/** Сильний ETag: хеш від JSON-представлення ресурсу. */
export const etagOf = (resource) =>
  `"${createHash('sha1').update(canonical(resource)).digest('hex').slice(0, 20)}"`

/** Чи збігається ETag з будь-яким значенням у заголовку If-None-Match / If-Match. */
const matches = (header, etag) =>
  header.split(',').map((s) => s.trim()).some((v) => v === '*' || v === etag || v === `W/${etag}`)

export function ordersRouter(store) {
  const router = Router()

  const findOrder = (id) => {
    const order = store.orders.find((o) => o.id === id)
    if (!order) throw AppError.notFound(`Замовлення з id ${id} не знайдено`, 'ORDER_NOT_FOUND')
    return order
  }

  const assertCustomer = (customerId) => {
    if (!store.customers.some((c) => c.id === customerId)) {
      throw AppError.badRequest('UNKNOWN_CUSTOMER', `Клієнта з id ${customerId} не існує`, [
        { field: 'customerId', message: 'клієнта не знайдено' },
      ])
    }
  }

  const assertUniqueNumber = (number, exceptId) => {
    if (store.orders.some((o) => o.number === number && o.id !== exceptId)) {
      throw AppError.conflict('DUPLICATE_NUMBER', `Замовлення з номером ${number} уже існує`, [
        { field: 'number', message: 'номер має бути унікальним' },
      ])
    }
  }

  /**
   * Замінює дані замовлення. id і createdAt не змінюються, приватні поля зберігаються.
   * updatedAt оновлюється лише тоді, коли дані справді змінились — тому повторний
   * однаковий PUT не змінює ні стан, ні ETag (ідемпотентність).
   */
  const commit = (order, next) => {
    const { id, createdAt, updatedAt, internalNote } = order
    const replacement = { id, ...next, createdAt, updatedAt }
    if (internalNote !== undefined) replacement.internalNote = internalNote
    const changed = canonical({ ...order, updatedAt: null }) !== canonical({ ...replacement, updatedAt: null })
    for (const key of Object.keys(order)) delete order[key]
    Object.assign(order, replacement)
    if (changed) order.updatedAt = new Date().toISOString()
    return order
  }

  // GET /orders — список із фільтрами, сортуванням і пагінацією
  router.get('/', (req, res) => {
    const { q, customerId, status, createdFrom, createdTo } = req.query
    const pagination = parsePagination(req.query)
    const sort = parseSort(req.query.sort, SORT_FIELDS, '-createdAt')

    const details = []
    const custId = customerId === undefined ? undefined : Number(customerId)
    if (customerId !== undefined && (!/^\d+$/.test(customerId) || custId <= 0)) details.push({ field: 'customerId', message: 'додатне ціле число' })
    if (status !== undefined && !ORDER_STATUSES.includes(status)) details.push({ field: 'status', message: `одне з: ${ORDER_STATUSES.join(', ')}` })
    if (createdFrom !== undefined && !isValidDate(createdFrom)) details.push({ field: 'createdFrom', message: 'дата YYYY-MM-DD' })
    if (createdTo !== undefined && !isValidDate(createdTo)) details.push({ field: 'createdTo', message: 'дата YYYY-MM-DD' })
    if (details.length) throw AppError.badRequest('INVALID_FILTER', 'Некоректні параметри фільтра', details)

    let list = store.orders.map((o) => toPublicOrder(store, o))
    const needle = parseSearch(q)
    if (needle) {
      list = list.filter((o) =>
        [o.number, o.deliveryAddress, o.comment ?? ''].some((v) => v.toLowerCase().includes(needle)),
      )
    }
    if (custId !== undefined) list = list.filter((o) => o.customerId === custId)
    if (status !== undefined) list = list.filter((o) => o.status === status)
    if (createdFrom) list = list.filter((o) => o.createdAt.slice(0, 10) >= createdFrom)
    if (createdTo) list = list.filter((o) => o.createdAt.slice(0, 10) <= createdTo)

    res.json(paginate(sortItems(list, sort), pagination))
  })

  // GET /orders/{id} — з ETag і умовним запитом If-None-Match
  router.get('/:id', (req, res) => {
    const body = toPublicOrder(store, findOrder(parseId(req.params.id)))
    const etag = etagOf(body)
    res.setHeader('ETag', etag)
    const inm = req.get('If-None-Match')
    if (inm && matches(inm, etag)) return res.status(304).end()
    res.json(body)
  })

  // POST /orders — створення: 201 + Location
  router.post('/', (req, res) => {
    const data = validateBody(req.body, rules.order)
    assertCustomer(data.customerId)
    assertUniqueNumber(data.number)
    const now = new Date().toISOString()
    const order = { id: store.nextId.orders++, status: 'new', ...data, createdAt: now, updatedAt: now }
    store.orders.push(order)
    const body = toPublicOrder(store, order)
    res.status(201).location(`${BASE}/${order.id}`).setHeader('ETag', etagOf(body))
    res.json(body)
  })

  // PUT /orders/{id} — повна заміна; потребує If-Match (оптимістичне блокування)
  router.put('/:id', (req, res) => {
    const order = findOrder(parseId(req.params.id))
    const ifMatch = req.get('If-Match')
    if (!ifMatch) throw AppError.preconditionRequired()
    if (!matches(ifMatch, etagOf(toPublicOrder(store, order)))) throw AppError.preconditionFailed()

    const data = validateBody(req.body, rules.order)
    assertCustomer(data.customerId)
    assertUniqueNumber(data.number, order.id)
    // Повна заміна: відсутні необов'язкові поля зникають (comment) або стають типовими (status)
    commit(order, { status: 'new', ...data })
    const body = toPublicOrder(store, order)
    res.setHeader('ETag', etagOf(body))
    res.json(body)
  })

  // PATCH /orders/{id} — часткова зміна; If-Match необов'язковий, але якщо є — перевіряється
  router.patch('/:id', (req, res) => {
    const order = findOrder(parseId(req.params.id))
    const ifMatch = req.get('If-Match')
    if (ifMatch && !matches(ifMatch, etagOf(toPublicOrder(store, order)))) throw AppError.preconditionFailed()

    const data = validateBody(req.body, rules.order, { partial: true })
    if (data.customerId !== undefined) assertCustomer(data.customerId)
    if (data.number !== undefined) assertUniqueNumber(data.number, order.id)
    const { id, createdAt, updatedAt, internalNote, ...current } = order
    commit(order, { ...current, ...data })
    const body = toPublicOrder(store, order)
    res.setHeader('ETag', etagOf(body))
    res.json(body)
  })

  // DELETE /orders/{id} — 204 без тіла, каскадне видалення позицій
  router.delete('/:id', (req, res) => {
    const order = findOrder(parseId(req.params.id))
    store.orders.splice(store.orders.indexOf(order), 1)
    for (let i = store.items.length - 1; i >= 0; i--) {
      if (store.items[i].orderId === order.id) store.items.splice(i, 1)
    }
    res.status(204).end()
  })

  return router
}
