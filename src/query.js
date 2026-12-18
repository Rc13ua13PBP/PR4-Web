import { AppError } from './errors.js'

export const DEFAULT_LIMIT = 10
export const MAX_LIMIT = 100

/** Ціле число з рядка запиту; повертає NaN, якщо рядок не є записом цілого числа. */
function toInt(raw) {
  return typeof raw === 'string' && /^-?\d+$/.test(raw) ? Number(raw) : NaN
}

/**
 * Розбір page і limit. page ≥ 1, limit від 1 до 100.
 * Некоректні значення не підміняються мовчки, а дають 400 — клієнт має знати про помилку.
 */
export function parsePagination(query) {
  const details = []
  const page = query.page === undefined ? 1 : toInt(query.page)
  const limit = query.limit === undefined ? DEFAULT_LIMIT : toInt(query.limit)
  // isSafeInteger: дуже великі числа втрачають точність і зламали б метадані сторінки
  if (!Number.isSafeInteger(page) || page < 1) details.push({ field: 'page', message: 'ціле число від 1 до 2^53 − 1' })
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    details.push({ field: 'limit', message: `ціле число від 1 до ${MAX_LIMIT}` })
  }
  if (details.length) throw AppError.badRequest('INVALID_PAGINATION', 'Некоректні параметри пагінації', details)
  return { page, limit }
}

/**
 * Розбір sort: назва поля з білого списку, префікс «-» — за спаданням.
 * Кілька полів через кому: sort=status,-createdAt.
 * Поле поза білим списком (зокрема приватне) → 400, а не тихе ігнорування.
 */
export function parseSort(raw, allowed, fallback) {
  if (raw !== undefined && (typeof raw !== 'string' || raw === '')) {
    throw AppError.badRequest('INVALID_SORT', 'Параметр sort не може бути порожнім', { allowed })
  }
  const value = raw === undefined ? fallback : raw
  const keys = value.split(',').map((part) => {
    const desc = part.startsWith('-')
    const field = desc ? part.slice(1) : part
    if (!allowed.includes(field)) {
      throw AppError.badRequest('INVALID_SORT', `Сортування за полем «${field}» не підтримується`, {
        allowed,
      })
    }
    return { field, dir: desc ? -1 : 1 }
  })
  return keys
}

/** Стабільне сортування копії масиву за списком ключів. */
export function sortItems(items, keys) {
  return [...items].sort((a, b) => {
    for (const { field, dir } of keys) {
      const x = a[field]
      const y = b[field]
      if (x === y) continue
      if (x === undefined) return 1
      if (y === undefined) return -1
      const cmp = typeof x === 'string' ? x.localeCompare(y, 'uk') : x - y
      if (cmp !== 0) return cmp * dir
    }
    return a.id - b.id
  })
}

/** Вирізає сторінку і повертає метадані: page, limit, total, pages. */
export function paginate(items, { page, limit }) {
  const total = items.length
  const pages = Math.max(1, Math.ceil(total / limit))
  const start = (page - 1) * limit
  return {
    data: items.slice(start, start + limit),
    meta: { page, limit, total, pages },
  }
}

/** Рядок пошуку q: до 100 символів (як у специфікації). */
export function parseSearch(raw) {
  if (raw === undefined) return undefined
  if (typeof raw !== 'string' || raw.length > 100) {
    throw AppError.badRequest('INVALID_FILTER', 'Некоректні параметри фільтра', [
      { field: 'q', message: 'рядок до 100 символів' },
    ])
  }
  return raw.toLowerCase()
}
