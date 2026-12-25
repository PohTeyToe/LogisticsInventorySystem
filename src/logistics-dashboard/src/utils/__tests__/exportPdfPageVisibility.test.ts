import { it, expect, vi } from 'vitest'
import type { jsPDF } from 'jspdf'

// Uses the real jspdf and jspdf-autotable. Only the save is intercepted.
const saved = vi.hoisted(() => ({ doc: undefined as jsPDF | undefined }))

vi.mock('jspdf', async (importOriginal) => {
  const actual = await importOriginal<typeof import('jspdf')>()
  function UnsavedPdf() {
    const doc = new actual.default()
    doc.save = (() => { saved.doc = doc; return doc }) as typeof doc.save
    return doc
  }
  return { ...actual, default: UnsavedPdf }
})

import { exportTableToPdf } from '../exportPdf'

// Finding the text is not enough: covered text is still in the file. What matters is the drawing order.
it('page 2 of a PDF does not paint its background over its rows', () => {
  exportTableToPdf('Stock Movements', ['Item', 'Reason'],
    Array.from({ length: 60 }, (_, n) => ['Part', `Note-${n + 1}`]), 'stock-movements')

  const { internal } = saved.doc!
  const content = (internal.pages as unknown as string[][])[2].join('\n')
  const width = internal.pageSize.getWidth() * internal.scaleFactor
  const height = internal.pageSize.getHeight() * internal.scaleFactor
  const backgrounds = Array.from(content.matchAll(/(\S+) (\S+) (\S+) (\S+) re\s+f\b/g))
    .filter(([, , , w, h]) => Math.abs(Number(w)) >= width - 1 && Math.abs(Number(h)) >= height - 1)
    .map((match) => match.index!)
  const rows = Array.from(content.matchAll(/Note-\d+/g), (match) => ({ text: match[0], at: match.index! }))

  expect(rows.length, 'control: page 2 has rows').toBeGreaterThan(0)
  expect(backgrounds.length, 'control: page 2 has a background').toBeGreaterThan(0)
  expect(rows.filter((row) => row.at < Math.max(...backgrounds)).map((row) => row.text), 'rows painted over').toEqual([])
})
