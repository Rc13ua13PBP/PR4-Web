import { AppError } from './errors.js'

export const ORDER_STATUSES = ['new', 'paid', 'shipped', 'delivered', 'cancelled']

/** Сьогоднішня дата у форматі YYYY-MM-DD (UTC). */
const today = () => new Date().toISOString().slice(0, 10)

export function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

/**
 * Правила полів. Для кожного поля — функція перевірки, що повертає текст помилки або null.
 * required — чи обов'язкове поле при створенні (POST) і повній заміні (PUT).
 */
export const rules = {
  order: {
    number: {
      required: true,
      check: (v) => (typeof v === 'string' && /^ORD-\d{4}-\d{4}$/.test(v) ? null : 'формат ORD-РРРР-NNNN'),
    },
    customerId: {
      required: true,
      check: (v) => (Number.isInteger(v) && v > 0 ? null : 'додатне ціле число'),
    },
    status: {
      required: false,
      check: (v) => (ORDER_STATUSES.includes(v) ? null : `одне з: ${ORDER_STATUSES.join(', ')}`),
    },
    deliveryAddress: {
      required: true,
      check: (v) => (typeof v === 'string' && v.trim().length >= 5 && v.trim().length <= 200 ? null : 'рядок від 5 до 200 символів'),
    },
    deliveryDate: {
      required: true,
      check: (v) => {
        if (!isValidDate(v)) return 'дата у форматі YYYY-MM-DD'
        return v >= today() ? null : 'дата доставки не може бути в минулому'
      },
    },
    comment: {
      required: false,
      check: (v) => (typeof v === 'string' && v.length <= 500 ? null : 'рядок до 500 символів'),
    },
  },
  customer: {
    name: {
      required: true,
      check: (v) => (typeof v === 'string' && v.trim().length >= 2 && v.trim().length <= 100 ? null : 'рядок від 2 до 100 символів'),
    },
    email: {
      required: true,
      check: (v) => (typeof v === 'string' && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : 'коректна адреса e-mail'),
    },
    phone: {
      required: false,
      check: (v) => (typeof v === 'string' && /^\+?[0-9]{10,15}$/.test(v) ? null : 'від 10 до 15 цифр, можна з «+» на початку'),
    },
  },
  item: {
    productName: {
      required: true,
      check: (v) => (typeof v === 'string' && v.trim().length >= 2 && v.trim().length <= 100 ? null : 'рядок від 2 до 100 символів'),
    },
    quantity: {
      required: true,
      check: (v) => (Number.isInteger(v) && v >= 1 && v <= 1000 ? null : 'ціле число від 1 до 1000'),
    },
    unitPrice: {
      required: true,
      check: (v) =>
        typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1_000_000 && Math.abs(Math.round(v * 100) - v * 100) < 1e-6
          ? null
          : 'число від 0.01 до 1 000 000, не більше 2 знаків після коми',
    },
  },
}

/**
 * Перевіряє тіло запиту за набором правил.
 * - partial = false (POST, PUT): обов'язкові поля мають бути присутні;
 * - partial = true (PATCH): усі поля необов'язкові, але присутні мають бути коректними.
 * Невідомі поля (зокрема id, createdAt, total) відхиляються — так само, як
 * additionalProperties: false у специфікації. Повертає лише дозволені поля.
 */
export function validateBody(body, fieldRules, { partial = false } = {}) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw AppError.badRequest('VALIDATION_ERROR', 'Тіло запиту має бути JSON-об’єктом', [
      { field: '(body)', message: 'очікується об’єкт' },
    ])
  }

  const details = []
  for (const key of Object.keys(body)) {
    if (!(key in fieldRules)) details.push({ field: key, message: 'невідоме поле' })
  }

  const clean = {}
  for (const [field, rule] of Object.entries(fieldRules)) {
    const value = body[field]
    if (value === undefined) {
      if (rule.required && !partial) details.push({ field, message: 'обов’язкове поле' })
      continue
    }
    const error = rule.check(value)
    if (error) details.push({ field, message: error })
    else clean[field] = typeof value === 'string' ? value.trim() : value
  }

  if (partial && Object.keys(body).length === 0) {
    details.push({ field: '(body)', message: 'потрібне хоча б одне поле для зміни' })
  }

  if (details.length) throw AppError.badRequest('VALIDATION_ERROR', 'Дані не пройшли перевірку', details)
  return clean
}

/** Перевірка числового параметра шляху (id, orderId, itemId). */
export function parseId(raw, name = 'id') {
  const id = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(id) || id <= 0) {
    throw AppError.badRequest('INVALID_ID', `Параметр ${name} має бути додатним цілим числом, отримано «${raw}»`)
  }
  return id
}
