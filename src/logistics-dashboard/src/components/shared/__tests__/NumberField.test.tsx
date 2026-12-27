import { useState } from 'react'
import { expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import NumberField from '../NumberField'

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

it.each([['1.5'], ['1,5'], ['-3'], ['1e3'], ['12 5'], ['0x10'], [''], ['2147483648']])('refuses "%s" as a count', (text) => {
  const Field = () => { const [value, set] = useState(4); return <><NumberField label="Units" value={value} onChange={set} /><output>{String(value)}</output></> }
  render(<Field />)
  type(screen.getByLabelText('Units'), text)
  expect(screen.getByLabelText('Units')).toHaveValue(text) // What was typed stays there to be corrected.
  expect(screen.getByLabelText('Units')).toBeInvalid()
  expect(screen.getByRole('alert')).toHaveTextContent(text === '2147483648' ? 'Enter 2,147,483,647 or less.' : 'Enter a whole number, 0 or more.')
  if (text !== '2147483648') expect(document.querySelector('output')).toHaveTextContent('NaN')
})
