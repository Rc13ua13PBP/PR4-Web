/**
 * Сховище в пам'яті з початковими записами. У реальному проєкті тут була б база даних
 * (лабораторна 6). Фабрика createStore() дає кожному застосунку (і кожному тесту) свій стан.
 */
export function createStore() {
  const customers = [
    { id: 1, name: 'Олена Коваль', email: 'olena.koval@example.com', phone: '+380501112233', createdAt: '2026-11-02T09:15:00.000Z' },
    { id: 2, name: 'Андрій Мельник', email: 'andrii.melnyk@example.com', createdAt: '2026-11-10T14:40:00.000Z' },
    { id: 3, name: 'Ірина Бондар', email: 'iryna.bondar@example.com', phone: '+380672223344', createdAt: '2026-11-21T18:05:00.000Z' },
  ]

  const orders = [
    {
      id: 1, number: 'ORD-2026-0001', customerId: 1, status: 'delivered',
      deliveryAddress: 'Одеса, вул. Дерибасівська, 10, кв. 5', deliveryDate: '2026-11-08',
      comment: 'Подзвонити за годину', createdAt: '2026-11-05T10:00:00.000Z', updatedAt: '2026-11-08T16:30:00.000Z',
      internalNote: 'Постійний клієнт, знижка 5%', // приватне поле: не віддається клієнтам API
    },
    {
      id: 2, number: 'ORD-2026-0002', customerId: 2, status: 'shipped',
      deliveryAddress: 'Київ, просп. Перемоги, 37', deliveryDate: '2026-12-20',
      createdAt: '2026-12-01T12:20:00.000Z', updatedAt: '2026-12-03T09:00:00.000Z',
      internalNote: 'Перевірити оплату',
    },
    {
      id: 3, number: 'ORD-2026-0003', customerId: 1, status: 'new',
      deliveryAddress: 'Одеса, вул. Пушкінська, 3', deliveryDate: '2026-12-28',
      comment: 'Залишити біля дверей', createdAt: '2026-12-10T08:45:00.000Z', updatedAt: '2026-12-10T08:45:00.000Z',
    },
    {
      id: 4, number: 'ORD-2026-0004', customerId: 3, status: 'paid',
      deliveryAddress: 'Львів, площа Ринок, 1', deliveryDate: '2026-12-24',
      createdAt: '2026-12-14T17:10:00.000Z', updatedAt: '2026-12-15T11:00:00.000Z',
    },
  ]

  const items = [
    { id: 1, orderId: 1, productName: 'Навушники бездротові', quantity: 1, unitPrice: 1899.0 },
    { id: 2, orderId: 1, productName: 'Чохол для навушників', quantity: 2, unitPrice: 249.5 },
    { id: 3, orderId: 2, productName: 'Клавіатура механічна', quantity: 1, unitPrice: 3450.0 },
    { id: 4, orderId: 3, productName: 'Миша ігрова', quantity: 1, unitPrice: 1299.0 },
    { id: 5, orderId: 3, productName: 'Килимок для миші', quantity: 1, unitPrice: 399.0 },
    { id: 6, orderId: 3, productName: 'USB-хаб на 4 порти', quantity: 2, unitPrice: 459.0 },
    { id: 7, orderId: 4, productName: 'Монітор 27″', quantity: 1, unitPrice: 8999.0 },
  ]

  const nextId = { customers: 4, orders: 5, items: 8 }

  return { customers, orders, items, nextId }
}

const round2 = (n) => Math.round(n * 100) / 100

/** Сума замовлення — похідне значення, обчислюється з позицій, а не зберігається. */
export function orderTotal(store, orderId) {
  return round2(
    store.items.filter((i) => i.orderId === orderId).reduce((sum, i) => sum + i.quantity * i.unitPrice, 0),
  )
}

/** Публічне представлення замовлення: без приватних полів, з обчисленими total та itemsCount. */
export function toPublicOrder(store, order) {
  const { internalNote, ...rest } = order
  return {
    ...rest,
    itemsCount: store.items.filter((i) => i.orderId === order.id).length,
    total: orderTotal(store, order.id),
  }
}
