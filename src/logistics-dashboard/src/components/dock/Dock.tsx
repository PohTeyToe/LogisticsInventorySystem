import { useLayoutEffect, useRef, useState } from 'react'
import { stage, type Feed } from './stage'
import { manifest, low } from './stock'
import Ticket from './Ticket'
import styles from './Dock.module.css'

export default function Dock(props: Omit<Feed, 'details'>) {
  const [sku, pick] = useState('')
  const selected = sku && props.stock.items.some((i) => i.sku === sku)
  const feed = { ...props, details: pick, inspecting: !!selected }
  const art = useRef<HTMLDivElement>(null),
    controls = useRef<HTMLDivElement>(null),
    caption = useRef<HTMLParagraphElement>(null)
  const scene = useRef<ReturnType<typeof stage> | null>(null)
  const { goods, missing } = manifest(props.stock)
  useLayoutEffect(() => {
    if (!scene.current && window.ResizeObserver)
      scene.current = stage(art.current!, controls.current!, caption.current!, feed)
    else scene.current?.update(feed)
  })
  useLayoutEffect(
    () => () => {
      scene.current?.dispose()
      scene.current = null
    },
    [],
  )
  return (
    <section className={styles.dock} aria-label="Loading dock">
      <div className={styles.art} aria-hidden="true" ref={art} />
      <div className={styles.hidden}>
        <h1>Operations Dashboard</h1>
        <p ref={caption} aria-live="polite" aria-atomic="true" />
        <p>
          <span>
            {missing.length || 'No'} stack{missing.length > 1 ? 's' : ''} of {goods.length}
          </span>{' '}
          {missing.length === 1 ? 'needs' : 'need'} reordering now.
        </p>
        <p>
          Use Up to return stock and Down to take it. Shift changes ten at once. Pull a dashed line to change
          its limit. The rounds save nothing. Your changes count.
        </p>
      </div>
      <div className={styles.controls} ref={controls} />
      {!window.ResizeObserver &&
        goods.map((i) => (
          <button key={i.id} data-stack={i.id} data-low={low(i) || undefined} onClick={() => pick(i.sku)}>
            {i.name}, {i.quantity} on hand
          </button>
        ))}
      {props.problem && (
        <p role="alert" className={styles.alert}>
          {props.problem}{' '}
          {props.retry && (
            <button type="button" onClick={props.retry}>
              Try again
            </button>
          )}
        </p>
      )}
      {selected && <Ticket sku={sku} stock={props.stock} change={props.change} close={() => pick('')} />}
    </section>
  )
}
