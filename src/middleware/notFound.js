import { AppError } from '../errors.js'

/** Реєструється після всіх маршрутів: якщо жоден не відповів, передає помилку 404 далі. */
export function notFound(req, res, next) {
  next(AppError.notFound(`Маршрут ${req.method} ${req.originalUrl} не існує`, 'ROUTE_NOT_FOUND'))
}
