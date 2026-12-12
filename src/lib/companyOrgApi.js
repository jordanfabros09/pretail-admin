import { org1Api } from './org1Api'
import { org2Api } from './org2Api'
import { cachedGet, makeKey, peekCache } from './apiCache'
import { selectAggregatedRows } from './companyRows'

const SOURCES = [
  { key: 'organization_1', api: org1Api },
  { key: 'organization_2', api: org2Api },
]
const PAGE_SIZE = 100
const ORG1_ID = '11111111-1111-4111-8111-111111111111'
const numericFields = [
  'salesAmount', 'grossProfit', 'transactionCount', 'salesLines', 'productsCount', 'customersCount',
  'staffCount', 'inventoryUnits', 'healthyUnits', 'lowStockUnits', 'inventoryValue', 'lowStock',
  'outOfStock', 'purchaseAmount', 'unitsOrdered', 'unitsReceived',
]
const sum = (rows, key) => rows.reduce((total, row) => total + Number(row?.[key] || 0), 0)

async function sourceOrganizations(source) {
  const response = await source.api('organizations')
  return Array.isArray(response?.data) ? response.data.map((item) => ({ ...item, source: source.key })) : []
}

async function chooseSources(organizationId) {
  if (!organizationId || organizationId === 'all') return SOURCES
  if (organizationId === ORG1_ID) return [SOURCES[0]]
  const clothing = await sourceOrganizations(SOURCES[1])
  if (clothing.some((item) => item.id === organizationId)) return [SOURCES[1]]
  const electronics = await sourceOrganizations(SOURCES[0])
  if (electronics.some((item) => item.id === organizationId)) return [SOURCES[0]]
  throw new Error('The selected organization does not have a connected operational data source.')
}

async function loadSourceRows(source, resource, params) {
  const filters = { ...params }
  delete filters.page
  delete filters.limit
  delete filters.organizationId
  const tag = (rows) => rows.map((row) => ({ ...row, source: source.key }))
  const first = await source.api(resource, { ...filters, page: 1, limit: PAGE_SIZE })
  if (Array.isArray(first)) return tag(first)
  const firstBatch = Array.isArray(first?.data) ? first.data : []
  const expectedCount = Number(first?.count ?? firstBatch.length)
  const all = tag(firstBatch)
  if (firstBatch.length < PAGE_SIZE || all.length >= expectedCount) return all
  // The first page told us the total, so every remaining page can be requested at once.
  const pages = Math.ceil(expectedCount / PAGE_SIZE)
  if (pages > 1000) throw new Error(`${resource} returned too many pages; narrow the query.`)
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => source.api(resource, { ...filters, page: i + 2, limit: PAGE_SIZE })))
  for (const response of rest) all.push(...tag(Array.isArray(response?.data) ? response.data : []))
  return all
}

function mergeSummary(responses) {
  const summaries = responses.map((r) => r?.summary).filter(Boolean)
  if (!summaries.length) return undefined
  const keys = new Set(summaries.flatMap((s) => Object.keys(s)))
  const output = {}
  for (const key of keys) {
    const values = summaries.map((s) => s[key])
    if (values.every((v) => typeof v === 'number')) output[key] = values.reduce((a, b) => a + b, 0)
    else if (values.some(Array.isArray)) output[key] = [...new Set(values.flatMap((v) => Array.isArray(v) ? v : []))].sort()
    else output[key] = values[0]
  }
  return output
}

function sortRows(resource, rows) {
  const dateField = resource === 'transactions' || resource === 'dashboard-transactions' ? 'transaction_date'
    : resource === 'customers' ? 'last_txn_at'
      : resource === 'activity' || resource === 'audit-logs' ? 'created_at'
        : resource === 'suppliers' ? 'supplier_name' : 'created_at'
  return [...rows].sort((a, b) => {
    if (dateField === 'supplier_name') return String(a[dateField] || '').localeCompare(String(b[dateField] || ''))
    return String(b[dateField] || '').localeCompare(String(a[dateField] || ''))
  })
}

async function loadAll(source, resource, params) {
  const rows = await loadSourceRows(source, resource, params)
  return rows.map((row) => ({
    ...row,
    organization_id: row.organization_id || row.org_id || (source.key === 'organization_1' ? ORG1_ID : row.organization_id),
  }))
}

async function collect(resource, params, sources) {
  const settled = await Promise.allSettled(sources.map((source) => loadAll(source, resource, params)))
  const rows = []
  const warnings = []
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') rows.push(...result.value)
    else warnings.push(`${sources[index].key}: ${result.reason?.message || 'Connection failed'}`)
  })
  if (rows.length === 0 && warnings.length) throw new Error(warnings.join(' · '))
  return { rows: sortRows(resource, rows), warnings }
}

function aggregateOverview(items) {
  if (!items.length) return null
  const output = {
    organizationId: null,
    organizationName: items.length === 1 ? items[0].organizationName : 'All connected organizations',
    currency: 'PHP',
  }
  for (const field of numericFields) output[field] = sum(items, field)
  const top = new Map()
  for (const item of items) {
    for (const product of item.topProducts || []) {
      const key = `${item.organizationId || ''}:${product.product_key || product.product_name}`
      const current = top.get(key) || { ...product, organization_id: item.organizationId, organization_name: item.organizationName }
      current.units = Number(current.units || 0) + Number(product.units || 0)
      current.revenue = Number(current.revenue || 0) + Number(product.revenue || 0)
      top.set(key, current)
    }
  }
  output.topProducts = [...top.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10)
  output.sourceCount = items.length
  return output
}

function aggregateReports(items) {
  const output = {
    organization_id: null,
    products_count: sum(items, 'products_count'),
    sales: {
      amount: sum(items.map((r) => r.sales || {}), 'amount'),
      cost: sum(items.map((r) => r.sales || {}), 'cost'),
      profit: sum(items.map((r) => r.sales || {}), 'profit'),
      transactions: sum(items.map((r) => r.sales || {}), 'transactions'),
      units: sum(items.map((r) => r.sales || {}), 'units'),
      profit_is_estimate: items.some((r) => r.sales?.profit_is_estimate),
    },
    inventory: {},
    purchases: {},
  }
  for (const key of ['units', 'value', 'healthy_units', 'low_stock_units', 'low_stock', 'out_of_stock']) output.inventory[key] = sum(items.map((r) => r.inventory || {}), key)
  for (const key of ['amount', 'ordered', 'received']) output.purchases[key] = sum(items.map((r) => r.purchases || {}), key)
  return output
}

async function loadObjectSources(resource, params, sources) {
  const settled = await Promise.allSettled(sources.map((source) => source.api(resource, params)))
  const values = []
  const warnings = []
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled' && result.value) values.push({ value: result.value, source: sources[index] })
    else if (result.status === 'rejected') warnings.push(`${sources[index].key}: ${result.reason?.message || 'Connection failed'}`)
  })
  if (!values.length && warnings.length) throw new Error(warnings.join(' · '))
  return { values, warnings }
}

async function companyOrganizations() {
  const settled = await Promise.allSettled(SOURCES.map((source) => sourceOrganizations(source)))
  const data = []
  const warnings = []
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') data.push(...result.value)
    else warnings.push(`${SOURCES[index].key}: ${result.reason?.message || 'Connection failed'}`)
  })
  return { count: data.length, data, warnings }
}

async function loadCompanyOrg(resource, params = {}) {
  if (resource === 'organizations') return companyOrganizations()
  let sources = await chooseSources(params.organizationId)
  // The current Electronics API does not expose audit events. Do not turn that known
  // non-capability into a false connection failure for the Clothing activity feed.
  if (resource === 'activity' || resource === 'audit-logs' || resource === 'purchases' || resource === 'purchase-orders') {
    sources = sources.filter((source) => source.key === 'organization_2')
    if (!sources.length) return { count: 0, data: [], warnings: [`${resource} is not exposed by this organization source.`] }
  }

  if (resource === 'overview' || resource === 'reports' || resource === 'summary' || resource === 'transaction-kpis' || resource === 'customer-kpis' || resource === 'organization-performance') {
    const apiResource = resource === 'summary' ? 'summary' : resource
    if (resource === 'organization-performance') {
      const settled = await Promise.allSettled(sources.map(async (source) => {
        const [overview, kpis] = await Promise.all([
          source.api('overview'),
          source.api('transaction-kpis', { from: params.from, to: params.to }),
        ])
        return {
          organization_id: overview.organizationId,
          organization_name: overview.organizationName,
          product_count: Number(overview.productsCount || 0),
          inventory_units: Number(overview.inventoryUnits || 0),
          healthy_units: Number(overview.healthyUnits || 0),
          low_stock_units: Number(overview.lowStockUnits || 0),
          low_stock_products: Number(overview.lowStock || 0),
          out_of_stock_products: Number(overview.outOfStock || 0),
          net_sales: Number(kpis.completed_amount || 0),
          txn_count: Number(kpis.completed_count || 0),
        }
      }))
      const rows = settled.filter((r) => r.status === 'fulfilled').map((r) => r.value)
      const errors = settled.filter((r) => r.status === 'rejected').map((r) => r.reason?.message || 'Connection failed')
      if (!rows.length && errors.length) throw new Error(errors.join(' · '))
      return rows
    }
    const { values, warnings } = await loadObjectSources(apiResource, params, sources)
    if (resource === 'overview') {
      const mapped = values.map(({ value }) => value)
      return { ...aggregateOverview(mapped), warnings }
    }
    if (resource === 'reports' || resource === 'summary') {
      return { ...aggregateReports(values.map(({ value }) => value)), warnings }
    }
    if (resource === 'transaction-kpis') {
      const keys = ['total_count', 'total_amount', 'completed_count', 'completed_amount', 'pending_count', 'pending_amount', 'refunded_count', 'refunded_amount']
      return { ...Object.fromEntries(keys.map((key) => [key, sum(values.map(({ value }) => value), key)])), warnings }
    }
    const total = sum(values.map(({ value }) => value), 'total')
    const weightedLifetime = values.reduce((acc, { value }) => acc + Number(value.avg_lifetime || 0) * Number(value.total || 0), 0)
    const keys = ['new_30d', 'active_30d', 'vip']
    return { total, ...Object.fromEntries(keys.map((key) => [key, sum(values.map(({ value }) => value), key)])), avg_lifetime: total ? weightedLifetime / total : 0, warnings }
  }

  if (resource === 'categories') {
    const settled = await Promise.allSettled(sources.map((source) => source.api('categories')))
    const categories = []
    const warnings = []
    settled.forEach((result, index) => {
      if (result.status === 'fulfilled') categories.push(...(Array.isArray(result.value) ? result.value : []))
      else warnings.push(`${sources[index].key}: ${result.reason?.message || 'Connection failed'}`)
    })
    if (!categories.length && warnings.length) throw new Error(warnings.join(' · '))
    return categories
  }

  if (resource === 'dashboard-transactions' && params.limit && !params.from && !params.to) {
    const settled = await Promise.allSettled(sources.map((source) => source.api(resource, { limit: params.limit })))
    const rows = []
    const warnings = []
    settled.forEach((result, index) => {
      if (result.status === 'fulfilled') rows.push(...(Array.isArray(result.value?.data) ? result.value.data : []))
      else warnings.push(`${sources[index].key}: ${result.reason?.message || 'Connection failed'}`)
    })
    if (!rows.length && warnings.length) throw new Error(warnings.join(' · '))
    return { count: rows.length, data: sortRows(resource, rows).slice(0, Math.max(1, Number(params.limit))), warnings }
  }

  const page = Math.max(1, Number(params.page || 1))
  const limit = Math.min(5000, Math.max(1, Number(params.limit || 10)))
  const [{ rows, warnings }, summaries] = await Promise.all([
    collect(resource, params, sources),
    Promise.all(sources.map(async (source) => {
      try { return await source.api(resource, { ...params, page: 1, limit: 1 }) } catch { return null }
    })),
  ])
  const summary = mergeSummary(summaries)
  // The monthly chart consumes the complete date-filtered transaction set.
  // Do not apply the generic default page size (10) unless the caller explicitly
  // requested pagination; otherwise older months silently appear as zero.
  const data = selectAggregatedRows(resource, params, rows, page, limit)
  return { count: rows.length, data, summary, warnings }
}

const companyKey = (resource, params = {}) => makeKey('company', resource, params)

/** Company-wide API with caching. Underlying org calls are cached too, so overlapping screens share work. */
export function companyOrgApi(resource, params = {}) {
  return cachedGet(companyKey(resource, params), () => loadCompanyOrg(resource, params), {
    ttl: resource === 'organizations' ? 5 * 60 * 1000 : undefined,
    persist: resource === 'organizations' || resource === 'overview',
    cacheIf: (data) => !data?.warnings?.length,
  })
}
/** Already-cached answer (fresh or stale) for the same call, or undefined. */
companyOrgApi.peek = (resource, params = {}) => peekCache(companyKey(resource, params))

export async function organizationApiForId(id) {
  if (id === ORG1_ID) return { api: org1Api, source: 'organization_1' }
  const clothing = await org2Api('organizations')
  if (clothing?.data?.some((item) => item.id === id)) return { api: org2Api, source: 'organization_2' }
  throw new Error('This organization does not have a connected operational data source.')
}
