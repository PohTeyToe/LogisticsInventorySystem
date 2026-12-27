import { expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { Category, InventoryItem, Warehouse } from '../../../types'
import StockPlan from '../StockPlan'

const item = (id: number, quantity: number, warehouseName: string, name = `Part ${id}`) =>
  ({ id, name, sku: `SYN-${id}`, quantity, reorderLevel: 5, categoryName: 'Tools', warehouseName }) as InventoryItem // The API sends no ids for these.

const show = (items: InventoryItem[]) => {
  render(
    <MemoryRouter>
      <StockPlan
        items={items}
        categories={[{ id: 1, name: 'Tools' }] as Category[]}
        warehouses={[{ id: 1, name: 'North', capacity: 100 }, { id: 2, name: 'South', capacity: 5 }, { id: 3, name: 'West', capacity: 100 }] as Warehouse[]}
      />
    </MemoryRouter>,
  )
  return within(screen.getByRole('row', { name: /^Tools/ })).getAllByRole('cell')
}

it('adds up the stock of each category in each warehouse from what the API sends', () => {
  const [north, south, west] = show([item(1, 10, 'North'), item(2, 6, 'North'), item(3, 7, 'South')])
  expect(north).toHaveTextContent('16')
  expect(north.title.split('\n')).toHaveLength(2)
  expect(south).toHaveTextContent('7')
  expect(west).toBeEmptyDOMElement()
})

// The sum of a cell can be high while one product in it is out.
it('marks a cell for every product at or below its reorder level, and no other', () => {
  const [north, south] = show([item(1, 900, 'North'), item(2, 5, 'North', 'Washer'), item(3, 6, 'South')])
  expect(north).toHaveTextContent('Washer in the yellow')
  expect(south).not.toHaveTextContent('yellow')
})

it('says how full each warehouse is, and gives the numbers when there is more than fits', () => {
  show([item(1, 10, 'North'), item(2, 6, 'North'), item(3, 7, 'South')])
  const bar = (name: string) => screen.getByRole('progressbar', { name: `${name} utilization` })
  expect(bar('North')).toHaveTextContent(/^16% full$/)
  expect(bar('North')).toHaveAttribute('aria-valuenow', '16')
  expect(bar('West')).toHaveTextContent(/^0% full$/)
  expect(bar('South')).toHaveTextContent(/^Over capacity$/)
  expect(bar('South')).toHaveAttribute('aria-valuetext', 'over capacity: 7 units, room for 5')
  expect(screen.getByText('7 units, room for 5')).toBeInTheDocument()
})
