import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, it, expect } from 'vitest'
import Modal, { ConfirmDialog } from '../components/ui/Modal'

function Harness() {
  const [open, setOpen] = useState(false)
  return (<><button onClick={() => setOpen(true)}>Open it</button><button>Other page button</button>
    <Modal open={open} onClose={() => setOpen(false)} title="Edit thing" footer={<button onClick={() => setOpen(false)}>Save</button>}><input aria-label="Name" /></Modal></>)
}

describe('dialog keyboard accessibility', () => {
  it('moves focus into the dialog, keeps Tab inside it, closes on Escape, and returns focus to the opener', async () => {
    const user = userEvent.setup(); render(<Harness />)
    const opener = screen.getByRole('button', { name: 'Open it' }); await user.click(opener)
    const dialog = screen.getByRole('dialog'); expect(dialog.contains(document.activeElement)).toBe(true)
    expect(screen.getByLabelText('Name')).toHaveFocus()
    // Tab through everything inside, many times: focus must never reach the page behind the dialog
    for (let i = 0; i < 8; i++) { await user.tab(); expect(dialog.contains(document.activeElement)).toBe(true) }
    for (let i = 0; i < 8; i++) { await user.tab({ shift: true }); expect(dialog.contains(document.activeElement)).toBe(true) }
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull(); expect(opener).toHaveFocus()
  })
  it('confirm dialogs are labelled and focus their first control', async () => {
    render(<ConfirmDialog open onClose={() => {}} onConfirm={() => {}} title="Deactivate Clothing?" confirmLabel="Deactivate" />)
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Clothing?' }); expect(dialog.contains(document.activeElement)).toBe(true)
  })
})

// Regression: a parent re-rendering while a dialog is open (e.g. data arriving) must not steal focus or lose the opener.
function Rerendering() {
  const [open, setOpen] = useState(false)
  const [n, setN] = useState(0)
  return (<><button onClick={() => setOpen(true)}>Open it</button><button onClick={() => setN((v) => v + 1)}>Cause re-render ({n})</button>
    <Modal open={open} onClose={() => setOpen(false)} title="Two fields" footer={<button onClick={() => setOpen(false)}>Done</button>}>
      <input aria-label="First" /><input aria-label="Second" /></Modal></>)
}
describe('dialogs survive the page re-rendering behind them', () => {
  it('keeps focus in the field being typed in, and still returns focus to the opener at the end', async () => {
    const user = userEvent.setup(); render(<Rerendering />)
    const opener = screen.getByRole('button', { name: 'Open it' }); await user.click(opener)
    const second = screen.getByLabelText('Second'); await user.click(second); await user.type(second, 'abc')
    // the parent re-renders (as it does when a query finishes) — fire it without moving focus out of the dialog
    const { act } = await import('@testing-library/react')
    act(() => { screen.getByRole('button', { name: /cause re-render/i }).dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(screen.getByRole('button', { name: /cause re-render \(1\)/i })).toBeTruthy()
    expect(second).toHaveFocus(); expect(second).toHaveValue('abc')
    await user.keyboard('{Escape}'); expect(opener).toHaveFocus()
  })
})

// Regression (found in a real browser): most dialogs use autoFocus on their first field, which React applies
// BEFORE effects run — the dialog must still remember which button opened it.
function AutoFocused() {
  const [open, setOpen] = useState(false)
  return (<><button onClick={() => setOpen(true)}>Add thing</button>
    <Modal open={open} onClose={() => setOpen(false)} title="Add"><input aria-label="Name" autoFocus /></Modal></>)
}
describe('dialogs whose first field uses autoFocus', () => {
  it('still return focus to the button that opened them (mouse and keyboard)', async () => {
    const user = userEvent.setup(); render(<AutoFocused />)
    const opener = screen.getByRole('button', { name: 'Add thing' })
    await user.click(opener); expect(screen.getByLabelText('Name')).toHaveFocus()
    await user.keyboard('{Escape}'); expect(opener).toHaveFocus()
    opener.focus(); await user.keyboard('{Enter}'); expect(screen.getByLabelText('Name')).toHaveFocus()
    await user.keyboard('{Escape}'); expect(opener).toHaveFocus()
  })
})
