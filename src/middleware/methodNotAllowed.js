import { AppError } from '../errors.js'

/**
 * 405 Method Not Allowed для методів, яких немає в специфікації для наявного шляху.
 * Шаблони шляхів беруться з openapi.yaml, тому список дозволених методів (заголовок Allow)
 * завжди збігається з документацією. Ставиться після маршрутів і перед notFound.
 */
export function createMethodNotAllowed(spec, basePath = '/api/v1') {
  const METHODS = ['get', 'post', 'put', 'patch', 'delete']
  const routes = Object.entries(spec.paths).map(([path, item]) => ({
    re: new RegExp(`^${basePath}${path.replace(/\{[^}]+\}/g, '[^/]+')}/?$`),
    allow: METHODS.filter((m) => item[m]).map((m) => m.toUpperCase()),
  }))

  return function methodNotAllowed(req, res, next) {
    const route = routes.find((r) => r.re.test(req.path))
    if (!route) return next() // шляху немає зовсім → далі спрацює notFound (404)
    const allow = route.allow.includes('GET') ? [...route.allow, 'HEAD'] : route.allow
    res.setHeader('Allow', allow.join(', '))
    next(new AppError(405, 'METHOD_NOT_ALLOWED', `Метод ${req.method} не підтримується для ${req.path}`, { allow }))
  }
}
