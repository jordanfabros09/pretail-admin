import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import { cachedGet, clearApiCache, makeKey, peekCache, setApiCacheOwner } from '../lib/apiCache'
import useQuery from '../hooks/useQuery'
import { allRowsParallel, cached, cachedAuthorize } from '../../api/_lib/serverCache.js'

beforeEach(() => { clearApiCache(); setApiCacheOwner(null); setApiCacheOwner('user-1') })

describe('client apiCache', () => {
  it('serves a fresh answer without calling the network again', async () => {
    const fetcher = vi.fn().mockResolvedValue({ n: 1 })
    const key = makeKey('org1', 'overview', {})
    await cachedGet(key, fetcher)
    await cachedGet(key, fetcher)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(peekCache(key)).toEqual({ n: 1 })
  })

  it('shares one request between simultaneous identical calls', async () => {
    const fetcher = vi.fn().mockResolvedValue('x')
    const key = makeKey('a', 'b')
    await Promise.all([cachedGet(key, fetcher), cachedGet(key, fetcher), cachedGet(key, fetcher)])
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('does not cache failures', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce('ok')
    const key = makeKey('fail')
    await expect(cachedGet(key, fetcher)).rejects.toThrow('boom')
    await expect(cachedGet(key, fetcher)).resolves.toBe('ok')
  })

  it('refuses to cache partial answers when cacheIf says so', async () => {
    const fetcher = vi.fn().mockResolvedValue({ warnings: ['down'] })
    const key = makeKey('partial')
    await cachedGet(key, fetcher, { cacheIf: (d) => !d.warnings.length })
    expect(peekCache(key)).toBeUndefined()
  })

  it('never leaks one user’s data to another', async () => {
    const key = makeKey('secret')
    await cachedGet(key, async () => 'user-1-data')
    setApiCacheOwner('user-2')
    expect(peekCache(key)).toBeUndefined()
    setApiCacheOwner(null)
    expect(peekCache(key)).toBeUndefined()
  })

  it('key ignores empty params and parameter order', () => {
    expect(makeKey('o', 'r', { b: 2, a: 1, c: '' })).toBe(makeKey('o', 'r', { a: 1, b: 2 }))
  })
})

describe('useQuery with peek', () => {
  it('paints cached data immediately and refreshes in the background', async () => {
    const loader = vi.fn().mockResolvedValue('new')
    const { result } = renderHook(() => useQuery(loader, [], { peek: () => 'cached' }))
    expect(result.current.data).toBe('cached')
    expect(result.current.loading).toBe(false)
    await waitFor(() => expect(result.current.data).toBe('new'))
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('keeps cached data on screen if the background refresh fails', async () => {
    const loader = vi.fn().mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => useQuery(loader, [], { peek: () => 'cached' }))
    await act(async () => { await Promise.resolve() })
    expect(result.current.data).toBe('cached')
    expect(result.current.error).toBeNull()
  })

  it('behaves exactly as before without peek, and skips the loader when disabled', async () => {
    const loader = vi.fn().mockResolvedValue(5)
    const { result } = renderHook(() => useQuery(loader, []))
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.data).toBe(5))
    const off = vi.fn()
    const disabled = renderHook(() => useQuery(off, [], { enabled: false }))
    expect(disabled.result.current).toMatchObject({ data: null, loading: false })
    expect(off).not.toHaveBeenCalled()
  })
})

describe('server cache helpers', () => {
  it('runs a loader once for parallel callers and drops failures', async () => {
    const load = vi.fn().mockResolvedValue(1)
    await Promise.all([cached('k1', 1000, load), cached('k1', 1000, load)])
    expect(load).toHaveBeenCalledTimes(1)
    const bad = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(2)
    await expect(cached('k2', 1000, bad)).rejects.toThrow()
    await expect(cached('k2', 1000, bad)).resolves.toBe(2)
  })

  it('only caches successful admin checks, and never past token expiry', async () => {
    const mk = (expSec) => `h.${Buffer.from(JSON.stringify({ exp: expSec })).toString('base64url')}.s`
    const check = vi.fn().mockResolvedValue(true)
    const token = mk(Math.floor(Date.now() / 1000) + 3600)
    await cachedAuthorize(token, 60000, check); await cachedAuthorize(token, 60000, check)
    expect(check).toHaveBeenCalledTimes(1)
    const denied = vi.fn().mockResolvedValue(false)
    await cachedAuthorize('t2', 60000, denied); await cachedAuthorize('t2', 60000, denied)
    expect(denied).toHaveBeenCalledTimes(2)
    const expired = vi.fn().mockResolvedValue(true)
    const old = mk(Math.floor(Date.now() / 1000) - 10)
    await cachedAuthorize(old, 60000, expired); await cachedAuthorize(old, 60000, expired)
    expect(expired).toHaveBeenCalledTimes(2)
  })

  it('fetches pages in parallel and returns every row in order', async () => {
    const total = 2500
    const fetchPage = vi.fn(async (start, end) => Array.from({ length: Math.max(0, Math.min(end + 1, total) - start) }, (_, i) => start + i))
    const rows = await allRowsParallel(fetchPage, 1000, 4)
    expect(rows).toHaveLength(total)
    expect(rows[0]).toBe(0); expect(rows[total - 1]).toBe(total - 1)
    const small = vi.fn(async () => [1, 2, 3])
    await allRowsParallel(small, 1000, 4)
    expect(small).toHaveBeenCalledTimes(1)
  })
})
