import { readFileSync } from 'node:fs'
import express from 'express'
import swaggerUi from 'swagger-ui-express'
import YAML from 'yaml'
import { createStore } from './store.js'
import { requestLogger } from './middleware/requestLogger.js'
import { notFound } from './middleware/notFound.js'
import { createMethodNotAllowed } from './middleware/methodNotAllowed.js'
import { errorHandler } from './middleware/errorHandler.js'
import { ordersRouter } from './routes/orders.js'
import { itemsRouter } from './routes/items.js'
import { customersRouter } from './routes/customers.js'

// Специфікація — єдине джерело правди: її показує Swagger UI і за нею перевіряються тести
export const spec = YAML.parse(readFileSync(new URL('../openapi.yaml', import.meta.url), 'utf8'))

export function createApp({ store = createStore() } = {}) {
  const app = express()
  app.set('etag', false) // ETag для замовлень ставимо самі (routes/orders.js)

  app.use(requestLogger)
  app.use(express.json({ limit: '10kb' }))

  // Документація: інтерактивна сторінка і специфікація у JSON
  app.get('/openapi.json', (req, res) => res.json(spec))
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'Замовлення API — документація' }))

  // Версія API в префіксі шляху
  app.use('/api/v1/orders/:orderId/items', itemsRouter(store))
  app.use('/api/v1/orders', ordersRouter(store))
  app.use('/api/v1/customers', customersRouter(store))

  app.use(createMethodNotAllowed(spec)) // відомий шлях, але непідтримуваний метод → 405
  app.use(notFound)
  app.use(errorHandler)
  return app
}
