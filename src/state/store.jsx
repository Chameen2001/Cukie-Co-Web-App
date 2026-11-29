import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import * as cloud from '../lib/cloud.js'
import { seedSnapshot } from '../lib/logic.js'
import {
  activeProducts,
  allStock,
  batchNumber,
  commissionLabel,
  commissionPerCookie,
  commissionSummary,
  commissionTotal,
  directAccount,
  itemsSummary,
  newPortalToken,
  portalSnapshot,
  priceFor,
  revive,
  statsFor,
  stockFor,
  stockQty,
} from '../lib/logic.js'
import { newId } from '../lib/format.js'

const StoreContext = createContext(null)
const SESSION_KEY = 'cukie.session'

function readSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeSession(session) {
  if (!session) localStorage.removeItem(SESSION_KEY)
  else localStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

function cacheKey(uid) {
  return `cukie.ledger.${uid}`
}

function readCache(uid) {
  try {
    const raw = localStorage.getItem(cacheKey(uid))
    return raw ? revive(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

function writeCache(uid, snapshot) {
  localStorage.setItem(cacheKey(uid), JSON.stringify(snapshot))
}

function publishedKey(uid) {
  return `cukie.portals.${uid}`
}

function readPublished(uid) {
  try {
    return JSON.parse(localStorage.getItem(publishedKey(uid)) || '{}') || {}
  } catch {
    return {}
  }
}

function portalUrl(token) {
  return `${window.location.origin}${window.location.pathname}#/shop/${token}`
}

const emptyLedger = {
  products: [],
  customers: [],
  deliveries: [],
  settlements: [],
  expenses: [],
  marketItems: [],
  sales: [],
  wastages: [],
  requests: [],
  portalLinks: [],
  commissionPayouts: [],
  customerPayments: [],
}

export function StoreProvider({ children }) {
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState(null)
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [ledger, setLedger] = useState(emptyLedger)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const sessionRef = useRef(null)
  sessionRef.current = session
  // token -> JSON last written to portals/{token}, so unchanged shops are not rewritten.
  const publishedRef = useRef({ uid: null, map: {} })

  function published() {
    const uid = sessionRef.current?.uid
    if (publishedRef.current.uid !== uid) publishedRef.current = { uid, map: uid ? readPublished(uid) : {} }
    return publishedRef.current.map
  }

  function remember(token, data) {
    const map = published()
    if (data == null) delete map[token]
    else map[token] = data
    if (publishedRef.current.uid) localStorage.setItem(publishedKey(publishedRef.current.uid), JSON.stringify(map))
  }

  async function putPortal(token, customer, snapshot) {
    const data = JSON.stringify(portalSnapshot(snapshot, customer))
    const authToken = await validToken()
    await cloud.putPortal(authToken, token, { ownerUid: sessionRef.current.uid, customerId: customer.id, data })
    remember(token, data)
  }

  async function dropPortal(token) {
    const authToken = await validToken()
    try {
      await cloud.deletePortal(authToken, token)
    } catch (err) {
      if (err.status !== 404) throw err
    }
    remember(token, null)
  }

  // Refresh every shop page whose shop-safe copy changed since it was last written.
  async function publish(snapshot) {
    const map = published()
    for (const link of snapshot.portalLinks || []) {
      const customer = snapshot.customers.find((entry) => entry.id === link.customerId)
      if (!customer || customer.kind !== 'consignment') continue
      const data = JSON.stringify(portalSnapshot(snapshot, customer))
      if (map[link.token] === data) continue
      try {
        await putPortal(link.token, customer, snapshot)
      } catch (err) {
        setNotice(`${customer.name}'s shop page did not update. ${err.message}`)
      }
    }
  }

  function adopt(next) {
    sessionRef.current = next
    setSession(next)
    writeSession(next)
  }

  async function validToken() {
    const current = sessionRef.current
    if (!current) throw new Error('Sign in to save the ledger.')
    if (current.expiresAt > Date.now() + 120000) return current.idToken
    const refreshed = await cloud.refresh(current)
    adopt(refreshed)
    return refreshed.idToken
  }

  async function pull(prepare) {
    const current = sessionRef.current
    if (!current) return
    const showSpinner = ledger.products.length === 0
    if (showSpinner) setLoading(true)
    setError('')
    try {
      const token = await validToken()
      if (prepare) {
        const existing = await cloud.fetchLedger(current.uid, token)
        if (existing.products.length === 0) {
          const seeded = seedSnapshot()
          const writes = [
            ...seeded.products.map((product) => ({ collection: 'products', id: product.id, fields: cloud.productFields(product) })),
            ...seeded.customers.map((customer) => ({ collection: 'customers', id: customer.id, fields: cloud.customerFields(customer) })),
            ...seeded.marketItems.map((item) => ({ collection: 'market_items', id: item.id, fields: cloud.marketFields(item) })),
          ]
          await cloud.commitWrites(current.uid, token, writes)
        } else {
          setLedger(existing)
          writeCache(current.uid, existing)
          setLoading(false)
          await publish(existing)
          return
        }
      }
      const next = await cloud.fetchLedger(current.uid, token)
      setLedger(next)
      writeCache(current.uid, next)
      await publish(next)
    } catch (err) {
      const cached = readCache(current.uid)
      if (cached && ledger.products.length === 0 && cached.products?.length) {
        setLedger(cached)
        setNotice(`Showing the copy saved in this browser. ${err.message}`)
      } else if (ledger.products.length === 0) {
        setError(err.message)
      } else {
        setNotice(err.message)
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancel = false
    async function boot() {
      const saved = readSession()
      if (saved) {
        try {
          const next = saved.expiresAt > Date.now() + 120000 ? saved : await cloud.refresh(saved)
          if (!cancel) adopt(next)
        } catch {
          if (!cancel) adopt(null)
        }
      }
      if (!cancel) setReady(true)
    }
    boot()
    return () => { cancel = true }
  }, [])

  useEffect(() => {
    if (!session?.uid) {
      setLedger(emptyLedger)
      return
    }
    pull(true).catch(() => {})
    // pull uses the latest session ref; uid is the only trigger we want
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.uid])

  async function runAuth(action) {
    setAuthBusy(true)
    setAuthError('')
    try {
      adopt(await action())
    } catch (err) {
      setAuthError(err.message)
    } finally {
      setAuthBusy(false)
    }
  }

  async function mutate(work) {
    try {
      await work()
      await pull(false)
      return true
    } catch (err) {
      setNotice(err.message)
      return false
    }
  }

  async function write(collection, id, fields) {
    const token = await validToken()
    await cloud.setDoc(sessionRef.current.uid, token, collection, id, fields)
  }

  async function remove(collection, id) {
    const token = await validToken()
    await cloud.deleteDoc(sessionRef.current.uid, token, collection, id)
  }

  const api = useMemo(() => {
    const snapshot = ledger
    const shops = snapshot.customers.filter((customer) => customer.kind === 'consignment')
    const directs = snapshot.customers.filter((customer) => customer.kind === 'direct')
    const linkFor = (customerId) => snapshot.portalLinks.find((link) => link.customerId === customerId) || null
    const requests = snapshot.requests.filter((request) => snapshot.customers.some((customer) => customer.id === request.customerId))

    async function createPortal(customer) {
      const token = newPortalToken()
      await putPortal(token, customer, snapshot)
      await write('portal_links', customer.id, cloud.portalLinkFields({ customerId: customer.id, token, createdAt: new Date() }))
      return token
    }

    return {
      ready,
      session,
      authBusy,
      authError,
      loading,
      error,
      notice,
      clearNotice: () => setNotice(''),
      clearAuthError: () => setAuthError(''),
      signIn: (email, password) => runAuth(() => cloud.signIn(email, password)),
      register: (email, password) => runAuth(() => cloud.register(email, password)),
      signOut: () => {
        adopt(null)
        setLedger(emptyLedger)
        setNotice('')
        setError('')
      },
      reload: () => pull(false),
      ...snapshot,
      activeProducts: activeProducts(snapshot.products),
      shops,
      directs,
      stats: statsFor(snapshot),
      stockFor: (customer) => stockFor(snapshot, customer),
      allStock: allStock(snapshot),
      batchNumber: (delivery) => batchNumber(snapshot.deliveries, delivery),
      itemsSummary: (pairs) => itemsSummary(snapshot.products, pairs),
      saveProduct: (product) => mutate(() => write('products', product.id, cloud.productFields(product))),
      saveCustomer: (customer) => mutate(async () => {
        if (customer.referredBy === customer.id) throw new Error('A customer cannot refer themselves.')
        await write('customers', customer.id, cloud.customerFields(customer))
        const link = linkFor(customer.id)
        if (link && customer.kind !== 'consignment') {
          await dropPortal(link.token)
          await remove('portal_links', customer.id)
        }
      }),
      requests,
      pendingRequests: requests.filter((request) => request.status === 'pending'),
      linkFor,
      portalUrl,
      commissionSummary: (referrerId) => commissionSummary(snapshot, referrerId),
      commissionLabel: (customer) => commissionLabel(customer, snapshot.products),
      priceFor,
      referrers: snapshot.customers.filter((customer) => commissionSummary(snapshot, customer.id).active),
      addPayout: (payout) => mutate(() => write('commission_payouts', payout.id, cloud.payoutFields(payout))),
      deletePayout: (id) => mutate(() => remove('commission_payouts', id)),
      accountFor: (customer) => directAccount(snapshot, customer),
      addCustomerPayment: (payment) => mutate(() => write('customer_payments', payment.id, cloud.customerPaymentFields({ ...payment, createdAt: new Date() }))),
      deleteCustomerPayment: (id) => mutate(() => remove('customer_payments', id)),
      createLink: (customer) => mutate(() => createPortal(customer)),
      resetLink: (customer) => mutate(async () => {
        const old = linkFor(customer.id)
        await createPortal(customer)
        if (old) await dropPortal(old.token)
      }),
      disableLink: (customer) => mutate(async () => {
        const link = linkFor(customer.id)
        if (!link) return
        await dropPortal(link.token)
        await remove('portal_links', customer.id)
      }),
      declineRequest: (request, reply) => mutate(() => write('requests', request.id, cloud.requestFields({
        ...request,
        status: 'declined',
        reply,
        handledAt: new Date(),
      }))),
      saveMarketItem: (item) => mutate(() => write('market_items', item.id, cloud.marketFields(item))),
      deleteMarketItem: (id) => mutate(() => remove('market_items', id)),
      deleteExpense: (id) => mutate(() => remove('expenses', id)),
      deleteSettlement: (id) => mutate(() => remove('settlements', id)),
      deleteWaste: (id) => mutate(() => remove('wastages', id)),
      deleteSale: (id) => mutate(() => remove('sales', id)),
      deleteDelivery: (delivery) => mutate(async () => {
        for (const item of delivery.items) {
          if (stockQty(snapshot, delivery.customerId, item.productId) - item.quantity < 0) {
            throw new Error('Cannot delete this batch. Some of these cookies were already settled or written off as waste.')
          }
        }
        await remove('deliveries', delivery.id)
      }),
      addDelivery: ({ customerId, deliveredAt, quantities, notes, requestId }) => mutate(async () => {
        const id = newId()
        const customer = snapshot.customers.find((entry) => entry.id === customerId)
        const items = Object.entries(quantities).flatMap(([productId, quantity]) => {
          const product = snapshot.products.find((entry) => entry.id === productId)
          if (!product || quantity <= 0) return []
          return [{
            id: newId(),
            deliveryId: id,
            productId,
            quantity,
            costPrice: product.costPrice,
            sellPrice: priceFor(customer, product),
            commission: commissionPerCookie(customer, product),
          }]
        })
        if (!items.length) throw new Error('Add at least one cookie to the batch.')
        const delivery = cloud.deliveryFields({
          id,
          customerId,
          deliveredAt,
          notes,
          createdAt: new Date(),
          items,
        })
        const request = requestId ? snapshot.requests.find((entry) => entry.id === requestId) : null
        if (!request) {
          await write('deliveries', id, delivery)
          return
        }
        // Save the batch and close the request together, so neither can happen without the other.
        const token = await validToken()
        await cloud.commitWrites(sessionRef.current.uid, token, [
          { collection: 'deliveries', id, fields: delivery },
          { collection: 'requests', id: request.id, fields: cloud.requestFields({ ...request, status: 'done', deliveryId: id, handledAt: new Date() }) },
        ])
      }),
      addSettlement: ({ customerId, settledAt, sold, notes }) => mutate(async () => {
        const id = newId()
        const customer = snapshot.customers.find((entry) => entry.id === customerId)
        const items = []
        for (const [productId, quantity] of Object.entries(sold)) {
          if (quantity <= 0) continue
          const available = stockQty(snapshot, customerId, productId)
          const product = snapshot.products.find((entry) => entry.id === productId)
          if (quantity > available) {
            throw new Error(`Sold ${quantity} ${product?.name || 'cookies'} but only ${available} are with this customer.`)
          }
          if (!product) continue
          items.push({
            id: newId(),
            settlementId: id,
            productId,
            quantitySold: quantity,
            costPrice: product.costPrice,
            sellPrice: priceFor(customer, product),
            commission: commissionPerCookie(customer, product),
          })
        }
        if (!items.length) throw new Error('Enter how many cookies they sold.')
        const amountReceived = items.reduce((sum, item) => sum + item.quantitySold * item.sellPrice, 0)
        await write('settlements', id, cloud.settlementFields({
          id,
          customerId,
          settledAt,
          amountReceived,
          notes,
          createdAt: new Date(),
          items,
          ...commissionTotal(customer, items, 'quantitySold'),
        }))
      }),
      addWaste: ({ customerId, wastedAt, wasted, notes }) => mutate(async () => {
        const id = newId()
        const items = []
        for (const [productId, quantity] of Object.entries(wasted)) {
          if (quantity <= 0) continue
          const available = stockQty(snapshot, customerId, productId)
          const product = snapshot.products.find((entry) => entry.id === productId)
          if (quantity > available) {
            throw new Error(`Wrote off ${quantity} ${product?.name || 'cookies'} but only ${available} are with this customer.`)
          }
          if (!product) continue
          items.push({
            id: newId(),
            wasteId: id,
            productId,
            quantity,
            costPrice: product.costPrice,
          })
        }
        if (!items.length) throw new Error('Enter how many cookies went to waste.')
        await write('wastages', id, cloud.wasteFields({
          id,
          customerId,
          wastedAt,
          notes,
          createdAt: new Date(),
          items,
        }))
      }),
      addSale: ({ customerId, soldAt, quantities, notes, paidNow }) => mutate(async () => {
        const id = newId()
        const customer = snapshot.customers.find((entry) => entry.id === customerId)
        const items = Object.entries(quantities).flatMap(([productId, quantity]) => {
          const product = snapshot.products.find((entry) => entry.id === productId)
          if (!product || quantity <= 0) return []
          return [{
            id: newId(),
            saleId: id,
            productId,
            quantity,
            costPrice: product.costPrice,
            sellPrice: priceFor(customer, product),
            commission: commissionPerCookie(customer, product),
          }]
        })
        if (!items.length) throw new Error('Add at least one cookie to the sale.')
        const total = items.reduce((sum, item) => sum + item.quantity * item.sellPrice, 0)
        const amountReceived = paidNow == null ? total : Math.max(0, Math.min(total, paidNow))
        await write('sales', id, cloud.saleFields({
          id,
          customerId,
          soldAt,
          total,
          amountReceived,
          notes,
          createdAt: new Date(),
          items,
          ...commissionTotal(customer, items, 'quantity'),
        }))
      }),
      addExpense: (expense) => mutate(() => write('expenses', expense.id, cloud.expenseFields(expense))),
      addMarketExpense: ({ item, amount, spentAt, notes }) => mutate(async () => {
        const expense = {
          id: newId(),
          spentAt,
          amount,
          title: item.name,
          notes,
          createdAt: new Date(),
          marketItemId: item.id,
        }
        const updated = { ...item, usualPrice: amount, lastBoughtAt: spentAt }
        const token = await validToken()
        await cloud.commitWrites(sessionRef.current.uid, token, [
          { collection: 'expenses', id: expense.id, fields: cloud.expenseFields(expense) },
          { collection: 'market_items', id: item.id, fields: cloud.marketFields(updated) },
        ])
      }),
    }
  }, [authBusy, authError, error, ledger, loading, notice, ready, session])

  return <StoreContext.Provider value={api}>{children}</StoreContext.Provider>
}

export function useStore() {
  const value = useContext(StoreContext)
  if (!value) throw new Error('Store missing')
  return value
}
