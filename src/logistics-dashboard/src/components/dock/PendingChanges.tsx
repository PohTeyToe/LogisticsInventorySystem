import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { useAllInventoryItems, inventoryKeys } from '../../hooks/queries/useInventoryQueries'
import { useDashboardOrders, useDashboardMovements } from '../../hooks/queries/useDashboardQueries'
import { purchaseOrderKeys } from '../../hooks/queries/usePurchaseOrderQueries'
import { stockMovementKeys } from '../../hooks/queries/useStockMovementQueries'
import { useJournal } from './useHand'
import type { Stock } from './stock'
import styles from './Dock.module.css'

/** A route change can unmount the picture while a write is waiting for a reply.
 * Keep reads subscribed for as long as work is pending, including after a reload. */
export default function PendingChanges({ scope }: { scope: string }) {
  const { book, pen } = useJournal(scope)
  const { pathname } = useLocation()
  const job = book.retry ? undefined : book.pending[0]
  return (
    <>
      {job && <Flush job={job} run={pen.run} />}
      {pathname !== '/' && book.problem && (
        <p role="alert" className={styles.problem}>
          {book.problem}{' '}
          {book.retry && (
            <button type="button" onClick={pen.retry}>
              Try again
            </button>
          )}
        </p>
      )}
    </>
  )
}

type Queue = ReturnType<typeof useJournal>
function Flush({ job, run }: { job: Queue['book']['pending'][number]; run: Queue['pen']['run'] }) {
  const client = useQueryClient()
  const inventory = useAllInventoryItems()
  const orders = useDashboardOrders()
  const moves = useDashboardMovements()
  const ready =
    !!inventory.data &&
    !!orders.data &&
    !!moves.data &&
    !inventory.isFetching &&
    !orders.isFetching &&
    !moves.isFetching
  useEffect(() => {
    if (!ready) return
    // React may not have rendered the last response yet. The query cache is updated synchronously by save().
    function submit() {
      const items = client.getQueryData<{ rows: Stock['items'] }>([...inventoryKeys.all, 'all-items'])
      const orders = client.getQueryData<Stock['orders']>(purchaseOrderKeys.list())
      const movements = client.getQueryData<Stock['movements']>(stockMovementKeys.list({ limit: 50 }))
      if (items && orders && movements)
        void run(job, { items: items.rows, orders, movements, today: Date.now() }, client)
    }
    if (job.change.kind !== 'line' || job.started || job.undoing) {
      submit()
      return
    }
    const timer = setTimeout(submit, 200)
    return () => clearTimeout(timer)
  }, [job, ready, client, run])
  const reads = [inventory, orders, moves]
  if (!ready && reads.some((q) => q.isError))
    return (
      <p className={styles.problem} role="alert">
        Changes are waiting for a stock check.{' '}
        <button
          onClick={() =>
            reads.forEach((q) => {
              if (q.isError) void q.refetch()
            })
          }
        >
          Try again
        </button>
      </p>
    )
  return null
}
