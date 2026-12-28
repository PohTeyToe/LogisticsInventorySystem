import { useContext, useMemo, useEffect, useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useOutletContext } from 'react-router-dom'
import { useAllInventoryItems } from '../../hooks/queries/useInventoryQueries'
import { useDashboardOrders, useDashboardMovements } from '../../hooks/queries/useDashboardQueries'
import { getRefreshInterval } from '../../hooks/useSettings'
import { AuthContext, type User } from '../../contexts/authContextDef'
import type { LayoutOffer } from '../layout/Header'
import { sample } from './sample'
import { bookKey } from './journal'
import { utc } from './past'
import { useHand } from './useHand'
import Dock from './Dock'
import { DockClock } from './clock'
import type { Stock } from './stock'
import styles from './Dock.module.css'

// Returning guests can manipulate their last known counts during a cold start.
// Keep this snapshot tab-local and confined to that particular guest visit.
function snapshot(scope: string) {
  try {
    const raw = sessionStorage.getItem(scope + ':stock')
    if (raw) return JSON.parse(raw) as Stock
  } catch {
    /* Start with the sample. */
  }
  return sample
}

function Board({
  stock,
  client,
  scope,
  menu,
  guest,
  hold,
}: {
  stock?: Stock
  client?: QueryClient
  scope: string
  menu?: () => void
  guest: boolean
  hold?: (active: boolean) => void
}) {
  const [prior] = useState(() => (guest ? snapshot(scope) : sample))
  const clock = useContext(DockClock)
  const hand = useHand(scope, stock ?? prior, stock ? client : undefined)
  useEffect(() => {
    if (!guest || !stock || hand.pending) return
    try {
      sessionStorage.setItem(scope + ':stock', JSON.stringify(stock))
    } catch {
      /* Storage can be full. */
    }
  }, [guest, scope, stock, hand.pending])
  return <Dock {...hand} clock={guest ? clock : undefined} menu={menu} hold={hold} sample={guest} />
}

export function Preview({
  menu,
  hold,
  user,
}: {
  user: User | null
  menu: () => void
  hold: (yes: boolean) => void
}) {
  return <Board menu={menu} hold={hold} guest scope={bookKey(user)} />
}

export default function LoadingDock() {
  const client = useQueryClient()
  const layout = useOutletContext<LayoutOffer | null>()
  const user = useContext(AuthContext)?.user
  const inventory = useAllInventoryItems(getRefreshInterval() * 1000)
  // Share the activity list until it stops covering the full fortnight.
  const [limit, setLimit] = useState(50)
  const orders = useDashboardOrders(),
    moves = useDashboardMovements(limit)
  const last = moves.data?.at(-1)
  if (
    last &&
    moves.data?.length === limit &&
    !moves.isPlaceholderData &&
    utc(last.timestamp) >= moves.dataUpdatedAt - 14 * 86400000
  )
    setLimit(limit * 2)
  const stock = useMemo(
    () =>
      inventory.data &&
      orders.data &&
      (moves.data || moves.isError || !user?.guest
        ? {
            items: inventory.data.rows,
            orders: orders.data,
            movements: moves.data ?? [],
            today: Math.max(inventory.dataUpdatedAt, moves.dataUpdatedAt),
          }
        : undefined),
    [
      inventory.data,
      orders.data,
      moves.data,
      inventory.dataUpdatedAt,
      moves.dataUpdatedAt,
      moves.isError,
      user?.guest,
    ],
  )
  const scope = bookKey(user)
  if (!stock && (inventory.isError || orders.isError))
    return (
      <p role="alert">
        Could not read the stock.{' '}
        <button
          onClick={() => {
            void orders.refetch()
            void inventory.refetch()
          }}
        >
          Try again
        </button>
      </p>
    )
  if (!stock && !user?.guest) return <p role="status">Bringing in the stock</p>
  if (stock && !stock.items.length)
    return (
      <div className={styles.empty}>
        <h1>Operations Dashboard</h1>
        <p>There is nothing on the floor yet.</p>
      </div>
    )
  return (
    <Board
      key={scope}
      scope={scope}
      client={client}
      stock={stock}
      menu={layout?.onMenuClick}
      guest={!!user?.guest}
    />
  )
}
