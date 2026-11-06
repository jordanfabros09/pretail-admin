import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi } from 'vitest'

vi.mock('../lib/supabaseClient', () => ({ isSupabaseConfigured: false, setRemember: () => {}, supabase: null }))

import App from '../App'
import { AuthProvider } from '../context/AuthContext'
import { ToastProvider } from '../components/ui/Toast'

describe('without a .env file', () => {
  it('never opens the app: shows the setup notice and disables sign-in', async () => {
    render(<MemoryRouter initialEntries={['/dashboard']}><ToastProvider><AuthProvider><App /></AuthProvider></ToastProvider></MemoryRouter>)
    expect(await screen.findByText(/supabase isn’t connected/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /login securely/i })).toBeDisabled()
    expect(screen.queryByRole('heading', { name: /good (morning|afternoon|evening)/i })).not.toBeInTheDocument()
  })
})
