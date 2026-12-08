// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { createHandler } from '../../supabase/functions/staff-admin/handler.ts'

const ORG = '11111111-1111-4111-8111-111111111111'
const USER = '22222222-2222-4222-8222-222222222222'
const ME = '33333333-3333-4333-8333-333333333333'

// Pretend Supabase: records what the function does with the secret key.
function setup({ token = true, isAdmin = true, targetRole = 'staff', inviteError = null, profileError = null, banError = null, orgExists = true } = {}) {
  const log = { invites: [], updates: [], deleted: [], rpc: [], bans: [] }
  const query = (table) => {
    const q = { _f: {}, select: () => q, eq: (k, v) => { q._f[k] = v; return q },
      maybeSingle: async () => table === 'organizations' ? { data: orgExists ? { id: ORG } : null } : table === 'user_roles' ? { data: targetRole ? { role: targetRole } : null } : { data: null },
      update: (vals) => ({ eq: async (k, v) => { log.updates.push({ table, vals, k, v }); return { error: table === 'profiles' && profileError && vals.full_name ? profileError : null } } }) }
    return q
  }
  const caller = {
    auth: { getUser: async () => token ? { data: { user: { id: ME } }, error: null } : { data: { user: null }, error: { message: 'bad jwt' } } },
    rpc: async (name, args) => { log.rpc.push([name, args]); return name === 'is_super_admin' ? { data: isAdmin, error: null } : { data: null, error: null } },
  }
  const admin = {
    from: query,
    auth: { admin: {
      inviteUserByEmail: async (email, opts) => { log.invites.push({ email, opts }); return inviteError ? { data: null, error: inviteError } : { data: { user: { id: USER } }, error: null } },
      deleteUser: async (id) => { log.deleted.push(id); return { error: null } },
      updateUserById: async (id, vals) => { log.bans.push({ id, vals }); return { error: banError } },
    } },
  }
  const createClient = (url, key) => (key === 'SERVICE' ? admin : caller)
  const handler = createHandler({ env: { supabaseUrl: 'u', anonKey: 'ANON', serviceKey: 'SERVICE', siteUrl: 'https://app.example' }, createClient })
  const call = (body, headers = token ? { Authorization: 'Bearer x' } : {}, method = 'POST') =>
    handler(new Request('https://f.test/staff-admin', { method, headers: { 'Content-Type': 'application/json', ...headers }, body: method === 'POST' ? JSON.stringify(body) : undefined }))
  return { call, log }
}
const good = { action: 'create', email: 'New.Person@Example.com', full_name: 'New Person', role: 'staff', organization_id: ORG }

describe('staff-admin: who may call it', () => {
  it('answers browser pre-flight (CORS) requests', async () => {
    const { call } = setup(); const r = await call(null, {}, 'OPTIONS')
    expect(r.status).toBe(204); expect(r.headers.get('Access-Control-Allow-Headers')).toMatch(/authorization/)
  })
  it('rejects a request with no sign-in', async () => {
    const { call, log } = setup({ token: false }); const r = await call(good, {})
    expect(r.status).toBe(401); expect(log.invites).toHaveLength(0)
  })
  it('rejects an invalid session', async () => {
    const { call } = setup({ token: false }); expect((await call(good, { Authorization: 'Bearer forged' })).status).toBe(401)
  })
  it('rejects a signed-in person who is NOT a Super Admin, and does nothing', async () => {
    const { call, log } = setup({ isAdmin: false }); const r = await call(good)
    expect(r.status).toBe(403); expect(log.invites).toHaveLength(0); expect(log.updates).toHaveLength(0)
  })
  it('only allows POST', async () => { const { call } = setup(); expect((await call(null, { Authorization: 'x' }, 'GET')).status).toBe(405) })
})

describe('staff-admin: create', () => {
  it('invites the user, sets role + organization, and logs it as the caller', async () => {
    const { call, log } = setup(); const r = await call(good)
    expect(r.status).toBe(200); expect((await r.json()).user_id).toBe(USER)
    expect(log.invites[0].email).toBe('new.person@example.com')
    expect(log.invites[0].opts.redirectTo).toBe('https://app.example/reset-password')
    expect(log.updates).toContainEqual({ table: 'profiles', vals: { full_name: 'New Person', organization_id: ORG }, k: 'id', v: USER })
    expect(log.updates).toContainEqual({ table: 'user_roles', vals: { role: 'staff', assigned_by: ME }, k: 'user_id', v: USER })
    expect(log.rpc.some(([n, a]) => n === 'log_activity' && /Invited staff member New Person/.test(a.p_action))).toBe(true)
  })
  it('NEVER allows creating a Super Admin', async () => {
    const { call, log } = setup(); const r = await call({ ...good, role: 'super_admin' })
    expect(r.status).toBe(400); expect(log.invites).toHaveLength(0)
  })
  it('validates email, name, role and organization', async () => {
    const { call, log } = setup()
    expect((await call({ ...good, email: 'nope' })).status).toBe(400)
    expect((await call({ ...good, full_name: ' ' })).status).toBe(400)
    expect((await call({ ...good, role: 'owner' })).status).toBe(400)
    expect((await call({ ...good, organization_id: 'not-a-uuid' })).status).toBe(400)
    expect(log.invites).toHaveLength(0)
  })
  it('rejects an organization that does not exist or is inactive', async () => {
    const { call, log } = setup({ orgExists: false }); expect((await call(good)).status).toBe(400); expect(log.invites).toHaveLength(0)
  })
  it('reports an existing email clearly', async () => {
    const { call } = setup({ inviteError: { message: 'A user with this email address has already been registered' } })
    const r = await call(good); expect(r.status).toBe(409); expect((await r.json()).error).toMatch(/already exists/)
  })
  it('does not leak internal error text', async () => {
    const { call } = setup({ inviteError: { message: 'smtp password=hunter2 failed' } })
    const r = await call(good); expect(JSON.stringify(await r.json())).not.toMatch(/hunter2/)
  })
  it('deletes the half-created account if saving the role fails', async () => {
    const { call, log } = setup({ profileError: { message: 'db down' } }); const r = await call(good)
    expect(r.status).toBe(500); expect(log.deleted).toEqual([USER])
  })
})

describe('staff-admin: set_active', () => {
  it('deactivates: updates the profile and blocks sign-in', async () => {
    const { call, log } = setup(); const r = await call({ action: 'set_active', user_id: USER, active: false })
    expect(r.status).toBe(200)
    expect(log.updates).toContainEqual({ table: 'profiles', vals: { is_active: false }, k: 'id', v: USER })
    expect(log.bans[0]).toEqual({ id: USER, vals: { ban_duration: '876000h' } })
    expect(log.rpc.find(([n]) => n === 'log_activity')[1].p_status).toBe('warning')
  })
  it('reactivates by lifting the ban', async () => {
    const { call, log } = setup(); await call({ action: 'set_active', user_id: USER, active: true })
    expect(log.bans[0].vals.ban_duration).toBe('none')
  })
  it('refuses to deactivate yourself', async () => {
    const { call, log } = setup(); expect((await call({ action: 'set_active', user_id: ME, active: false })).status).toBe(400); expect(log.bans).toHaveLength(0)
  })
  it('refuses to deactivate a Super Admin', async () => {
    const { call, log } = setup({ targetRole: 'super_admin' }); expect((await call({ action: 'set_active', user_id: USER, active: false })).status).toBe(403); expect(log.bans).toHaveLength(0)
  })
  it('404s for an unknown user and 400s for bad input', async () => {
    expect((await setup({ targetRole: null }).call({ action: 'set_active', user_id: USER, active: false })).status).toBe(404)
    expect((await setup().call({ action: 'set_active', user_id: 'x', active: false })).status).toBe(400)
    expect((await setup().call({ action: 'set_active', user_id: USER, active: 'no' })).status).toBe(400)
  })
  it('undoes the profile change if blocking sign-in fails', async () => {
    const { call, log } = setup({ banError: { message: 'x' } }); const r = await call({ action: 'set_active', user_id: USER, active: false })
    expect(r.status).toBe(500)
    expect(log.updates.at(-1)).toEqual({ table: 'profiles', vals: { is_active: true }, k: 'id', v: USER })
  })
  it('rejects unknown actions', async () => { expect((await setup().call({ action: 'delete_everything' })).status).toBe(400) })
})
