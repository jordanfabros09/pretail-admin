import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ fake: null }))
vi.mock('../lib/supabaseClient', async () => {
  const { createFakeSupabase } = await import('./fakeSupabase')
  h.fake = createFakeSupabase()
  return { isSupabaseConfigured: true, setRemember: () => {}, supabase: h.fake }
})

import App from '../App'
import { AuthProvider } from '../context/AuthContext'
import { ToastProvider } from '../components/ui/Toast'

const renderAt = (path) => render(
  <MemoryRouter initialEntries={[path]}><ToastProvider><AuthProvider><App /></AuthProvider></ToastProvider></MemoryRouter>,
)
const login = async (email, password) => {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText(/email address/i), email)
  await user.type(screen.getByLabelText(/^password/i), password)
  await user.click(screen.getByRole('button', { name: /login securely/i }))
  return user
}

beforeEach(() => {
  const s = h.fake.state
  s.session = null; s.aal = { currentLevel: 'aal1', nextLevel: 'aal1' }; s.calls = []
  s.users = {
    'admin@pretail.co': { id: 'u1', email: 'admin@pretail.co', password: 'Correct-Horse-9!', role: 'super_admin' },
    'staff@pretail.co': { id: 'u2', email: 'staff@pretail.co', password: 'Correct-Horse-9!', role: 'staff' },
    'off@pretail.co':   { id: 'u3', email: 'off@pretail.co', password: 'Correct-Horse-9!', role: 'super_admin', active: false },
    'mfa@pretail.co':   { id: 'u4', email: 'mfa@pretail.co', password: 'Correct-Horse-9!', role: 'super_admin', factor: true },
  }
})

describe('route protection', () => {
  it('sends a signed-out visitor from /dashboard to the login page', async () => {
    renderAt('/dashboard')
    expect(await screen.findByRole('heading', { name: /super admin portal/i })).toBeInTheDocument()
  })
  it('protects every private page, including the profile', async () => {
    renderAt('/profile')
    expect(await screen.findByRole('heading', { name: /super admin portal/i })).toBeInTheDocument()
  })
})

describe('login', () => {
  it('validates empty fields before calling the server', async () => {
    renderAt('/login')
    await userEvent.click(await screen.findByRole('button', { name: /login securely/i }))
    expect(await screen.findByText(/enter your email address/i)).toBeInTheDocument()
    expect(screen.getByText(/enter your password/i)).toBeInTheDocument()
  })
  it('shows a friendly error for a wrong password and stays on the login page', async () => {
    renderAt('/login')
    await login('admin@pretail.co', 'wrong-password')
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.')
    expect(screen.getByRole('heading', { name: /super admin portal/i })).toBeInTheDocument()
  })
  it('shows the same error for an unknown email (no account discovery)', async () => {
    renderAt('/login')
    await login('nobody@pretail.co', 'whatever-123')
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.')
  })
  it('signs a Super Admin in, opens the dashboard and records the login', async () => {
    renderAt('/login')
    await login('admin@pretail.co', 'Correct-Horse-9!')
    expect(await screen.findByRole('heading', { name: /good (morning|afternoon|evening)/i })).toBeInTheDocument()
    expect(h.fake.state.calls).toContain('record_login')
  })
  it('refuses a valid account that is not a Super Admin, and signs it out', async () => {
    renderAt('/login')
    await login('staff@pretail.co', 'Correct-Horse-9!')
    expect(await screen.findByRole('alert')).toHaveTextContent(/does not have super admin access/i)
    expect(h.fake.state.session).toBeNull()
  })
  it('refuses a deactivated Super Admin', async () => {
    renderAt('/login')
    await login('off@pretail.co', 'Correct-Horse-9!')
    expect(await screen.findByRole('alert')).toHaveTextContent(/does not have super admin access/i)
    expect(h.fake.state.session).toBeNull()
  })
})

describe('two-factor sign-in', () => {
  it('asks for a code, rejects a wrong one, and accepts the right one', async () => {
    renderAt('/login')
    const user = await login('mfa@pretail.co', 'Correct-Horse-9!')
    expect(await screen.findByRole('heading', { name: /two-factor verification/i })).toBeInTheDocument()
    // password alone must NOT open the app
    expect(screen.queryByRole('heading', { name: /good (morning|afternoon|evening)/i })).not.toBeInTheDocument()

    await user.type(screen.getByLabelText(/authentication code/i), '000000')
    await user.click(screen.getByRole('button', { name: /verify and continue/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/incorrect or has expired/i)

    await user.type(screen.getByLabelText(/authentication code/i), '123456')
    await user.click(screen.getByRole('button', { name: /verify and continue/i }))
    expect(await screen.findByRole('heading', { name: /good (morning|afternoon|evening)/i })).toBeInTheDocument()
  })
})

describe('logout and password reset', () => {
  it('logs out from the sidebar and returns to the login page', async () => {
    renderAt('/login')
    const user = await login('admin@pretail.co', 'Correct-Horse-9!')
    await screen.findByRole('heading', { name: /good (morning|afternoon|evening)/i })
    await user.click(screen.getByRole('button', { name: /^logout$/i }))
    expect(await screen.findByRole('heading', { name: /super admin portal/i })).toBeInTheDocument()
    expect(h.fake.state.session).toBeNull()
  })
  it('gives the same answer for any email on "Forgot password"', async () => {
    renderAt('/login')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /forgot password/i }))
    await user.type(screen.getByLabelText(/email address/i), 'nobody@example.com')
    await user.click(screen.getByRole('button', { name: /send reset link/i }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/if that email belongs to an account/i))
  })
})
