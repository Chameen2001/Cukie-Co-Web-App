import { useEffect, useRef, useState } from 'react'
import * as cloud from '../lib/cloud.js'
import { colorFromArgb, formatQty, fromInputDate, lkr, newId, prettyDate, toInputDate } from '../lib/format.js'
import { Field, Stepper } from '../ui/primitives.jsx'

const STATUS = {
  sent: 'Sent',
  pending: 'Waiting',
  done: 'Delivered',
  declined: 'Declined',
}

function sentKey(token) {
  return `cukie.shop.sent.${token}`
}

function readSent(token) {
  try {
    return JSON.parse(localStorage.getItem(sentKey(token)) || '[]') || []
  } catch {
    return []
  }
}

function writeSent(token, list) {
  localStorage.setItem(sentKey(token), JSON.stringify(list))
}

function itemsText(items) {
  return (items || []).map((item) => `${item.qty} ${item.name}`).join(' · ')
}

function ago(date) {
  const minutes = Math.round((Date.now() - date.getTime()) / 60000)
  if (minutes < 2) return 'just now'
  if (minutes < 60) return `${minutes} minutes ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`
  return prettyDate(date)
}

export function ShopPortal({ token }) {
  const [portal, setPortal] = useState(null)
  const [gone, setGone] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [sent, setSent] = useState(() => readSent(token))

  async function load() {
    setLoadError('')
    try {
      const next = await cloud.readPortal(token)
      if (!next) {
        setGone(true)
        return null
      }
      setGone(false)
      setPortal(next)
      // Forget local copies once Cukie Co has picked the request up.
      const known = new Set((next.data.requests || []).map((request) => request.id))
      setSent((current) => {
        const kept = current.filter((request) => !known.has(request.id))
        writeSent(token, kept)
        return kept
      })
      return next
    } catch (err) {
      setLoadError(err.message)
      return null
    }
  }

  useEffect(() => {
    load()
    const onVisible = () => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
    // load only depends on the token
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  useEffect(() => {
    document.title = portal ? `${portal.data.shop} · Cukie Co` : 'Cukie Co'
  }, [portal])

  if (gone) {
    return (
      <div className="portal portal-message">
        <span className="logo" />
        <h1>This link is no longer active</h1>
        <p className="lede">Ask Cukie Co for a new link.</p>
      </div>
    )
  }

  if (!portal) {
    return (
      <div className="portal portal-message">
        <span className="logo" />
        {loadError ? (
          <>
            <h1>Could not open your page</h1>
            <p className="lede">{loadError}</p>
            <button type="button" className="btn" onClick={load}>Try again</button>
          </>
        ) : <p className="lede">Opening your page…</p>}
      </div>
    )
  }

  const data = portal.data
  const requests = [
    ...sent.map((request) => ({ ...request, status: 'sent' })),
    ...(data.requests || []),
  ]

  return (
    <div className="portal">
      <header className="portal-head">
        <span className="logo" />
        <button type="button" className="text-btn" onClick={load}>Refresh</button>
      </header>
      <p className="kicker">Cukie Co × {data.shop}</p>
      <h1 className="portal-title">Your cookies</h1>
      <p className="sub">Updated {ago(portal.updatedAt)}{loadError ? ` · ${loadError}` : ''}</p>

      <section className="portal-card">
        <p className="figure">{formatQty(data.remaining)}</p>
        <p className="sub">with you now · worth {lkr(data.worth)} when sold</p>
        {data.stock.map((line) => (
          <div className="qty-row" key={line.name}>
            <span><span className="swatch" style={{ background: colorFromArgb(line.color) }} />{line.name}</span>
            <span className={line.remaining === 0 ? 'warn-inline' : ''}>{line.remaining === 0 ? 'Out' : `${line.remaining} left`}</span>
          </div>
        ))}
      </section>

      <RequestForm
        token={token}
        portal={portal}
        onSent={(request) => {
          const next = [request, ...sent]
          writeSent(token, next)
          setSent(next)
        }}
        onGone={async () => {
          const next = await load()
          return Boolean(next)
        }}
      />

      <section>
        <div className="section-label"><h2>My requests</h2></div>
        {requests.length === 0 ? <p className="empty">Nothing requested yet.</p> : requests.map((request) => (
          <article className="entry" key={request.id}>
            <div>
              <strong>{prettyDate(request.at)}</strong>
              <p className="sub">
                {itemsText(request.items)}
                {request.wantedBy ? `\nNeed by ${prettyDate(request.wantedBy)}` : ''}
                {request.note ? `\n“${request.note}”` : ''}
                {request.reply ? `\nCukie Co: ${request.reply}` : ''}
              </p>
            </div>
            <span className={`status ${request.status}`}>{STATUS[request.status] || 'Waiting'}</span>
          </article>
        ))}
      </section>

      <section>
        <div className="section-label"><h2>Deliveries</h2></div>
        {data.deliveries.length === 0 ? <p className="empty">No deliveries yet.</p> : data.deliveries.map((delivery) => (
          <article className="entry" key={`d${delivery.at}${itemsText(delivery.items)}`}>
            <div>
              <strong>{prettyDate(delivery.at)}</strong>
              <p className="sub">{itemsText(delivery.items)}</p>
            </div>
          </article>
        ))}
      </section>

      <section>
        <div className="section-label"><h2>Payments</h2></div>
        {data.payments.length === 0 ? <p className="empty">No payments yet.</p> : data.payments.map((payment) => (
          <article className="entry" key={`p${payment.at}${payment.amount}`}>
            <div>
              <strong>{prettyDate(payment.at)}</strong>
              <p className="sub">Sold {itemsText(payment.items)}</p>
            </div>
            <span className="money">{lkr(payment.amount)}</span>
          </article>
        ))}
      </section>

      {data.commission ? (
        <section className="portal-card">
          <h2 className="portal-sub">Your commission</h2>
          <div className="commission-figures">
            <div><span>Earned</span><b>{lkr(data.commission.earned)}</b></div>
            <div><span>Paid to you</span><b>{lkr(data.commission.paid)}</b></div>
            <div><span>To come</span><b>{lkr(Math.max(0, data.commission.owed))}</b></div>
          </div>
          {data.commission.payments.map((payment) => (
            <div className="qty-row" key={`c${payment.at}${payment.amount}`}>
              <span>{prettyDate(payment.at)}</span>
              <span className="money">{lkr(payment.amount)}</span>
            </div>
          ))}
        </section>
      ) : null}

      {data.waste.length ? (
        <section>
          <div className="section-label"><h2>Written off</h2></div>
          {data.waste.map((waste) => (
            <article className="entry" key={`w${waste.at}${itemsText(waste.items)}`}>
              <div>
                <strong>{prettyDate(waste.at)}</strong>
                <p className="sub">{itemsText(waste.items)}</p>
              </div>
            </article>
          ))}
        </section>
      ) : null}
    </div>
  )
}

function RequestForm({ token, portal, onSent, onGone }) {
  const catalog = portal.data.catalog || []
  const [qty, setQty] = useState({})
  const [wantedBy, setWantedBy] = useState('')
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  // Keep one id per request so a retry after a dropped connection cannot create a duplicate.
  const draftId = useRef(newId())
  const total = Object.values(qty).reduce((sum, value) => sum + value, 0)

  async function send(event) {
    event.preventDefault()
    const items = catalog
      .filter((product) => (qty[product.id] || 0) > 0)
      .map((product) => ({ productId: product.id, quantity: Math.min(999, qty[product.id]) }))
    if (!items.length) {
      setError('Pick at least one cookie.')
      return
    }
    setSending(true)
    setError('')
    setDone(false)
    const request = {
      id: draftId.current,
      token,
      customerId: portal.customerId,
      createdAt: new Date(),
      wantedBy: wantedBy ? fromInputDate(wantedBy) : null,
      note: note.trim().slice(0, 500),
      items,
    }
    try {
      try {
        await cloud.sendShopRequest(portal.ownerUid, request)
      } catch (err) {
        if (err.status !== 409) throw err // 409: the earlier try already went through
      }
      onSent({
        id: request.id,
        at: request.createdAt.getTime(),
        wantedBy: request.wantedBy ? request.wantedBy.getTime() : null,
        note: request.note,
        items: items.map((item) => ({
          name: catalog.find((product) => product.id === item.productId)?.name || 'Cookies',
          qty: item.quantity,
        })),
      })
      draftId.current = newId()
      setQty({})
      setWantedBy('')
      setNote('')
      setDone(true)
    } catch (err) {
      if (err.status === 403 && !(await onGone())) return
      setError(err.status === 403 ? 'Could not send this request. Refresh and try again.' : err.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <form className="portal-card" onSubmit={send}>
      <h2 className="portal-sub">Request cookies</h2>
      {catalog.length === 0 ? <p className="empty">No cookies on the menu right now.</p> : catalog.map((product) => (
        <div className="qty-row" key={product.id}>
          <div>
            <strong><span className="swatch" style={{ background: colorFromArgb(product.color) }} />{product.name}</strong>
            <p className="sub">{lkr(product.price)} each</p>
          </div>
          <Stepper
            value={qty[product.id] || 0}
            max={999}
            onChange={(value) => {
              setDone(false)
              setQty((current) => ({ ...current, [product.id]: value }))
            }}
          />
        </div>
      ))}
      <Field label="Need by (optional)">
        <input type="date" value={wantedBy} min={toInputDate()} onChange={(event) => setWantedBy(event.target.value)} />
      </Field>
      <Field label="Note (optional)">
        <textarea value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} placeholder="Weekend rush, more Red Velvet…" />
      </Field>
      {error ? <p className="form-error">{error}</p> : null}
      {done ? <p className="ok">Sent. Cukie Co will see it next time they open the app.</p> : null}
      <button className="btn full" type="submit" disabled={sending || total === 0}>
        {sending ? 'Sending…' : total ? `Send request · ${formatQty(total)}` : 'Send request'}
      </button>
    </form>
  )
}
