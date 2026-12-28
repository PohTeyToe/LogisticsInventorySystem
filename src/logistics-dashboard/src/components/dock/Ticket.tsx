import { useLayoutEffect, useRef, type MouseEvent } from 'react'
import { X } from 'lucide-react'
import { drawing } from './drawing'
import { dayName, past, utc } from './past'
import { amount, type Good, orderSlip, manifest, needs, purchase, type Change, type Stock } from './stock'
import styles from './Ticket.module.css'

function Mark({ product }: { product: string }) {
  const icon = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    if (!window.CanvasRenderingContext2D) return
    const ctx = icon.current?.getContext('2d')
    if (!ctx) return
    const pen = drawing(ctx)
    ctx.clearRect(0, 0, 180, 180)
    pen.at(90, 90, 3)
    pen.stamp(product)
    pen.end()
  }, [product])
  return <canvas ref={icon} width="180" height="180" aria-hidden="true" />
}

function useTicket(close: () => void) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pressed = useRef(false)
  useLayoutEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close?.()
  }, [])
  return {
    ref: dialog,
    onCancel: close,
    onPointerDownCapture: () => {
      pressed.current = true
    },
    onClickCapture: (e: MouseEvent<HTMLDialogElement>) => {
      // The dock opens on pointerup. On touch, Chrome can send the following
      // click to the new backdrop or even to a button under the finger.
      if (e.detail && !pressed.current) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      pressed.current = false
      if (e.target === e.currentTarget) close()
    },
  }
}

/** The same product drawing and dashed limit, enlarged on a stock ticket. */
export default function Ticket({
  stock,
  sku,
  close,
  change,
}: {
  stock: Stock
  sku: string
  close: () => void
  change: (action: Change) => void
}) {
  const ticket = useTicket(close)
  const m = manifest(stock)
  const i = m.index.get(sku)
  const { events, start } = past(stock)
  const entries = events.filter((e) => e.sku === sku)
  if (!i) return null
  const loads = m.loads.filter((o) => o.lines.some((l) => l.i.sku === sku))
  const sending = loads.some((o) => o.id < 0)
  const number = amount(i)
  const price = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: /^[A-Z]{3}$/.test(i.currencyCode ?? '') ? i.currencyCode! : 'USD',
  })
  const maximum = Math.max(
    1,
    i.quantity,
    i.reorderLevel,
    ...entries.flatMap((e) => [e.before ?? 0, e.after ?? 0]),
  )
  const y = (v: number) => 76 - (66 * v) / maximum
  const points = [...entries.map((e) => ({ pos: e.pos, q: e.after })), { pos: 1, q: i.quantity }]
  const marks = points.map(({ pos, q }, idx) => {
    const x = 6 + 300 * pos
    const before = entries[idx]?.before
    const left = idx ? 6 + 300 * entries[idx - 1].pos : 6
    if (q === null) return null
    const lineBefore = idx === entries.length ? i.quantity : before
    return <g key={idx}>{lineBefore != null && <path d={`M${left} ${y(lineBefore)}H${x}V${y(q)}`} />}</g>
  })
  return (
    <dialog {...ticket} className={styles.ticket} aria-labelledby="stock-title">
      <article>
        <header>
          <Mark product={i.key} />
          <div>
            <h2 id="stock-title">{i.name}</h2>
            <p>
              {i.warehouseName || 'No building assigned'} · {i.sku}
            </p>
          </div>
          <button aria-label="Close details" onClick={close}>
            <X />
          </button>
        </header>
        <div className={styles.columns}>
          <section className={styles.graph}>
            <h3>
              <span>{i.quantity} here</span>
              <span>Low at {i.reorderLevel}</span>
            </h3>
            <svg
              className={styles.chart}
              viewBox="-3 0 318 85"
              role="img"
              aria-label={'Stock over two weeks. Dashed line at ' + i.reorderLevel}
            >
              <path className={styles.cut} d={`M2 ${y(i.reorderLevel)}H310`} />
              <g className={styles.trace}>
                {marks}
                {points.map(
                  ({ pos, q }, idx) =>
                    q !== null && <circle key={idx} cx={6 + 300 * pos} cy={y(q)} r={4.2} />,
                )}
              </g>
            </svg>
            <div className={styles.dates}>
              <span>{dayName(start)}</span>
              <span>Today</span>
            </div>
          </section>
          <section>
            <h3>Last two weeks</h3>
            {!entries.length ? (
              <p>No movements recorded.</p>
            ) : (
              <ol>
                {entries[0].before === null && <li>Earlier stock was not counted yet.</li>}
                {entries.map((e, j) => (
                  <li key={j}>
                    <time>{dayName(e.at)}</time>{' '}
                    <b className={(e.delta ?? 0) < 0 ? styles.out : styles.in}>
                      {e.delta === null
                        ? 'Counted ' + e.after
                        : e.delta === 0
                          ? 'Transferred'
                          : (e.delta > 0 ? '+' : '−') + Math.abs(e.delta) + ' → ' + (e.after ?? 'unknown')}
                    </b>
                    <p>{e.reason || 'No reason given'}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section className={styles.order}>
            <h3>
              {i.incoming} {sending ? 'queued' : 'on order'}
            </h3>
            <div>
              {loads.map(({ id, order, lines }) => (
                <p key={id}>
                  <b>
                    {id > 0 ? '#' + id : 'Sending'} · {order.status}
                  </b>{' '}
                  · {lines.filter((l) => l.i === i).reduce((n, l) => n + l.n, 0)} ordered{' '}
                  {dayName(utc(order.orderDate))}
                  {order.supplierName ? ' from ' + order.supplierName : ''}. No arrival date given.
                </p>
              ))}
            </div>
            {needs(i) ? (
              <>
                <p>
                  {number} more at {price.format(i.unitPrice)} each would bring you to{' '}
                  {i.quantity + i.incoming + number}.
                </p>
                <button onClick={() => change(purchase([i]))}>
                  Order {number} for {price.format(i.unitPrice * number)}
                </button>
              </>
            ) : (
              <p>
                {sending ? 'Waiting for confirmation.' : i.incoming ? 'Already covered.' : 'Enough in stock.'}{' '}
                {price.format(i.unitPrice)} each.
              </p>
            )}
          </section>
        </div>
      </article>
    </dialog>
  )
}

/** A long, mixed-currency or unfamiliar order needs more room than the dock slip. */
export function OrderTicket({
  missing,
  send,
  close,
}: {
  missing: Good[]
  send: () => void
  close: () => void
}) {
  const ticket = useTicket(close)
  const slip = orderSlip(missing)
  return (
    <dialog {...ticket} className={styles.ticket} aria-label="Review order">
      <header>
        <h2>Review order</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      <div className={styles.review}>
        {slip.lines.map(({ i, n, price }) => (
          <p key={i.sku}>
            <strong>
              {n} {i.name}
            </strong>
            <span>{price}</span>
          </p>
        ))}
        {slip.lines.length ? (
          <button onClick={send}>Send order for {slip.total}</button>
        ) : (
          <p>All covered.</p>
        )}
      </div>
    </dialog>
  )
}
