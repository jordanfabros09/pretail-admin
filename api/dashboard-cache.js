import { createClient } from '@supabase/supabase-js';
import { cachedAuthorize } from './_lib/serverCache.js';

const CLIENT_OPTIONS = { auth: { persistSession: false, autoRefreshToken: false } };
const CACHE_TABLE = 'super_admin_dashboard_cache';
const MAX_KEY_LENGTH = 240;
const MAX_PAYLOAD_BYTES = 500_000;
let sharedClient;

const send = (res, status, body) => res.status(status).json(body);

function client() {
  if (sharedClient) return sharedClient;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const error = new Error('Central Super Admin server Supabase credentials are not configured.');
    error.status = 503;
    throw error;
  }
  sharedClient = createClient(url, key, CLIENT_OPTIONS);
  return sharedClient;
}

function tokenFrom(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}

async function verifySuperAdmin(token, db) {
  if (!token) return false;
  const { data: { user }, error } = await db.auth.getUser(token);
  if (error || !user) return false;
  const [profile, role] = await Promise.all([
    db.from('profiles').select('id,is_active').eq('id', user.id).maybeSingle(),
    db.from('user_roles').select('role').eq('user_id', user.id).maybeSingle(),
  ]);
  return !profile.error && !role.error && profile.data?.is_active === true && role.data?.role === 'super_admin';
}

function validKey(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= MAX_KEY_LENGTH
    && /^[a-zA-Z0-9:_-]+$/.test(value);
}

function missingTable(error) {
  const message = String(error?.message || '').toLowerCase();
  return error?.code === '42P01' || error?.code === 'PGRST205' || message.includes(CACHE_TABLE);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Vary', 'Authorization');
  if (!['GET', 'POST'].includes(req.method)) return send(res, 405, { error: 'Method not allowed' });

  try {
    const db = client();
    const token = tokenFrom(req);
    const authorized = await cachedAuthorize(token, 60_000, () => verifySuperAdmin(token, db));
    if (!authorized) return send(res, 403, { error: 'Super Admin access is required.' });

    if (req.method === 'GET') {
      const key = String(req.query?.key || '');
      if (!validKey(key)) return send(res, 400, { error: 'A valid dashboard cache key is required.' });
      const { data, error } = await db.from(CACHE_TABLE)
        .select('cache_key,payload,refreshed_at')
        .eq('cache_key', key)
        .maybeSingle();
      if (error) {
        if (missingTable(error)) return send(res, 200, { available: false, payload: null, cacheSetupRequired: true });
        throw error;
      }
      if (!data) return send(res, 200, { available: true, payload: null, stale: true });
      const ageMs = Math.max(0, Date.now() - new Date(data.refreshed_at).getTime());
      return send(res, 200, {
        available: true,
        payload: data.payload,
        refreshedAt: data.refreshed_at,
        stale: !Number.isFinite(ageMs) || ageMs >= 60_000,
      });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (!validKey(body.key)) return send(res, 400, { error: 'A valid dashboard cache key is required.' });
    if (!body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload)) {
      return send(res, 400, { error: 'A dashboard payload object is required.' });
    }
    const encoded = JSON.stringify(body.payload);
    if (encoded.length > MAX_PAYLOAD_BYTES) return send(res, 413, { error: 'Dashboard cache payload is too large.' });
    const refreshedAt = new Date().toISOString();
    const { error } = await db.from(CACHE_TABLE).upsert({
      cache_key: body.key,
      payload: body.payload,
      refreshed_at: refreshedAt,
      updated_at: refreshedAt,
    }, { onConflict: 'cache_key' });
    if (error) {
      if (missingTable(error)) return send(res, 503, { error: 'Dashboard cache table is missing. Run the supplied Super Admin cache migration.' });
      throw error;
    }
    return send(res, 200, { saved: true, refreshedAt });
  } catch (error) {
    console.error('Super Admin dashboard cache error:', error);
    return send(res, error?.status || 500, { error: error?.message || 'Unable to access the dashboard cache.' });
  }
}
