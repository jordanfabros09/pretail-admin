import { org1Api } from './org1Api'
import { org2Api } from './org2Api'

const yearStart = () => `${new Date().getFullYear()}-01-01`
const today = () => new Date().toISOString().slice(0, 10)

/** The calls an organization's Overview tab needs. Shared by the page and by hover-prefetch so the keys match. */
export const overviewCalls = () => [
  ['overview', {}],
  ['dashboard-transactions', { from: yearStart(), to: today() }],
  ['inventory', { page: 1, limit: 100 }],
  ['transactions', { page: 1, limit: 50 }],
]

/** Warm the cache for an organization before the person clicks into it. */
export function prefetchOrganization(org) {
  const api = org?.source === 'organization_1' ? org1Api : org?.source === 'organization_2' ? org2Api : null
  if (!api) return
  for (const [resource, params] of overviewCalls()) api.prefetch(resource, params)
}
