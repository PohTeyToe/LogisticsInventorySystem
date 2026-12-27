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
        warehouses={[{ id: 1, name: 'North' }, { id: 2, name: 'South' }, { id: 3, name: 'West' }] as Warehouse[]}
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
