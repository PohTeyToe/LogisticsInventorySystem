import { expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Category, InventoryItem, Warehouse } from '../../../types'
import InventoryHeatmap from '../InventoryHeatmap'

it('adds up the stock of each category in each warehouse from what the API sends', () => {
  const item = (quantity: number, warehouseName: string) =>
    ({ quantity, reorderLevel: 5, categoryName: 'Tools', warehouseName }) as InventoryItem // The API sends no ids for these.
  render(
    <InventoryHeatmap
      items={[item(10, 'North'), item(5, 'North'), item(2, 'South')]}
      categories={[{ id: 1, name: 'Tools' }] as Category[]}
      warehouses={[{ id: 1, name: 'North' }, { id: 2, name: 'South' }, { id: 3, name: 'West' }] as Warehouse[]}
    />,
  )
  expect(screen.getByTitle(/Tools × North: 2 items/)).toHaveTextContent('15')
  expect(screen.getByTitle(/Tools × South: 1 items/)).toHaveTextContent('2')
  expect(screen.getByTitle('Tools × West: empty')).toBeEmptyDOMElement()
})
