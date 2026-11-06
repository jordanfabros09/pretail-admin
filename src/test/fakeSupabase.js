// A tiny pretend Supabase used by the tests, so no real project or network is needed.
export function createFakeSupabase() {
  const state = {
    session: null,
    users: {},            // email -> { id, password, profile, role, factor }
    aal: { currentLevel: 'aal1', nextLevel: 'aal1' },
    listeners: new Set(),
    calls: [],
  }
  const emit = (event) => state.listeners.forEach((fn) => fn(event, state.session))
  const current = () => Object.values(state.users).find((u) => u.id === state.session?.user.id)

  const builder = (table) => {
    const filters = {}
    const b = {
      select: () => b, order: () => b, limit: () => b, in: () => b, gte: () => b, lt: () => b, neq: () => b, is: () => b, or: () => b, range: () => b,
      eq: (k, v) => { filters[k] = v; return b },
      maybeSingle: async () => {
        const u = current()
        if (table === 'profiles') return { data: u ? { id: u.id, email: u.email, full_name: 'Test User', is_active: u.active !== false, staff_code: 'STF-0001', created_at: '2026-01-01' } : null, error: null }
        if (table === 'user_roles') return { data: u ? { role: u.role } : null, error: null }
        return { data: null, error: null }
      },
      then: (res) => res({ data: [], error: null }),
    }
    return b
  }

  const fake = {
    state,
    from: builder,
    rpc: async (name) => { state.calls.push(name); return { data: null, error: null } },
    storage: { from: () => ({}) },
    auth: {
      getSession: async () => ({ data: { session: state.session } }),
      onAuthStateChange: (fn) => { state.listeners.add(fn); return { data: { subscription: { unsubscribe: () => state.listeners.delete(fn) } } } },
      signInWithPassword: async ({ email, password }) => {
        const u = state.users[email]
        if (!u || u.password !== password) return { error: { message: 'Invalid login credentials', status: 400 } }
        state.session = { user: { id: u.id, email } }
        state.aal = u.factor ? { currentLevel: 'aal1', nextLevel: 'aal2' } : { currentLevel: 'aal1', nextLevel: 'aal1' }
        emit('SIGNED_IN')
        return { data: { session: state.session }, error: null }
      },
      signOut: async () => { state.session = null; state.aal = { currentLevel: 'aal1', nextLevel: 'aal1' }; emit('SIGNED_OUT'); return { error: null } },
      getUser: async () => ({ data: { user: state.session?.user ?? null } }),
      resetPasswordForEmail: async () => ({ error: null }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ data: state.aal }),
        listFactors: async () => ({ data: { totp: current()?.factor ? [{ id: 'f1' }] : [], all: [] } }),
        challengeAndVerify: async ({ code }) => {
          if (code !== '123456') return { error: { message: 'Invalid TOTP code' } }
          state.aal = { currentLevel: 'aal2', nextLevel: 'aal2' }
          return { error: null }
        },
      },
    },
  }
  return fake
}
