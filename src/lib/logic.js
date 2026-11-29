export function deliveredQty(deliveries, customerId, productId) {
  let total = 0
  for (const delivery of deliveries) {
    if (delivery.customerId !== customerId) continue
    for (const item of delivery.items) {
      if (item.productId === productId) total += item.quantity
    }
  }
  return total
}

export function soldQty(settlements, customerId, productId) {
  let total = 0
  for (const settlement of settlements) {
    if (settlement.customerId !== customerId) continue
    for (const item of settlement.items) {
      if (item.productId === productId) total += item.quantitySold
    }
  }
  return total
}

export function wastedQty(wastages = [], customerId, productId) {
  let total = 0
  for (const waste of wastages) {
    if (waste.customerId !== customerId) continue
    for (const item of waste.items || []) {
      if (item.productId === productId) total += item.quantity
    }
  }
  return total
}

export function stockQty(snapshot, customerId, productId) {
  return deliveredQty(snapshot.deliveries, customerId, productId)
    - soldQty(snapshot.settlements, customerId, productId)
    - wastedQty(snapshot.wastages, customerId, productId)
}

export function stockFor(snapshot, customer) {
  const catalog = snapshot.products.filter((product) => {
    if (!product.archived) return true
    return deliveredQty(snapshot.deliveries, customer.id, product.id) > 0
  })
  const direct = snapshot.sales.filter((sale) => sale.customerId === customer.id)
  const lines = catalog.map((product) => {
    const delivered = deliveredQty(snapshot.deliveries, customer.id, product.id)
    const sold = soldQty(snapshot.settlements, customer.id, product.id)
    const wasted = wastedQty(snapshot.wastages, customer.id, product.id)
    const remaining = Math.max(0, delivered - sold - wasted)
    return {
      product,
      delivered,
      sold,
      wasted,
      remaining,
      incomingValue: remaining * priceFor(customer, product),
    }
  })
  const stock = {
    customer,
    lines,
    batchCount: snapshot.deliveries.filter((delivery) => delivery.customerId === customer.id).length,
    directSaleCount: direct.length,
    directRevenue: direct.reduce((sum, sale) => sum + saleTotal(sale), 0),
    account: directAccount(snapshot, customer),
    directCookies: direct.reduce((sum, sale) => sum + (sale.totalQuantity ?? sale.items.reduce((count, item) => count + item.quantity, 0)), 0),
  }
  stock.remainingCookies = lines.reduce((sum, line) => sum + line.remaining, 0)
  stock.deliveredCookies = lines.reduce((sum, line) => sum + line.delivered, 0)
  stock.incomingValue = lines.reduce((sum, line) => sum + line.incomingValue, 0)
  stock.needsRestock = customer.kind === 'consignment' && lines.some((line) => (
    !line.product.archived && line.delivered > 0 && line.remaining === 0
  ))
  return stock
}

export function allStock(snapshot) {
  return snapshot.customers.map((customer) => stockFor(snapshot, customer))
}

export function statsFor(snapshot) {
  let revenue = 0
  let cookieCost = 0
  let cookiesSold = 0
  for (const settlement of snapshot.settlements) {
    revenue += settlement.amountReceived
    for (const item of settlement.items) {
      cookieCost += item.quantitySold * item.costPrice
      cookiesSold += item.quantitySold
    }
  }
  let soldValue = revenue
  for (const payment of snapshot.customerPayments || []) revenue += payment.amount
  for (const sale of snapshot.sales) {
    revenue += sale.amountReceived
    soldValue += saleTotal(sale)
    for (const item of sale.items) {
      cookieCost += item.quantity * item.costPrice
      cookiesSold += item.quantity
    }
  }
  let wasteCost = 0
  let cookiesWasted = 0
  for (const waste of snapshot.wastages || []) {
    for (const item of waste.items || []) {
      wasteCost += item.quantity * item.costPrice
      cookiesWasted += item.quantity
    }
  }
  const expenses = snapshot.expenses.reduce((sum, expense) => sum + expense.amount, 0)
  let commissionEarned = 0
  for (const record of [...snapshot.settlements, ...snapshot.sales]) commissionEarned += record.commission || 0
  const commissionPaid = (snapshot.commissionPayouts || []).reduce((sum, payout) => sum + payout.amount, 0)
  const shops = allStock(snapshot).filter((stock) => stock.customer.kind === 'consignment')
  return {
    revenue,
    expenses,
    incoming: shops.reduce((sum, stock) => sum + stock.incomingValue, 0),
    cookieCost,
    wasteCost,
    cookiesSold,
    cookiesWasted,
    cookiesWithCustomers: shops.reduce((sum, stock) => sum + stock.remainingCookies, 0),
    batchesSent: snapshot.deliveries.length,
    directSales: snapshot.sales.length,
    commissionEarned,
    commissionPaid,
    commissionOwed: commissionEarned - commissionPaid,
    cashProfit: revenue - expenses - commissionPaid,
    cookieMargin: soldValue - cookieCost - wasteCost - commissionEarned,
    owedByCustomers: snapshot.customers.reduce((sum, customer) => sum + Math.max(0, directAccount(snapshot, customer).owed), 0),
  }
}

export function batchNumber(deliveries, delivery) {
  const ordered = deliveries
    .filter((item) => item.customerId === delivery.customerId)
    .slice()
    .sort((a, b) => a.deliveredAt - b.deliveredAt)
  return ordered.findIndex((item) => item.id === delivery.id) + 1
}

export function itemsSummary(products, pairs) {
  return pairs
    .filter((pair) => pair.quantity > 0)
    .map((pair) => {
      const name = products.find((product) => product.id === pair.productId)?.name || 'cookies'
      return `${pair.quantity} ${name}`
    })
    .join(' · ')
}

export function activeProducts(products) {
  return products.filter((product) => !product.archived)
}

const DATE_KEYS = new Set([
  'createdAt',
  'deliveredAt',
  'settledAt',
  'soldAt',
  'spentAt',
  'wastedAt',
  'lastBoughtAt',
  'wantedBy',
  'referredSince',
  'paidAt',
  'handledAt',
])

export function revive(value) {
  if (Array.isArray(value)) return value.map(revive)
  if (value && typeof value === 'object') {
    const next = {}
    for (const [key, entry] of Object.entries(value)) {
      if (DATE_KEYS.has(key) && typeof entry === 'string') next[key] = new Date(entry)
      else next[key] = revive(entry)
    }
    return next
  }
  return value
}

export function seedSnapshot(now = new Date()) {
  return {
    products: [
      { id: 'product-chocolate-chip', name: 'Chocolate Chip', costPrice: 80, sellPrice: 200, color: 0xff6b3e26, createdAt: now, archived: false },
      { id: 'product-red-velvet', name: 'Red Velvet', costPrice: 90, sellPrice: 220, color: 0xff8e2f45, createdAt: now, archived: false },
    ],
    customers: [
      {
        id: 'customer-cafe-912',
        name: 'Cafe 912',
        notes: 'Shop customer. Pays for cookies they sold. Restock when they run out.',
        createdAt: now,
        kind: 'consignment',
      },
    ],
    marketItems: [
      ['market-flour', 'Flour', '1 kg'],
      ['market-butter', 'Butter', ''],
      ['market-white-sugar', 'White sugar', ''],
      ['market-brown-sugar', 'Brown sugar', ''],
      ['market-eggs', 'Eggs', 'tray'],
      ['market-choco-chips', 'Chocolate chips', ''],
      ['market-cocoa', 'Cocoa powder', ''],
      ['market-cream-cheese', 'Cream cheese', ''],
      ['market-red-color', 'Red food coloring', ''],
      ['market-vanilla', 'Vanilla essence', ''],
      ['market-baking-powder', 'Baking powder', ''],
      ['market-milk', 'Milk', ''],
      ['market-boxes', 'Cookie boxes', ''],
    ].map(([id, name, unit]) => ({
      id,
      name,
      usualPrice: 0,
      unit,
      createdAt: now,
      lastBoughtAt: null,
    })),
  }
}

const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

// 64-symbol alphabet, so every random byte maps without bias. 32 symbols ≈ 192 bits.
export function newPortalToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (byte) => TOKEN_ALPHABET[byte & 63]).join('')
}

const HISTORY = 10

function namedItems(products, pairs) {
  return pairs
    .filter((pair) => pair.quantity > 0)
    .map((pair) => ({
      name: products.find((product) => product.id === pair.productId)?.name || 'Cookies',
      qty: pair.quantity,
    }))
}

// The only data a shop ever sees. Sale prices only — never cost prices, other shops, or expenses.
export function portalSnapshot(snapshot, customer) {
  const stock = stockFor(snapshot, customer)
  const mine = (list) => (list || []).filter((entry) => entry.customerId === customer.id)
  return {
    v: 1,
    shop: customer.name,
    catalog: activeProducts(snapshot.products).map((product) => ({
      id: product.id,
      name: product.name,
      price: priceFor(customer, product),
      color: product.color,
    })),
    stock: stock.lines
      .filter((line) => !line.product.archived || line.remaining > 0)
      .map((line) => ({
        name: line.product.name,
        color: line.product.color,
        price: priceFor(customer, line.product),
        remaining: line.remaining,
      })),
    remaining: stock.remainingCookies,
    worth: stock.incomingValue,
    deliveries: mine(snapshot.deliveries).slice(0, HISTORY).map((delivery) => ({
      at: delivery.deliveredAt.getTime(),
      items: namedItems(snapshot.products, delivery.items),
    })),
    payments: mine(snapshot.settlements).slice(0, HISTORY).map((settlement) => ({
      at: settlement.settledAt.getTime(),
      amount: settlement.amountReceived,
      items: namedItems(snapshot.products, settlement.items.map((item) => ({ productId: item.productId, quantity: item.quantitySold }))),
    })),
    waste: mine(snapshot.wastages).slice(0, HISTORY).map((waste) => ({
      at: waste.wastedAt.getTime(),
      items: namedItems(snapshot.products, waste.items),
    })),
    commission: (() => {
      const summary = commissionSummary(snapshot, customer.id)
      if (!summary.active) return null
      return {
        earned: summary.earned,
        paid: summary.paid,
        owed: summary.owed,
        payments: summary.payouts.slice(0, HISTORY).map((payout) => ({ at: payout.paidAt.getTime(), amount: payout.amount })),
      }
    })(),
    requests: mine(snapshot.requests).slice(0, 15).map((request) => ({
      id: request.id,
      at: request.createdAt.getTime(),
      wantedBy: request.wantedBy ? request.wantedBy.getTime() : null,
      items: namedItems(snapshot.products, request.items),
      note: request.note,
      status: request.status,
      reply: request.reply,
    })),
  }
}

// ---- Referral commission -----------------------------------------------------
// A customer can be referred by another customer (e.g. Cafe 912). On the products you pick,
// that customer pays your price plus an extra (fixed Rs per cookie, or a % of your price).
// You collect the extra and owe it to the referrer. Each sale saves the price and the
// extra it was charged, so later changes never rewrite history.

function round2(value) {
  return Math.round(value * 100) / 100
}

// Extra charged per cookie of `product` for this customer; 0 when the product isn't selected.
export function commissionPerCookie(customer, product) {
  if (!customer?.referredBy || customer.referredBy === customer.id || !product) return 0
  if (!(customer.commissionProducts || []).includes(product.id)) return 0
  const value = Number(customer.commissionValue) || 0
  return customer.commissionType === 'percent' ? round2(product.sellPrice * value / 100) : round2(value)
}

// The price this customer pays for one cookie: your price plus any referral extra.
export function priceFor(customer, product) {
  return round2(product.sellPrice + commissionPerCookie(customer, product))
}

export function commissionLabel(customer, products = []) {
  if (!customer?.referredBy) return ''
  const amount = customer.commissionType === 'percent' ? `${customer.commissionValue}%` : `Rs ${customer.commissionValue}`
  const names = products.filter((product) => (customer.commissionProducts || []).includes(product.id)).map((product) => product.name)
  return `+${amount} per cookie on ${names.length ? names.join(', ') : 'no cookies yet'}`
}

// Record-level totals for a sale/settlement whose items carry a per-cookie `commission`.
export function commissionTotal(customer, items, quantityKey) {
  const commission = round2(items.reduce((sum, item) => sum + (item.commission || 0) * item[quantityKey], 0))
  return commission > 0 ? { referrerId: customer.referredBy, commission } : {}
}

export function commissionSummary(snapshot, referrerId) {
  const byCustomer = new Map()
  let earned = 0
  for (const record of [...snapshot.settlements, ...snapshot.sales]) {
    if (record.referrerId !== referrerId || !(record.commission > 0)) continue
    earned += record.commission
    byCustomer.set(record.customerId, (byCustomer.get(record.customerId) || 0) + record.commission)
  }
  const payouts = (snapshot.commissionPayouts || []).filter((payout) => payout.referrerId === referrerId)
  const paid = payouts.reduce((sum, payout) => sum + payout.amount, 0)
  const referred = snapshot.customers.filter((customer) => customer.referredBy === referrerId)
  return {
    earned: round2(earned),
    paid: round2(paid),
    owed: round2(earned - paid),
    payouts,
    referred: referred.map((customer) => ({ customer, earned: round2(byCustomer.get(customer.id) || 0) })),
    active: referred.length > 0 || payouts.length > 0 || earned > 0,
  }
}

// ---- Direct customer tab -----------------------------------------------------
// A direct sale has a total and the amount paid at the time (amountReceived). Anything left is
// owed until the customer pays later (customerPayments). Later payments clear the oldest sales first.

export function saleTotal(sale) {
  return sale.total ?? sale.amountReceived
}

export function directAccount(snapshot, customer) {
  const sales = snapshot.sales
    .filter((sale) => sale.customerId === customer.id)
    .slice()
    .sort((a, b) => a.soldAt - b.soldAt)
  const payments = (snapshot.customerPayments || []).filter((payment) => payment.customerId === customer.id)
  let pool = payments.reduce((sum, payment) => sum + payment.amount, 0)
  const unpaid = {}
  let owed = 0
  for (const sale of sales) {
    const due = Math.max(0, saleTotal(sale) - sale.amountReceived)
    const applied = Math.min(due, pool)
    pool -= applied
    unpaid[sale.id] = round2(due - applied)
    owed += due - applied
  }
  return {
    owed: round2(owed - pool), // negative = they paid ahead (credit)
    unpaid,
    payments,
  }
}
