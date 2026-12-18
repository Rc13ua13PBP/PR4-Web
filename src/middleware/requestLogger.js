import { randomUUID } from 'node:crypto'

/**
 * Перший у ланцюзі. Присвоює запиту ідентифікатор (із заголовка X-Request-Id або новий),
 * повертає його в заголовку відповіді і після завершення пише рядок журналу:
 *   2026-12-18T02:55:01.123Z [a1b2c3d4] GET /api/books/2 200 1.2ms
 */
export function requestLogger(req, res, next) {
  const start = process.hrtime.bigint()
  const incoming = req.get('X-Request-Id')
  req.id = incoming && incoming.length <= 100 ? incoming : randomUUID()
  res.setHeader('X-Request-Id', req.id)

  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6
    const shortId = req.id.slice(0, 8)
    console.log(
      `${new Date().toISOString()} [${shortId}] ${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms`,
    )
  })

  next()
}
