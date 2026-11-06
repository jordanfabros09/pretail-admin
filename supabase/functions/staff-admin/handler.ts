// =====================================================================
// staff-admin: the ONLY place the secret (service role) key is used.
// It runs on Supabase's servers, never in the browser.
//
// Every request is checked first:
//   1. the caller must be signed in (valid JWT), and
//   2. the DATABASE must say they are an active Super Admin (is_super_admin(), which also enforces 2FA).
//
// Actions
//   create     { email, full_name, role: 'org_manager'|'staff', organization_id?: uuid|null }
//   set_active { user_id: uuid, active: boolean }
// =====================================================================

export interface Deps {
  env: { supabaseUrl: string; anonKey: string; serviceKey: string; siteUrl: string }
  // deno-lint-ignore no-explicit-any
  createClient: (url: string, key: string, options?: any) => any
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ROLES = ['org_manager', 'staff']

export function createHandler(deps: Deps) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
    if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })

    // ---- 1. Who is calling? ----
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json(401, { error: 'Please sign in first.' })
    const caller = deps.createClient(deps.env.supabaseUrl, deps.env.anonKey, {
      global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: who, error: whoErr } = await caller.auth.getUser()
    if (whoErr || !who?.user) return json(401, { error: 'Your session is not valid. Please sign in again.' })

    // ---- 2. Is the caller an active Super Admin (decided by the database)? ----
    const { data: isAdmin, error: adminErr } = await caller.rpc('is_super_admin')
    if (adminErr || isAdmin !== true) return json(403, { error: 'Only a Super Admin can do this.' })
    const callerId: string = who.user.id

    // ---- 3. Read the request ----
    let body: Record<string, unknown>
    try { body = await req.json() } catch { return json(400, { error: 'Invalid request.' }) }

    const admin = deps.createClient(deps.env.supabaseUrl, deps.env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const audit = (action: string, status = 'success', details: Record<string, unknown> = {}) =>
      caller.rpc('log_activity', { p_action: action, p_module: 'Users & Staff', p_org: null, p_details: details, p_status: status }).then(() => {}, () => {})

    // ------------------------------------------------------------------ create
    if (body.action === 'create') {
      const email = String(body.email ?? '').trim().toLowerCase()
      const fullName = String(body.full_name ?? '').trim()
      const role = String(body.role ?? '')
      const orgId = body.organization_id ? String(body.organization_id) : null

      if (!EMAIL.test(email) || email.length > 254) return json(400, { error: 'Enter a valid email address.' })
      if (fullName.length < 2 || fullName.length > 100) return json(400, { error: 'Enter the person’s full name.' })
      if (!ROLES.includes(role)) return json(400, { error: 'Role must be Organization Manager or Staff.' })   // never super_admin
      if (orgId) {
        if (!UUID.test(orgId)) return json(400, { error: 'Invalid organization.' })
        const { data: org } = await admin.from('organizations').select('id').eq('id', orgId).eq('is_active', true).maybeSingle()
        if (!org) return json(400, { error: 'That organization doesn’t exist or is inactive.' })
      }

      const { data: invited, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { full_name: fullName }, redirectTo: `${deps.env.siteUrl}/reset-password`,
      })
      if (inviteErr || !invited?.user) {
        const exists = /already|registered|exists/i.test(inviteErr?.message ?? '')
        return json(exists ? 409 : 400, { error: exists ? 'A user with that email already exists.' : 'Couldn’t send the invitation. Please try again.' })
      }
      const newId: string = invited.user.id

      // The database already created a profile + "staff" role for this user; now set the real role/organization.
      const p = await admin.from('profiles').update({ full_name: fullName, organization_id: orgId }).eq('id', newId)
      const r = await admin.from('user_roles').update({ role, assigned_by: callerId }).eq('user_id', newId)
      if (p.error || r.error) {
        await admin.auth.admin.deleteUser(newId)                    // don't leave a half-created account behind
        return json(500, { error: 'Couldn’t finish creating the account. Nothing was saved.' })
      }
      await audit(`Invited staff member ${fullName}`, 'success', { email, role, organization_id: orgId })
      return json(200, { ok: true, user_id: newId })
    }

    // -------------------------------------------------------------- set_active
    if (body.action === 'set_active') {
      const userId = String(body.user_id ?? '')
      const active = body.active === true
      if (!UUID.test(userId) || typeof body.active !== 'boolean') return json(400, { error: 'Invalid request.' })
      if (userId === callerId) return json(400, { error: 'You can’t deactivate your own account.' })

      const { data: target } = await admin.from('user_roles').select('role').eq('user_id', userId).maybeSingle()
      if (!target) return json(404, { error: 'User not found.' })
      if (target.role === 'super_admin') return json(403, { error: 'A Super Admin account can’t be deactivated here.' })

      const upd = await admin.from('profiles').update({ is_active: active }).eq('id', userId)
      if (upd.error) return json(500, { error: 'Couldn’t update the account.' })
      // "Ban" stops the person from signing in or refreshing their session.
      const ban = await admin.auth.admin.updateUserById(userId, { ban_duration: active ? 'none' : '876000h' })
      if (ban.error) {
        await admin.from('profiles').update({ is_active: !active }).eq('id', userId)   // undo
        return json(500, { error: 'Couldn’t update the sign-in access. Nothing was changed.' })
      }
      await audit(active ? 'Reactivated staff account' : 'Deactivated staff account', active ? 'success' : 'warning', { user_id: userId })
      return json(200, { ok: true })
    }

    return json(400, { error: 'Unknown action.' })
  }
}
