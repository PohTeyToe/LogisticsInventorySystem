import { StrictMode, useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ConfirmDialog from '../ConfirmDialog'

const behind = vi.fn()

/** A page with controls before and after the dialog. Like the real one, the area around it can take the focus. */
function Page({ busy = false, onConfirm = () => {} }: { busy?: boolean; onConfirm?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div tabIndex={-1}>
      <input type="checkbox" aria-label="Row behind" />
      <button onClick={() => setOpen(true)}>Open</button>
      <ConfirmDialog
        open={open} title="Delete Item" message="Sure?" confirmDisabled={busy}
        onConfirm={onConfirm} onCancel={() => setOpen(false)}
      />
      <button onClick={behind}>Button behind</button>
    </div>
  )
}

const button = (name: string) => screen.getByRole('button', { name })

/** Opens the question with the keyboard. */
async function openQuestion(page = <Page />) {
  behind.mockClear()
  const user = userEvent.setup()
  render(page)
  button('Open').focus()
  await user.keyboard('{Enter}')
  expect(button('Cancel')).toHaveFocus()
  return user
}

describe('ConfirmDialog with the keyboard', () => {
  it('is a modal question with its title as name and its message as description', async () => {
    await openQuestion()
    const question = screen.getByRole('alertdialog', { name: 'Delete Item' })
    expect(question).toHaveAccessibleDescription('Sure?')
    expect(question).toHaveAttribute('aria-modal', 'true')
  })

  it.each([['Tab', false], ['Shift+Tab', true]])('goes round its two buttons with %s', async (_, shift) => {
    const user = await openQuestion()
    for (const name of ['Delete', 'Cancel', 'Delete', 'Cancel']) {
      await user.tab({ shift })
      expect(button(name)).toHaveFocus()
    }
  })

  it.each([
    ['Tab', false],
    ['Shift+Tab', true],
  ])('does not let %s and Space work the page behind', async (_, shift) => {
    const user = await openQuestion()
    await user.tab({ shift })
    await user.tab({ shift }) // Without the protection now on the button behind, or on the row.
    await user.keyboard(' ')
    expect(behind).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Row behind')).not.toBeChecked()
  })

  it.each([['Tab', false], ['Shift+Tab', true]])('stays on Cancel with %s while Delete is off', async (_, shift) => {
    const user = await openQuestion(<Page busy />)
    for (let n = 0; n < 3; n++) {
      await user.tab({ shift })
      expect(button('Cancel')).toHaveFocus()
    }
  })

  it.each([['Tab', false], ['Shift+Tab', true]])('comes back to Cancel with %s after a press on the text', async (_, shift) => {
    const user = await openQuestion()
    await user.click(screen.getByText('Sure?'))
    expect(button('Cancel')).not.toHaveFocus()
    await user.tab({ shift })
    expect(button('Cancel')).toHaveFocus()
  })

  it('leaves Tab to a native dialog on top', async () => {
    await openQuestion(<><Page /><dialog open><button>On top</button></dialog></>)
    button('On top').focus()
    expect(fireEvent.keyDown(button('On top'), { key: 'Tab' })).toBe(true) // Not prevented.
    expect(button('On top')).toHaveFocus()
  })

  it('deletes with Tab and Enter, once', async () => {
    const onConfirm = vi.fn()
    const user = await openQuestion(<Page onConfirm={onConfirm} />)
    await user.tab()
    await user.keyboard('{Enter}')
    expect(onConfirm).toHaveBeenCalledOnce()
  })
})

describe('Closing the ConfirmDialog', () => {
  const ways: [string, (user: ReturnType<typeof userEvent.setup>) => Promise<void>][] = [
    ['Enter on Cancel', (user) => user.keyboard('{Enter}')],
    ['Escape', (user) => user.keyboard('{Escape}')],
    ['a press beside it', (user) => user.click(screen.getByText('Delete Item').parentElement!.parentElement!)],
  ]

  it.each(ways)('with %s gives the focus back to the button that opened it', async (_, close) => {
    const user = await openQuestion(<StrictMode><Page /></StrictMode>)
    await close(user)
    expect(screen.queryByText('Delete Item')).not.toBeInTheDocument()
    expect(button('Open')).toHaveFocus()
  })

  it('takes the focus from nothing else', async () => {
    const user = await openQuestion()
    button('Button behind').focus()
    await user.keyboard('{Escape}')
    expect(screen.queryByText('Delete Item')).not.toBeInTheDocument()
    expect(button('Button behind')).toHaveFocus()
  })
})

describe('A button that opened the ConfirmDialog and cannot take the focus back', () => {
  // The dialog itself is closed by its page here, as after an answer.
  function Answered({ opener }: { opener: 'gone' | 'off' }) {
    const [step, setStep] = useState<'idle' | 'asking' | 'answered'>('idle')
    return (
      <>
        {!(step === 'answered' && opener === 'gone') && (
          <button disabled={step === 'answered' && opener === 'off'} onClick={() => setStep('asking')}>Open</button>
        )}
        <ConfirmDialog
          open={step === 'asking'} title="Delete Item" message="Sure?"
          onConfirm={() => setStep('answered')} onCancel={() => setStep('idle')}
        />
      </>
    )
  }

  it.each(['gone', 'off'] as const)('is left alone when it is %s', async (opener) => {
    const user = await openQuestion(<Answered opener={opener} />)
    await user.tab()
    await user.keyboard('{Enter}')
    expect(screen.queryByText('Delete Item')).not.toBeInTheDocument()
    expect(document.body).toHaveFocus()
  })
})
