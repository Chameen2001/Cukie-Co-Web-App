const PROJECT = 'track-my-sales-63b5e'
const KEY_STORE = 'cukie.apiKey'

function configuredKeys() {
  return String(import.meta.env.VITE_FIREBASE_API_KEY || '')
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean)
}

function rememberedKey() {
  const keys = configuredKeys()
  const saved = localStorage.getItem(KEY_STORE)
  if (saved && keys.includes(saved)) return [saved, ...keys.filter((key) => key !== saved)]
  return keys
}

function rememberKey(key) {
  localStorage.setItem(KEY_STORE, key)
}

function friendly(raw, status) {
  const code = String(raw || '').toUpperCase()
  if (code.includes('INVALID_LOGIN') || code.includes('INVALID_PASSWORD') || code.includes('EMAIL_NOT_FOUND') || code.includes('INVALID_CREDENTIAL')) {
    return 'Email or password is wrong.'
  }
  if (code.includes('EMAIL_EXISTS')) return 'That email already has an account. Log in.'
  if (code.includes('WEAK_PASSWORD')) return 'Use at least 6 characters for the password.'
  if (code.includes('INVALID_EMAIL')) return 'Enter a valid email address.'
  if (code.includes('TOO_MANY_ATTEMPTS')) return 'Too many attempts. Wait a moment and try again.'
  if (code.includes('API_KEY') || code.includes('REFERRER') || code.includes('BLOCKED')) {
    return 'Firebase blocked this browser. Allow this site on the Track My Sales API key, or add a web app in that Firebase project.'
  }
  if (code.includes('PERMISSION_DENIED')) return 'This account cannot read the ledger yet.'
  if (!raw) return 'Could not reach the cloud.'
  return String(raw).replaceAll('_', ' ')
}

function isKeyBlock(message) {
  const code = message.toUpperCase()
  return code.includes('API_KEY') || code.includes('REFERRER') || code.includes('BLOCKED') || code.includes('FIREBASE BLOCKED')
}

async function request(url, options) {
  let response
  try {
    response = await fetch(url, { cache: 'no-store', ...options })
  } catch {
    throw new Error('No internet. Check the connection and try again.')
  }
  const text = await response.text()
  let data = {}
  if (text) {
    try { data = JSON.parse(text) } catch { data = {} }
  }
  if (!response.ok) {
    const error = new Error(friendly(data?.error?.message || '', response.status))
    error.status = response.status
    throw error
  }
  return data
}

async function withKey(buildUrl, options) {
  const keys = rememberedKey()
  if (!keys.length) throw new Error('This build has no Firebase web API key.')
  let last = new Error('Could not reach the cloud.')
  for (const key of keys) {
    try {
      const data = await request(buildUrl(key), options)
      rememberKey(key)
      return data
    } catch (error) {
      last = error
      if (!isKeyBlock(error.message)) throw error
    }
  }
  throw last
}

function millis(date) {
  return date instanceof Date ? date.getTime() : new Date(date).getTime()
}

const str = (value) => ({ stringValue: value ?? '' })
const int = (value) => ({ integerValue: String(value ?? 0) })
const dbl = (value) => ({ doubleValue: Number(value) || 0 })
const arr = (values) => ({ arrayValue: { values } })
const map = (fields) => ({ mapValue: { fields } })

function readString(value) {
  return value?.stringValue ?? null
}

function readInt(value) {
  if (value?.integerValue != null && value.integerValue !== '') return Number(value.integerValue)
  if (value?.doubleValue != null) return Math.trunc(Number(value.doubleValue))
  return null
}

function readDouble(value) {
  if (value?.doubleValue != null) return Number(value.doubleValue)
  if (value?.integerValue != null && value.integerValue !== '') return Number(value.integerValue)
  return 0
}

function readDate(value) {
  const n = readInt(value)
  return n == null ? new Date() : new Date(n)
}

function readBoolInt(value) {
  if (readInt(value) === 1) return true
  if (value?.booleanValue === true) return true
  return false
}

function mapsOf(value) {
  return (value?.arrayValue?.values || []).map((entry) => entry.mapValue?.fields || {})
}

function docId(name) {
  return String(name || '').split('/').pop() || ''
}

export function productFields(product) {
  return {
    id: str(product.id),
    name: str(product.name),
    cost_price: dbl(product.costPrice),
    sell_price: dbl(product.sellPrice),
    color: int(product.color),
    created_at: int(millis(product.createdAt)),
    archived: int(product.archived ? 1 : 0),
  }
}

export function customerFields(customer) {
  const fields = {
    id: str(customer.id),
    name: str(customer.name),
    notes: str(customer.notes || ''),
    created_at: int(millis(customer.createdAt)),
    kind: str(customer.kind === 'direct' ? 'direct' : 'consignment'),
  }
  if (customer.referredBy) {
    fields.referred_by = str(customer.referredBy)
    fields.commission_type = str(customer.commissionType === 'percent' ? 'percent' : 'fixed')
    fields.commission_value = dbl(customer.commissionValue)
    fields.referred_since = int(millis(customer.referredSince || customer.createdAt))
    fields.commission_products = arr((customer.commissionProducts || []).map((id) => str(id)))
  }
  return fields
}

function withCommission(fields, record) {
  if (record.referrerId && record.commission > 0) {
    fields.referrer_id = str(record.referrerId)
    fields.commission = dbl(record.commission)
  }
  return fields
}

export function customerPaymentFields(payment) {
  return {
    id: str(payment.id),
    customer_id: str(payment.customerId),
    paid_at: int(millis(payment.paidAt)),
    amount: dbl(payment.amount),
    notes: str(payment.notes || ''),
    created_at: int(millis(payment.createdAt)),
  }
}

function decodeCustomerPayment(doc) {
  const fields = doc.fields
  if (!fields?.customer_id) return null
  return {
    id: docId(doc.name),
    customerId: readString(fields.customer_id),
    paidAt: readDate(fields.paid_at),
    amount: readDouble(fields.amount),
    notes: readString(fields.notes) || '',
    createdAt: readDate(fields.created_at),
  }
}

export function payoutFields(payout) {
  return {
    id: str(payout.id),
    referrer_id: str(payout.referrerId),
    paid_at: int(millis(payout.paidAt)),
    amount: dbl(payout.amount),
    notes: str(payout.notes || ''),
    created_at: int(millis(payout.createdAt)),
  }
}

function decodePayout(doc) {
  const fields = doc.fields
  if (!fields?.referrer_id) return null
  return {
    id: docId(doc.name),
    referrerId: readString(fields.referrer_id),
    paidAt: readDate(fields.paid_at),
    amount: readDouble(fields.amount),
    notes: readString(fields.notes) || '',
    createdAt: readDate(fields.created_at),
  }
}

function readCommission(fields) {
  return {
    referrerId: readString(fields.referrer_id),
    commission: fields.commission ? readDouble(fields.commission) : 0,
  }
}

export function marketFields(item) {
  const fields = {
    id: str(item.id),
    name: str(item.name),
    usual_price: dbl(item.usualPrice),
    unit: str(item.unit || ''),
    created_at: int(millis(item.createdAt)),
  }
  if (item.lastBoughtAt) fields.last_bought_at = int(millis(item.lastBoughtAt))
  return fields
}

export function expenseFields(expense) {
  const fields = {
    id: str(expense.id),
    spent_at: int(millis(expense.spentAt)),
    amount: dbl(expense.amount),
    title: str(expense.title),
    notes: str(expense.notes || ''),
    created_at: int(millis(expense.createdAt)),
  }
  if (expense.marketItemId) fields.market_item_id = str(expense.marketItemId)
  return fields
}

export function deliveryFields(delivery) {
  return {
    id: str(delivery.id),
    customer_id: str(delivery.customerId),
    delivered_at: int(millis(delivery.deliveredAt)),
    notes: str(delivery.notes || ''),
    created_at: int(millis(delivery.createdAt)),
    items: arr(delivery.items.map((item) => map({
      id: str(item.id),
      delivery_id: str(item.deliveryId),
      product_id: str(item.productId),
      quantity: int(item.quantity),
      cost_price: dbl(item.costPrice),
      sell_price: dbl(item.sellPrice),
      commission: dbl(item.commission || 0),
    }))),
  }
}

export function settlementFields(settlement) {
  return withCommission({
    id: str(settlement.id),
    customer_id: str(settlement.customerId),
    settled_at: int(millis(settlement.settledAt)),
    amount_received: dbl(settlement.amountReceived),
    notes: str(settlement.notes || ''),
    created_at: int(millis(settlement.createdAt)),
    items: arr(settlement.items.map((item) => map({
      id: str(item.id),
      settlement_id: str(item.settlementId),
      product_id: str(item.productId),
      quantity_sold: int(item.quantitySold),
      cost_price: dbl(item.costPrice),
      sell_price: dbl(item.sellPrice),
      commission: dbl(item.commission || 0),
    }))),
  }, settlement)
}

export function wasteFields(waste) {
  return {
    id: str(waste.id),
    customer_id: str(waste.customerId),
    wasted_at: int(millis(waste.wastedAt)),
    notes: str(waste.notes || ''),
    created_at: int(millis(waste.createdAt)),
    items: arr(waste.items.map((item) => map({
      id: str(item.id),
      waste_id: str(item.wasteId),
      product_id: str(item.productId),
      quantity: int(item.quantity),
      cost_price: dbl(item.costPrice),
    }))),
  }
}

export function saleFields(sale) {
  return withCommission({
    total: dbl(sale.total ?? sale.amountReceived),
    id: str(sale.id),
    customer_id: str(sale.customerId),
    sold_at: int(millis(sale.soldAt)),
    amount_received: dbl(sale.amountReceived),
    notes: str(sale.notes || ''),
    created_at: int(millis(sale.createdAt)),
    items: arr(sale.items.map((item) => map({
      id: str(item.id),
      sale_id: str(item.saleId),
      product_id: str(item.productId),
      quantity: int(item.quantity),
      cost_price: dbl(item.costPrice),
      sell_price: dbl(item.sellPrice),
      commission: dbl(item.commission || 0),
    }))),
  }, sale)
}

export function requestFields(request) {
  const fields = {
    id: str(request.id),
    token: str(request.token),
    customer_id: str(request.customerId),
    created_at: int(millis(request.createdAt)),
    note: str(request.note || ''),
    items: arr(request.items.map((item) => map({
      product_id: str(item.productId),
      quantity: int(item.quantity),
    }))),
    status: str(request.status),
  }
  if (request.wantedBy) fields.wanted_by = int(millis(request.wantedBy))
  if (request.reply) fields.reply = str(request.reply)
  if (request.deliveryId) fields.delivery_id = str(request.deliveryId)
  if (request.handledAt) fields.handled_at = int(millis(request.handledAt))
  return fields
}

export function portalLinkFields(link) {
  return {
    customer_id: str(link.customerId),
    token: str(link.token),
    created_at: int(millis(link.createdAt)),
  }
}

const REQUEST_STATUSES = new Set(['pending', 'done', 'declined'])

function decodeRequest(doc) {
  const fields = doc.fields
  if (!fields?.customer_id) return null
  const status = readString(fields.status)
  return {
    id: docId(doc.name),
    token: readString(fields.token) || '',
    customerId: readString(fields.customer_id),
    createdAt: readDate(fields.created_at),
    wantedBy: fields.wanted_by ? readDate(fields.wanted_by) : null,
    note: String(readString(fields.note) || '').slice(0, 500),
    // Shops write these, so clamp anything odd instead of trusting it.
    items: mapsOf(fields.items).slice(0, 20).map((item) => ({
      productId: readString(item.product_id) || '',
      quantity: Math.max(0, Math.min(999, readInt(item.quantity) || 0)),
    })).filter((item) => item.productId && item.quantity > 0),
    status: REQUEST_STATUSES.has(status) ? status : 'pending',
    reply: readString(fields.reply) || '',
    deliveryId: readString(fields.delivery_id),
    handledAt: fields.handled_at ? readDate(fields.handled_at) : null,
  }
}

function decodePortalLink(doc) {
  const fields = doc.fields
  if (!fields?.token) return null
  return {
    customerId: readString(fields.customer_id) || docId(doc.name),
    token: readString(fields.token),
    createdAt: readDate(fields.created_at),
  }
}

function decodeProduct(doc) {
  const fields = doc.fields
  if (!fields?.name) return null
  return {
    id: docId(doc.name),
    name: readString(fields.name),
    costPrice: readDouble(fields.cost_price),
    sellPrice: readDouble(fields.sell_price),
    color: readInt(fields.color) ?? 0xffc4783a,
    createdAt: readDate(fields.created_at),
    archived: readBoolInt(fields.archived),
  }
}

function decodeCustomer(doc) {
  const fields = doc.fields
  if (!fields?.name) return null
  return {
    id: docId(doc.name),
    name: readString(fields.name),
    notes: readString(fields.notes) || '',
    createdAt: readDate(fields.created_at),
    kind: readString(fields.kind) === 'direct' ? 'direct' : 'consignment',
    referredBy: readString(fields.referred_by),
    commissionType: readString(fields.commission_type) === 'percent' ? 'percent' : 'fixed',
    commissionValue: readDouble(fields.commission_value),
    referredSince: fields.referred_since ? readDate(fields.referred_since) : null,
    commissionProducts: (fields.commission_products?.arrayValue?.values || []).map((value) => value.stringValue).filter(Boolean),
  }
}

function decodeMarket(doc) {
  const fields = doc.fields
  if (!fields?.name) return null
  return {
    id: docId(doc.name),
    name: readString(fields.name),
    usualPrice: readDouble(fields.usual_price),
    unit: readString(fields.unit) || '',
    createdAt: readDate(fields.created_at),
    lastBoughtAt: fields.last_bought_at ? readDate(fields.last_bought_at) : null,
  }
}

function decodeExpense(doc) {
  const fields = doc.fields
  if (!fields?.title) return null
  return {
    id: docId(doc.name),
    spentAt: readDate(fields.spent_at),
    amount: readDouble(fields.amount),
    title: readString(fields.title),
    notes: readString(fields.notes) || '',
    createdAt: readDate(fields.created_at),
    marketItemId: readString(fields.market_item_id),
  }
}

function decodeDelivery(doc) {
  const fields = doc.fields
  if (!fields) return null
  const id = docId(doc.name)
  return {
    id,
    customerId: readString(fields.customer_id) || '',
    deliveredAt: readDate(fields.delivered_at),
    notes: readString(fields.notes) || '',
    createdAt: readDate(fields.created_at),
    items: mapsOf(fields.items).filter((item) => item.product_id).map((item) => ({
      id: readString(item.id) || crypto.randomUUID(),
      deliveryId: readString(item.delivery_id) || id,
      productId: readString(item.product_id),
      quantity: readInt(item.quantity) || 0,
      costPrice: readDouble(item.cost_price),
      sellPrice: readDouble(item.sell_price),
      commission: readDouble(item.commission),
    })),
  }
}

function decodeSettlement(doc) {
  const fields = doc.fields
  if (!fields) return null
  const id = docId(doc.name)
  return {
    id,
    customerId: readString(fields.customer_id) || '',
    settledAt: readDate(fields.settled_at),
    amountReceived: readDouble(fields.amount_received),
    notes: readString(fields.notes) || '',
    createdAt: readDate(fields.created_at),
    ...readCommission(fields),
    items: mapsOf(fields.items).filter((item) => item.product_id).map((item) => ({
      id: readString(item.id) || crypto.randomUUID(),
      settlementId: readString(item.settlement_id) || id,
      productId: readString(item.product_id),
      quantitySold: readInt(item.quantity_sold) || 0,
      costPrice: readDouble(item.cost_price),
      sellPrice: readDouble(item.sell_price),
      commission: readDouble(item.commission),
    })),
  }
}

function decodeWaste(doc) {
  const fields = doc.fields
  if (!fields) return null
  const id = docId(doc.name)
  return {
    id,
    customerId: readString(fields.customer_id) || '',
    wastedAt: readDate(fields.wasted_at),
    notes: readString(fields.notes) || '',
    createdAt: readDate(fields.created_at),
    items: mapsOf(fields.items).filter((item) => item.product_id).map((item) => ({
      id: readString(item.id) || crypto.randomUUID(),
      wasteId: readString(item.waste_id) || id,
      productId: readString(item.product_id),
      quantity: readInt(item.quantity) || 0,
      costPrice: readDouble(item.cost_price),
    })),
  }
}

function decodeSale(doc) {
  const fields = doc.fields
  if (!fields) return null
  const id = docId(doc.name)
  const items = mapsOf(fields.items).filter((item) => item.product_id).map((item) => ({
    id: readString(item.id) || crypto.randomUUID(),
    saleId: readString(item.sale_id) || id,
    productId: readString(item.product_id),
    quantity: readInt(item.quantity) || 0,
    costPrice: readDouble(item.cost_price),
    sellPrice: readDouble(item.sell_price),
    commission: readDouble(item.commission),
  }))
  return {
    id,
    customerId: readString(fields.customer_id) || '',
    soldAt: readDate(fields.sold_at),
    amountReceived: readDouble(fields.amount_received),
    total: fields.total ? readDouble(fields.total) : readDouble(fields.amount_received),
    notes: readString(fields.notes) || '',
    createdAt: readDate(fields.created_at),
    ...readCommission(fields),
    items,
    totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
  }
}

function base(uid, collection) {
  return `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/users/${uid}/${collection}`
}

function resource(uid, collection, id) {
  return `projects/${PROJECT}/databases/(default)/documents/users/${uid}/${collection}/${id}`
}

async function listCollection(uid, token, collection) {
  const documents = []
  let page = ''
  do {
    const url = new URL(base(uid, collection))
    url.searchParams.set('pageSize', '300')
    if (page) url.searchParams.set('pageToken', page)
    const data = await request(url, { headers: { Authorization: `Bearer ${token}` } })
    documents.push(...(data.documents || []))
    page = data.nextPageToken || ''
  } while (page)
  return documents
}

export async function signIn(email, password) {
  return authenticate('accounts:signInWithPassword', email, password)
}

export async function register(email, password) {
  return authenticate('accounts:signUp', email, password)
}

async function authenticate(endpoint, email, password) {
  const data = await withKey(
    (key) => `https://identitytoolkit.googleapis.com/v1/${endpoint}?key=${key}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  )
  return {
    idToken: data.idToken,
    refreshToken: data.refreshToken,
    uid: data.localId,
    email: data.email || email,
    expiresAt: Date.now() + Number(data.expiresIn || 3600) * 1000,
  }
}

export async function refresh(session) {
  const data = await withKey(
    (key) => `https://securetoken.googleapis.com/v1/token?key=${key}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken,
      }),
    },
  )
  return {
    idToken: data.id_token,
    refreshToken: data.refresh_token,
    uid: data.user_id,
    email: session.email,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  }
}

export async function fetchLedger(uid, token) {
  const [products, customers, deliveries, settlements, expenses, marketItems, sales, wastages, requests, portalLinks, payouts, customerPayments] = await Promise.all([
    listCollection(uid, token, 'products'),
    listCollection(uid, token, 'customers'),
    listCollection(uid, token, 'deliveries'),
    listCollection(uid, token, 'settlements'),
    listCollection(uid, token, 'expenses'),
    listCollection(uid, token, 'market_items'),
    listCollection(uid, token, 'sales'),
    listCollection(uid, token, 'wastages'),
    listCollection(uid, token, 'requests'),
    listCollection(uid, token, 'portal_links'),
    listCollection(uid, token, 'commission_payouts'),
    listCollection(uid, token, 'customer_payments'),
  ])
  return {
    products: products.map(decodeProduct).filter(Boolean).sort((a, b) => a.createdAt - b.createdAt),
    customers: customers.map(decodeCustomer).filter(Boolean).sort((a, b) => a.createdAt - b.createdAt),
    deliveries: deliveries.map(decodeDelivery).filter(Boolean).sort((a, b) => b.deliveredAt - a.deliveredAt),
    settlements: settlements.map(decodeSettlement).filter(Boolean).sort((a, b) => b.settledAt - a.settledAt),
    expenses: expenses.map(decodeExpense).filter(Boolean).sort((a, b) => b.spentAt - a.spentAt),
    marketItems: marketItems.map(decodeMarket).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)),
    sales: sales.map(decodeSale).filter(Boolean).sort((a, b) => b.soldAt - a.soldAt),
    wastages: wastages.map(decodeWaste).filter(Boolean).sort((a, b) => b.wastedAt - a.wastedAt),
    requests: requests.map(decodeRequest).filter(Boolean).sort((a, b) => b.createdAt - a.createdAt),
    portalLinks: portalLinks.map(decodePortalLink).filter(Boolean),
    commissionPayouts: payouts.map(decodePayout).filter(Boolean).sort((a, b) => b.paidAt - a.paidAt),
    customerPayments: customerPayments.map(decodeCustomerPayment).filter(Boolean).sort((a, b) => b.paidAt - a.paidAt),
  }
}

export async function commitWrites(uid, token, writes) {
  await request(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: writes.map((write) => ({
        update: {
          name: resource(uid, write.collection, write.id),
          fields: write.fields,
        },
      })),
    }),
  })
}

export async function setDoc(uid, token, collection, id, fields) {
  await request(`https://firestore.googleapis.com/v1/${resource(uid, collection, id)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  })
}

export async function deleteDoc(uid, token, collection, id) {
  await request(`https://firestore.googleapis.com/v1/${resource(uid, collection, id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })
}

// ---- Shop portal -------------------------------------------------------------
// portals/{portalToken} holds a shop-safe JSON copy. Anyone with the exact token can
// read that one document; only the owner can write it (see firestore.rules).

function portalUrl(portalToken) {
  return `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/portals/${encodeURIComponent(portalToken)}`
}

export async function putPortal(token, portalToken, { ownerUid, customerId, data }) {
  await request(portalUrl(portalToken), {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        owner_uid: str(ownerUid),
        customer_id: str(customerId),
        updated_at: int(Date.now()),
        data: str(data),
      },
    }),
  })
}

export async function deletePortal(token, portalToken) {
  await request(portalUrl(portalToken), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  })
}

// Signed-out read used by the shop page. Returns null when the link is gone.
export async function readPortal(portalToken) {
  let doc
  try {
    doc = await request(portalUrl(portalToken), {})
  } catch (error) {
    if (error.status === 404 || error.status === 403) return null
    throw error
  }
  const fields = doc.fields || {}
  let data = null
  try { data = JSON.parse(readString(fields.data) || 'null') } catch { data = null }
  if (!data) return null
  return {
    ownerUid: readString(fields.owner_uid),
    customerId: readString(fields.customer_id),
    updatedAt: readDate(fields.updated_at),
    data,
  }
}

// Signed-out create used by the shop page. Rules only allow these exact fields.
export async function sendShopRequest(ownerUid, shopRequest) {
  const fields = {
    id: str(shopRequest.id),
    token: str(shopRequest.token),
    customer_id: str(shopRequest.customerId),
    created_at: int(millis(shopRequest.createdAt)),
    note: str(shopRequest.note || ''),
    items: arr(shopRequest.items.map((item) => map({
      product_id: str(item.productId),
      quantity: int(item.quantity),
    }))),
    status: str('pending'),
  }
  if (shopRequest.wantedBy) fields.wanted_by = int(millis(shopRequest.wantedBy))
  const url = new URL(base(ownerUid, 'requests'))
  url.searchParams.set('documentId', shopRequest.id)
  await request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  })
}
