import { useLayoutEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { dayName, past, utc } from './past'
import { amount, manifest, needs, purchase, type Change, type Stock } from './stock'
import styles from './Ticket.module.css'

/** A stock card hung from the rail, with the corresponding stack still in sight. */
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
  const dialog = useRef<HTMLDialogElement>(null)
  const m = manifest(stock)
  const i = m.index.get(sku)
  const { events, start } = past(stock)
  const entries = events.filter((e) => e.sku === sku)
  useLayoutEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close?.()
  }, [])
  if (!i) return null
  const loads = m.loads.filter((o) => o.lines.some((l) => l.i.sku === sku))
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
    return (
      <g key={idx}>
        {lineBefore != null && <path d={`M${left} ${y(lineBefore)}H${x}V${y(q)}`} />}
        <circle cx={x} cy={y(q)} r={3.5} />
      </g>
    )
  })
  return (
    <dialog
      ref={dialog}
      className={styles.ticket}
      aria-labelledby="stock-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <article>
        <header>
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
          <section>
            <h3>
              {i.quantity} here · Low at {i.reorderLevel}
            </h3>
            <svg
              className={styles.chart}
              viewBox="0 0 312 85"
              role="img"
              aria-label={'Stock over two weeks. Dashed line at ' + i.reorderLevel}
            >
              <path className={styles.cut} d={`M2 ${y(i.reorderLevel)}H310`} />
              {marks}
            </svg>
            <div className={styles.dates}>
              <span>{dayName(start)}</span>
              <span>Today</span>
            </div>
          </section>
          <section>
            <h3>Two weeks of stock</h3>
            {!entries.length ? (
              <p>No movements recorded.</p>
            ) : (
              <ol>
                {entries[0].before === null && <li>Earlier stock was not counted yet.</li>}
                {entries.map((e, j) => (
                  <li key={j}>
                    <time>{dayName(e.at)}</time>{' '}
                    <b>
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
          <section>
            <h3>{i.incoming} on order</h3>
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
                {i.incoming ? 'Already covered.' : 'Enough in stock.'} No extra order needed.{' '}
                {price.format(i.unitPrice)} each.
              </p>
            )}
          </section>
        </div>
      </article>
    </dialog>
  )
}
