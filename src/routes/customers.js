import { Router } from 'express'
import { AppError } from '../errors.js'
import { paginate, parsePagination, parseSearch, parseSort, sortItems } from '../query.js'
import { toPublicOrder } from '../store.js'
import { parseId, rules, validateBody } from '../validate.js'

const SORT_FIELDS = ['name', 'createdAt']
const ORDER_SORT_FIELDS = ['createdAt', 'number', 'total', 'deliveryDate', 'status']

export function customersRouter(store) {
  const router = Router()

  const findCustomer = (raw) => {
    const id = parseId(raw)
    const customer = store.customers.find((c) => c.id === id)
    if (!customer) throw AppError.notFound(`Клієнта з id ${id} не знайдено`, 'CUSTOMER_NOT_FOUND')
    return customer
  }

  // GET /customers?q=&sort=&page=&limit=
  router.get('/', (req, res) => {
    const pagination = parsePagination(req.query)
    const sort = parseSort(req.query.sort, SORT_FIELDS, 'name')
    let list = store.customers
    const needle = parseSearch(req.query.q)
    if (needle) {
      list = list.filter((c) => c.name.toLowerCase().includes(needle) || c.email.toLowerCase().includes(needle))
    }
    res.json(paginate(sortItems(list, sort), pagination))
  })

  router.get('/:id', (req, res) => {
    res.json(findCustomer(req.params.id))
  })

  // Вкладений маршрут: замовлення клієнта
  router.get('/:id/orders', (req, res) => {
    const customer = findCustomer(req.params.id)
    const pagination = parsePagination(req.query)
    const sort = parseSort(req.query.sort, ORDER_SORT_FIELDS, '-createdAt')
    const list = store.orders.filter((o) => o.customerId === customer.id).map((o) => toPublicOrder(store, o))
    res.json(paginate(sortItems(list, sort), pagination))
  })

  router.post('/', (req, res) => {
    const data = validateBody(req.body, rules.customer)
    data.email = data.email.toLowerCase()
    if (store.customers.some((c) => c.email === data.email)) {
      throw AppError.conflict('DUPLICATE_EMAIL', `Клієнт з e-mail ${data.email} уже існує`, [
        { field: 'email', message: 'e-mail має бути унікальним' },
      ])
    }
    const customer = { id: store.nextId.customers++, ...data, createdAt: new Date().toISOString() }
    store.customers.push(customer)
    res.status(201).location(`/api/v1/customers/${customer.id}`).json(customer)
  })

  // Клієнта із замовленнями видалити не можна: 409, щоб не залишити «осиротілих» замовлень
  router.delete('/:id', (req, res) => {
    const customer = findCustomer(req.params.id)
    const count = store.orders.filter((o) => o.customerId === customer.id).length
    if (count > 0) {
      throw AppError.conflict('CUSTOMER_HAS_ORDERS', `У клієнта ${count} замовлень(ня), спочатку видаліть їх`)
    }
    store.customers.splice(store.customers.indexOf(customer), 1)
    res.status(204).end()
  })

  return router
}
