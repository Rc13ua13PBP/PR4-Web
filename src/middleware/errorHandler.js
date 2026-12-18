import { AppError } from '../errors.js'

/**
 * Централізований обробник помилок. Express розпізнає його за ЧОТИРМА параметрами,
 * тому `next` обов'язковий у сигнатурі, навіть якщо не використовується в більшості гілок.
 * Реєструється останнім.
 */
export function errorHandler(err, req, res, next) {
  // Якщо відповідь уже почала надсилатись — делегуємо стандартному обробнику Express
  if (res.headersSent) return next(err)

  let error = err

  // Помилки express.json(): некоректний JSON і завелике тіло
  if (err.type === 'entity.parse.failed') {
    error = AppError.badRequest('INVALID_JSON', 'Тіло запиту містить некоректний JSON')
  } else if (err.type === 'entity.too.large') {
    error = new AppError(413, 'PAYLOAD_TOO_LARGE', `Тіло запиту завелике (ліміт ${err.limit} байт)`)
  }

  const isOperational = error instanceof AppError
  const status = isOperational ? error.status : 500

  if (!isOperational) {
    // Програмна помилка: деталі — лише в журнал, клієнт бачить загальне повідомлення
    console.error(`[${req.id?.slice(0, 8) ?? '--------'}] 500 ${req.method} ${req.originalUrl}\n${err.stack}`)
  }

  if (status === 429 && error.details?.retryAfter) {
    res.setHeader('Retry-After', String(error.details.retryAfter))
  }

  const body = {
    error: {
      code: isOperational ? error.code : 'INTERNAL_ERROR',
      message: isOperational ? error.message : 'Внутрішня помилка сервера',
      requestId: req.id,
    },
  }
  if (isOperational && error.details !== undefined) body.error.details = error.details

  res.status(status).json(body)
}
