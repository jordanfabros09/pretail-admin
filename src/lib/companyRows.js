// Chooses the rows returned by the company-wide aggregator after each source has
// been fully collected. Date-filtered dashboard chart calls need the full set.
export function selectAggregatedRows(resource, params, rows, page, limit) {
  if (resource === 'dashboard-transactions' && params.page == null && params.limit == null) {
    return rows
  }
  const pageNumber = Math.max(1, Number(page) || 1)
  const pageSize = Math.max(1, Number(limit) || 10)
  return rows.slice((pageNumber - 1) * pageSize, pageNumber * pageSize)
}
