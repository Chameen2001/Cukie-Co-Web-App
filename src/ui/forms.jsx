import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { useStore } from '../state/store.jsx'
import { fromInputDate, lkr, newId, parseAmount, plainAmount, prettyDate, toInputDate } from '../lib/format.js'
import { DateField, Field, Stepper } from './primitives.jsx'

const DrawerContext = createContext(null)

export function DrawerProvider({ children }) {
  const [drawer, setDrawer] = useState(null)
  const value = useMemo(() => ({
    drawer,
    open: setDrawer,
    close: () => setDrawer(null),
  }), [drawer])

  useEffect(() => {
    if (!drawer) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') setDrawer(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawer])

  return <DrawerContext.Provider value={value}>{children}</DrawerContext.Provider>
}

export function useDrawer() {
  const value = useContext(DrawerContext)
  if (!value) throw new Error('Drawer missing')
  return value
}

export function DrawerHost() {
  const { drawer, close } = useDrawer()
  if (!drawer) return null
  return (
    <div className="drawer-back" onMouseDown={close}>
      <div className="drawer" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
        {drawer.type === 'delivery' && <DeliveryForm />}
        {drawer.type === 'decline' && <DeclineForm />}
        {drawer.type === 'payout' && <PayoutForm />}
        {drawer.type === 'customerPayment' && <CustomerPaymentForm />}
        {drawer.type === 'sale' && <SaleForm />}
        {drawer.type === 'settle' && <SettleForm />}
        {drawer.type === 'waste' && <WasteForm />}
        {drawer.type === 'product' && <ProductForm />}
        {drawer.type === 'customer' && <CustomerForm />}
        {drawer.type === 'marketItem' && <MarketItemForm />}
        {drawer.type === 'purchase' && <PurchaseForm />}
        {drawer.type === 'other' && <OtherExpenseForm />}
      </div>
    </div>
  )
}

// "Rs 210 (Rs 200 + Rs 10 for Cafe 912)" when a referral extra applies, else "Rs 200".
function priceText(store, customer, product) {
  const price = store.priceFor(customer, product)
  const extra = price - product.sellPrice
  if (!customer || extra <= 0) return lkr(price)
  const referrer = store.customers.find((entry) => entry.id === customer.referredBy)?.name || 'referrer'
  return `${lkr(price)} (${lkr(product.sellPrice)} + ${lkr(extra)} for ${referrer})`
}

function Head({ title }) {
  const { close } = useDrawer()
  return (
    <div className="drawer-head">
      <h2>{title}</h2>
      <button type="button" className="text-btn" onClick={close}>Close</button>
    </div>
  )
}

function DeliveryForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const shops = store.shops
  const request = drawer.request || null
  const initial = shops.some((shop) => shop.id === drawer.customerId) ? drawer.customerId : (shops[0]?.id || '')
  const [customerId, setCustomerId] = useState(initial)
  const [date, setDate] = useState(toInputDate())
  const [notes, setNotes] = useState(() => (request ? `Requested ${prettyDate(request.createdAt)}${request.note ? ` — ${request.note}` : ''}` : ''))
  const [qty, setQty] = useState(() => Object.fromEntries((request?.items || [])
    .filter((item) => store.activeProducts.some((product) => product.id === item.productId))
    .map((item) => [item.productId, item.quantity])))
  const [saving, setSaving] = useState(false)
  const shop = shops.find((entry) => entry.id === customerId)
  const name = shop?.name

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    const ok = await store.addDelivery({
      customerId,
      deliveredAt: fromInputDate(date),
      quantities: qty,
      notes: notes.trim(),
      requestId: request && request.customerId === customerId ? request.id : undefined,
    })
    if (ok) close()
    else setSaving(false)
  }

  return (
    <form onSubmit={save}>
      <Head title="Send a batch" />
      <p className="lede">{request
        ? 'Filled in from the shop’s request. Change anything before saving. Saving marks the request delivered.'
        : 'Cookies left with a shop. They pay later, only for what sells.'}</p>
      {shops.length === 0 ? <p className="form-error">Add a shop in the kitchen first.</p> : (
        <Field label="Shop">
          <select value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
            {shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
          </select>
        </Field>
      )}
      <DateField label="Delivered on" value={date} onChange={setDate} />
      {store.activeProducts.map((product) => (
        <div className="qty-row" key={product.id}>
          <div>
            <strong>{product.name}</strong>
            <p className="sub">Sells at {priceText(store, shop, product)} · costs {lkr(product.costPrice)}</p>
          </div>
          <Stepper value={qty[product.id] || 0} onChange={(value) => setQty((current) => ({ ...current, [product.id]: value }))} />
        </div>
      ))}
      <Field label="Notes">
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Requested yesterday, restock…" />
      </Field>
      <button className="btn full" type="submit" disabled={saving || !customerId}>
        {saving ? 'Saving…' : (name ? `Give this batch to ${name}` : 'Save batch')}
      </button>
    </form>
  )
}

function DeclineForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const request = drawer.request
  const shop = store.customers.find((customer) => customer.id === request.customerId)
  const [reply, setReply] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    const ok = await store.declineRequest(request, reply.trim().slice(0, 300))
    if (ok) close()
    else setSaving(false)
  }

  return (
    <form onSubmit={save}>
      <Head title="Decline request" />
      <p className="lede">{shop?.name || 'The shop'} asked for {store.itemsSummary(request.items)}. They will see that it was declined.</p>
      <Field label="Reason for the shop (optional)">
        <textarea value={reply} maxLength={300} onChange={(event) => setReply(event.target.value)} placeholder="Out of butter this week, can send on Monday…" />
      </Field>
      <button className="btn full danger" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Decline request'}</button>
    </form>
  )
}

function CustomerPaymentForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const customer = store.customers.find((entry) => entry.id === drawer.customerId)
  const owed = customer ? store.accountFor(customer).owed : 0
  const [amount, setAmount] = useState(owed > 0 ? plainAmount(owed) : '')
  const [date, setDate] = useState(toInputDate())
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(event) {
    event.preventDefault()
    const value = parseAmount(amount)
    if (value == null || value <= 0) {
      setError('Enter the amount they paid.')
      return
    }
    if (value > owed + 0.001) {
      setError(`They only owe ${lkr(owed)}.`)
      return
    }
    setSaving(true)
    const ok = await store.addCustomerPayment({
      id: newId(),
      customerId: customer.id,
      paidAt: fromInputDate(date),
      amount: value,
      notes: notes.trim(),
    })
    if (ok) close()
    else setSaving(false)
  }

  if (!customer) return <p>Customer not found.</p>
  return (
    <form onSubmit={save}>
      <Head title={`Payment from ${customer.name}`} />
      <p className="lede">{customer.name} owes {lkr(owed)}. Payments clear their oldest unpaid sales first.</p>
      <Field label="Amount paid (Rs)">
        <input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required />
      </Field>
      <DateField label="Paid on" value={date} onChange={setDate} />
      <Field label="Notes">
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Cash, bank transfer…" />
      </Field>
      {error ? <p className="form-error">{error}</p> : null}
      <button className="btn full" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Record payment'}</button>
    </form>
  )
}

function PayoutForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const referrer = store.customers.find((customer) => customer.id === drawer.referrerId)
  const summary = store.commissionSummary(drawer.referrerId)
  const [amount, setAmount] = useState(summary.owed > 0 ? plainAmount(summary.owed) : '')
  const [date, setDate] = useState(toInputDate())
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(event) {
    event.preventDefault()
    const value = parseAmount(amount)
    if (value == null || value <= 0) {
      setError('Enter the amount you paid.')
      return
    }
    setSaving(true)
    const ok = await store.addPayout({
      id: newId(),
      referrerId: drawer.referrerId,
      paidAt: fromInputDate(date),
      amount: value,
      notes: notes.trim(),
      createdAt: new Date(),
    })
    if (ok) close()
    else setSaving(false)
  }

  return (
    <form onSubmit={save}>
      <Head title="Pay commission" />
      <p className="lede">{referrer?.name || 'They'} earned {lkr(summary.earned)} and you have paid {lkr(summary.paid)}. {lkr(Math.max(0, summary.owed))} is still owed.</p>
      <Field label="Amount paid (Rs)">
        <input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required />
      </Field>
      <DateField label="Paid on" value={date} onChange={setDate} />
      <Field label="Notes">
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Cash, bank transfer…" />
      </Field>
      {error ? <p className="form-error">{error}</p> : null}
      <button className="btn full" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Record payment'}</button>
    </form>
  )
}

function SaleForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const people = store.directs
  const initial = people.some((person) => person.id === drawer.customerId) ? drawer.customerId : (people[0]?.id || '')
  const [customerId, setCustomerId] = useState(initial)
  const [date, setDate] = useState(toInputDate())
  const [notes, setNotes] = useState('')
  const [qty, setQty] = useState({})
  const [saving, setSaving] = useState(false)
  const person = people.find((entry) => entry.id === customerId)
  const due = Object.entries(qty).reduce((sum, [id, quantity]) => {
    const product = store.products.find((entry) => entry.id === id)
    return product && quantity > 0 ? sum + quantity * store.priceFor(person, product) : sum
  }, 0)
  const name = person?.name
  const [paying, setPaying] = useState('full')
  const [partText, setPartText] = useState('')
  const [error, setError] = useState('')
  const paidNow = paying === 'full' ? due : paying === 'later' ? 0 : (parseAmount(partText) ?? 0)
  const left = Math.max(0, due - paidNow)

  async function save(event) {
    event.preventDefault()
    if (paying === 'part' && (paidNow <= 0 || paidNow >= due)) {
      setError(`Enter an amount between Rs 0 and ${lkr(due)}, or pick another option.`)
      return
    }
    setError('')
    setSaving(true)
    const ok = await store.addSale({
      customerId,
      soldAt: fromInputDate(date),
      quantities: qty,
      notes: notes.trim(),
      paidNow,
    })
    if (ok) close()
    else setSaving(false)
  }

  return (
    <form onSubmit={save}>
      <Head title="Record a sale" />
      <p className="lede">Neighbors and anyone who buys directly. They can pay now or later.</p>
      {people.length === 0 ? <p className="form-error">Add a direct customer in the kitchen first.</p> : (
        <Field label="Customer">
          <select value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
            {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        </Field>
      )}
      <DateField label="Sold on" value={date} onChange={setDate} />
      {store.activeProducts.map((product) => (
        <div className="qty-row" key={product.id}>
          <div>
            <strong>{product.name}</strong>
            <p className="sub">Sells at {priceText(store, person, product)} · costs {lkr(product.costPrice)}</p>
          </div>
          <Stepper value={qty[product.id] || 0} onChange={(value) => setQty((current) => ({ ...current, [product.id]: value }))} />
        </div>
      ))}
      <Field label="Notes">
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Paid cash, ordered yesterday…" />
      </Field>
      <div className="due">
        <span className="sub">Total</span>
        <b>{lkr(due)}</b>
      </div>
      <div className="filters pay-choice" role="radiogroup" aria-label="Payment">
        {[['full', 'Paid in full'], ['later', 'Pay later'], ['part', 'Part paid']].map(([id, label]) => (
          <button type="button" role="radio" aria-checked={paying === id} key={id} className={paying === id ? 'filter on' : 'filter'} onClick={() => setPaying(id)}>{label}</button>
        ))}
      </div>
      {paying === 'part' ? (
        <Field label="Paid now (Rs)">
          <input inputMode="decimal" value={partText} onChange={(event) => setPartText(event.target.value)} />
        </Field>
      ) : null}
      {paying !== 'full' && due > 0 ? <p className="sub">{name || 'They'} will owe {lkr(left)}{person && store.accountFor(person).owed > 0 ? `, plus ${lkr(store.accountFor(person).owed)} from before` : ''}.</p> : null}
      {error ? <p className="form-error">{error}</p> : null}
      <button className="btn full" type="submit" disabled={saving || !customerId || due <= 0}>
        {saving ? 'Saving…' : !name ? 'Save sale' : paying === 'full' ? `Record ${lkr(due)} from ${name}` : `Record sale · ${lkr(left)} owed`}
      </button>
    </form>
  )
}

function SettleForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const customer = store.customers.find((entry) => entry.id === drawer.customerId)
  const stock = customer ? store.stockFor(customer) : null
  const [date, setDate] = useState(toInputDate())
  const [notes, setNotes] = useState('')
  const [sold, setSold] = useState({})
  const [saving, setSaving] = useState(false)
  const due = stock ? stock.lines.reduce((sum, line) => sum + (sold[line.product.id] || 0) * store.priceFor(customer, line.product), 0) : 0

  if (!customer || !stock) return <p>Customer not found.</p>

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    const ok = await store.addSettlement({
      customerId: customer.id,
      settledAt: fromInputDate(date),
      sold,
      notes: notes.trim(),
    })
    if (ok) close()
    else setSaving(false)
  }

  return (
    <form onSubmit={save}>
      <Head title={`Settle ${customer.name}`} />
      <p className="lede">They pay only for cookies sold. Leftovers stay until the next restock.</p>
      <DateField label="Settlement date" value={date} onChange={setDate} />
      {stock.lines.filter((line) => line.remaining > 0).map((line) => {
        const quantity = sold[line.product.id] || 0
        return (
          <div className="sold-row" key={line.product.id}>
            <div>
              <strong>{line.product.name}</strong>
              <p className="sub">{line.remaining} with them · {priceText(store, customer, line.product)} each</p>
              <p className="sub">Sold {quantity} · leftover {line.remaining - quantity} · {lkr(quantity * store.priceFor(customer, line.product))}</p>
            </div>
            <Stepper
              value={quantity}
              max={line.remaining}
              onChange={(value) => setSold((current) => ({ ...current, [line.product.id]: value }))}
            />
          </div>
        )
      })}
      {stock.remainingCookies === 0 ? <p className="empty">Nothing left with this customer to settle.</p> : null}
      <div className="due">
        <span className="sub">They should pay</span>
        <b>{lkr(due)}</b>
      </div>
      <Field label="Notes">
        <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Paid in cash, leftover stays…" />
      </Field>
      <button className="btn full" type="submit" disabled={saving || due <= 0}>
        {saving ? 'Saving…' : `Record ${lkr(due)} received`}
      </button>
    </form>
  )
}

function WasteForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const shops = store.shops.filter((shop) => store.stockFor(shop).remainingCookies > 0)
  const fallback = shops.some((shop) => shop.id === drawer.customerId) ? drawer.customerId : (shops[0]?.id || '')
  const [customerId, setCustomerId] = useState(fallback)
  const customer = store.customers.find((entry) => entry.id === customerId)
  const stock = customer ? store.stockFor(customer) : null
  const [date, setDate] = useState(toInputDate())
  const [notes, setNotes] = useState('')
  const [wasted, setWasted] = useState({})
  const [saving, setSaving] = useState(false)
  const count = stock ? stock.lines.reduce((sum, line) => sum + (wasted[line.product.id] || 0), 0) : 0
  const loss = stock ? stock.lines.reduce((sum, line) => sum + (wasted[line.product.id] || 0) * line.product.costPrice, 0) : 0

  function pickShop(nextId) {
    setCustomerId(nextId)
    setWasted({})
  }

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    const ok = await store.addWaste({
      customerId,
      wastedAt: fromInputDate(date),
      wasted,
      notes: notes.trim(),
    })
    if (ok) close()
    else setSaving(false)
  }

  return (
    <form onSubmit={save}>
      <Head title="Write off wastage" />
      <p className="lede">Spoiled or broken cookies leave the shop. Nobody pays, and the cost comes off the cookie margin.</p>
      {shops.length === 0 ? <p className="form-error">No shop is holding cookies to write off.</p> : (
        <Field label="Shop">
          <select value={customerId} onChange={(event) => pickShop(event.target.value)}>
            {shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
          </select>
        </Field>
      )}
      <DateField label="Written off on" value={date} onChange={setDate} />
      {stock?.lines.filter((line) => line.remaining > 0).map((line) => {
        const quantity = wasted[line.product.id] || 0
        return (
          <div className="sold-row" key={line.product.id}>
            <div>
              <strong>{line.product.name}</strong>
              <p className="sub">{line.remaining} with them · cost {lkr(line.product.costPrice)} each</p>
              <p className="sub">Waste {quantity} · still there {line.remaining - quantity}</p>
            </div>
            <Stepper
              value={quantity}
              max={line.remaining}
              onChange={(value) => setWasted((current) => ({ ...current, [line.product.id]: value }))}
            />
          </div>
        )
      })}
      <div className="due">
        <span className="sub">Cost written off</span>
        <b>{lkr(loss)}</b>
      </div>
      <Field label="Notes">
        <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Stale, crushed, returned unsold…" />
      </Field>
      <button className="btn full" type="submit" disabled={saving || count <= 0}>
        {saving ? 'Saving…' : `Remove ${count} as wastage`}
      </button>
    </form>
  )
}

function ProductForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const product = drawer.product
  const [name, setName] = useState(product?.name || '')
  const [cost, setCost] = useState(product ? plainAmount(product.costPrice) : '')
  const [sell, setSell] = useState(product ? plainAmount(product.sellPrice) : '')
  const [archived, setArchived] = useState(product?.archived || false)
  const [saving, setSaving] = useState(false)

  async function save(event) {
    event.preventDefault()
    const costValue = parseAmount(cost) || 0
    const sellValue = parseAmount(sell) || 0
    if (!name.trim() || costValue <= 0 || sellValue <= 0) return
    setSaving(true)
    const ok = await store.saveProduct({
      id: product?.id || newId(),
      name: name.trim(),
      costPrice: costValue,
      sellPrice: sellValue,
      color: product?.color ?? 0xffc4783a,
      createdAt: product?.createdAt || new Date(),
      archived,
    })
    if (ok) close()
    else setSaving(false)
  }

  return (
    <form onSubmit={save}>
      <Head title={product ? 'Edit cookie' : 'New cookie'} />
      <Field label="Name"><input value={name} onChange={(event) => setName(event.target.value)} required /></Field>
      <Field label="Your cost (LKR)"><input inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} required /></Field>
      <Field label="Selling price (LKR)"><input inputMode="decimal" value={sell} onChange={(event) => setSell(event.target.value)} required /></Field>
      {product ? (
        <label className="check">
          <input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} />
          Hide from new batches
        </label>
      ) : null}
      <button className="btn full" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save cookie'}</button>
    </form>
  )
}

function CustomerForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const customer = drawer.customer
  const [name, setName] = useState(customer?.name || '')
  const [notes, setNotes] = useState(customer?.notes || '')
  const [kind, setKind] = useState(customer?.kind || 'direct')
  const [referredBy, setReferredBy] = useState(customer?.referredBy || '')
  const [commissionType, setCommissionType] = useState(customer?.commissionType || 'fixed')
  const [commissionValue, setCommissionValue] = useState(customer?.referredBy ? plainAmount(customer.commissionValue) : '10')
  const [picked, setPicked] = useState(() => new Set(customer?.commissionProducts || []))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const others = store.customers.filter((entry) => entry.id !== customer?.id)

  async function save(event) {
    event.preventDefault()
    if (!name.trim()) return
    const value = parseAmount(commissionValue)
    if (referredBy && (value == null || value <= 0 || (commissionType === 'percent' && value > 100))) {
      setError(commissionType === 'percent' ? 'Enter a percentage between 0 and 100.' : 'Enter the extra per cookie.')
      return
    }
    if (referredBy && picked.size === 0) {
      setError('Pick at least one cookie that gets the extra.')
      return
    }
    setError('')
    setSaving(true)
    const ok = await store.saveCustomer({
      id: customer?.id || newId(),
      name: name.trim(),
      notes: notes.trim(),
      createdAt: customer?.createdAt || new Date(),
      kind,
      referredBy: referredBy || null,
      commissionType,
      commissionValue: referredBy ? value : 0,
      commissionProducts: referredBy ? [...picked] : [],
      referredSince: referredBy ? (customer?.referredBy === referredBy && customer.referredSince ? customer.referredSince : new Date()) : null,
    })
    if (ok) close()
    else setSaving(false)
  }

  return (
    <form onSubmit={save}>
      <Head title={customer ? 'Edit customer' : 'New customer'} />
      <Field label="Name"><input value={name} onChange={(event) => setName(event.target.value)} required /></Field>
      <Field label="How they pay">
        <select value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="consignment">Shop — pays later for sold cookies</option>
          <option value="direct">Direct — pays when they buy</option>
        </select>
      </Field>
      <Field label="Notes">
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Next door, restock when empty…" />
      </Field>
      <Field label="Referred by">
        <select value={referredBy} onChange={(event) => setReferredBy(event.target.value)}>
          <option value="">Nobody</option>
          {others.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      </Field>
      {referredBy ? (
        <>
          <div className="field-row">
            <Field label="Extra charged">
              <select value={commissionType} onChange={(event) => setCommissionType(event.target.value)}>
                <option value="fixed">Rs per cookie</option>
                <option value="percent">% of your price</option>
              </select>
            </Field>
            <Field label={commissionType === 'percent' ? 'Percent' : 'Rs per cookie'}>
              <input inputMode="decimal" value={commissionValue} onChange={(event) => setCommissionValue(event.target.value)} />
            </Field>
          </div>
          <p className="field-title">Cookies that get the extra</p>
          {store.activeProducts.map((product) => {
            const value = parseAmount(commissionValue) || 0
            const extra = commissionType === 'percent' ? Math.round(product.sellPrice * value) / 100 : value
            const on = picked.has(product.id)
            return (
              <label className="check-row" key={product.id}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => setPicked((current) => {
                    const next = new Set(current)
                    if (next.has(product.id)) next.delete(product.id)
                    else next.add(product.id)
                    return next
                  })}
                />
                <span>{product.name}</span>
                <span className="sub">{on ? `${lkr(product.sellPrice)} + ${lkr(extra)} = ${lkr(product.sellPrice + extra)}` : lkr(product.sellPrice)}</span>
              </label>
            )
          })}
          <p className="sub">{name.trim() || 'This customer'} pays the higher price. The extra is tracked as commission you owe {others.find((entry) => entry.id === referredBy)?.name}. Changes apply to sales and settlements you record from now on.</p>
        </>
      ) : null}
      {error ? <p className="form-error">{error}</p> : null}
      <button className="btn full" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save customer'}</button>
    </form>
  )
}

function MarketItemForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const item = drawer.item
  const [name, setName] = useState(item?.name || '')
  const [unit, setUnit] = useState(item?.unit || '')
  const [price, setPrice] = useState(item?.usualPrice > 0 ? plainAmount(item.usualPrice) : '')
  const [saving, setSaving] = useState(false)

  async function save(event) {
    event.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    const ok = await store.saveMarketItem({
      id: item?.id || newId(),
      name: name.trim(),
      unit: unit.trim(),
      usualPrice: parseAmount(price) || 0,
      createdAt: item?.createdAt || new Date(),
      lastBoughtAt: item?.lastBoughtAt || null,
    })
    if (ok) close()
    else setSaving(false)
  }

  return (
    <form onSubmit={save}>
      <Head title={item ? 'Edit item' : 'New supermarket item'} />
      <Field label="Item name"><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Flour, butter, chocolate chips…" required /></Field>
      <Field label="Pack size"><input value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="1 kg, tray, bottle…" /></Field>
      <Field label="Usual price (LKR)"><input inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="Leave empty until the first buy" /></Field>
      <button className="btn full" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save item'}</button>
      {item ? (
        <button
          className="btn ghost full"
          type="button"
          style={{ marginTop: 8 }}
          onClick={async () => {
            await store.deleteMarketItem(item.id)
            close()
          }}
        >
          Delete item
        </button>
      ) : null}
    </form>
  )
}

function PurchaseForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const item = drawer.item
  const [amount, setAmount] = useState(item.usualPrice > 0 ? plainAmount(item.usualPrice) : '')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(event) {
    event.preventDefault()
    const value = parseAmount(amount) || 0
    if (value <= 0) return
    setSaving(true)
    const ok = await store.addMarketExpense({
      item,
      amount: value,
      spentAt: drawer.spentAt,
      notes: notes.trim(),
    })
    if (!ok) {
      setSaving(false)
      return
    }
    drawer.onAdded?.(`${item.name} · ${lkr(value)}`)
    close()
  }

  return (
    <form onSubmit={save}>
      <Head title={item.name} />
      {item.unit ? <p className="sub">{item.unit}</p> : null}
      <p className="lede">{item.usualPrice > 0 ? `Last paid ${lkr(item.usualPrice)}. Change it if the price moved.` : 'Enter what you paid. The next trip will remember it.'}</p>
      <Field label="Amount (LKR)"><input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} autoFocus required /></Field>
      <Field label="Notes"><input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Keells, promo, 2 packs…" /></Field>
      <button className="btn full" type="submit" disabled={saving}>{saving ? 'Saving…' : `Add ${item.name}`}</button>
    </form>
  )
}

function OtherExpenseForm() {
  const store = useStore()
  const { drawer, close } = useDrawer()
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(event) {
    event.preventDefault()
    const value = parseAmount(amount) || 0
    if (!title.trim() || value <= 0) return
    setSaving(true)
    const savedTitle = title.trim()
    const ok = await store.addExpense({
      id: newId(),
      spentAt: drawer.spentAt,
      amount: value,
      title: savedTitle,
      notes: '',
      createdAt: new Date(),
      marketItemId: null,
    })
    if (!ok) {
      setSaving(false)
      return
    }
    drawer.onAdded?.(`${savedTitle} · ${lkr(value)}`)
    close()
  }

  return (
    <form onSubmit={save}>
      <Head title="Other spend" />
      <Field label="What was it?"><input value={title} onChange={(event) => setTitle(event.target.value)} required /></Field>
      <Field label="Amount (LKR)"><input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
      <button className="btn full" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Add expense'}</button>
    </form>
  )
}
