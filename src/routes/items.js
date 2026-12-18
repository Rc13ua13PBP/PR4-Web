import { Router } from 'express'
import { AppError } from '../errors.js'
import { paginate, parsePagination, parseSort, sortItems } from '../query.js'
import { parseId, rules, validateBody } from '../validate.js'

const SORT_FIELDS = ['id', 'productName', 'quantity', 'unitPrice']

/**
 * Вкладений ресурс «Товари у замовленні»: /api/v1/orders/{orderId}/items.
 * Позиція існує лише в межах свого замовлення.
 */
export function itemsRouter(store) {
  const router = Router({ mergeParams: true }) // щоб бачити :orderId з батьківського шляху

  const findOrder = (req) => {
    const orderId = parseId(req.params.orderId, 'orderId')
    const order = store.orders.find((o) => o.id === orderId)
    if (!order) throw AppError.notFound(`Замовлення з id ${orderId} не знайдено`, 'ORDER_NOT_FOUND')
    return order
  }

  const findItem = (req, order) => {
    const itemId = parseId(req.params.itemId, 'itemId')
    const item = store.items.find((i) => i.id === itemId && i.orderId === order.id)
    if (!item) throw AppError.notFound(`Позицію ${itemId} у замовленні ${order.id} не знайдено`, 'ITEM_NOT_FOUND')
    return item
  }

  router.get('/', (req, res) => {
    const order = findOrder(req)
    const pagination = parsePagination(req.query)
    const sort = parseSort(req.query.sort, SORT_FIELDS, 'id')
    const list = store.items.filter((i) => i.orderId === order.id)
    res.json(paginate(sortItems(list, sort), pagination))
  })

  router.get('/:itemId', (req, res) => {
    res.json(findItem(req, findOrder(req)))
  })

  router.post('/', (req, res) => {
    const order = findOrder(req)
    const data = validateBody(req.body, rules.item)
    const item = { id: store.nextId.items++, orderId: order.id, ...data }
    store.items.push(item)
    res.status(201).location(`/api/v1/orders/${order.id}/items/${item.id}`).json(item)
  })

  router.delete('/:itemId', (req, res) => {
    const item = findItem(req, findOrder(req))
    store.items.splice(store.items.indexOf(item), 1)
    res.status(204).end()
  })

  return router
}
