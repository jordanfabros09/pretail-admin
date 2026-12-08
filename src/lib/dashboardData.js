// Small pure helpers that turn database rows into what the charts need.

// 24 hourly rows → 2-hour buckets from 8am to 11pm (8a, 10a, 12p … 10p). `now` marks the current bucket.
export function bucketHours(rows, nowHour = new Date().getHours()) {
  const label = (h) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`)
  const out = []
  for (let start = 8; start < 24; start += 2) {
    const inBucket = rows.filter((r) => r.hour >= start && r.hour < start + 2)
    out.push({ label: label(start), count: inBucket.reduce((s, r) => s + Number(r.txn_count), 0), current: nowHour >= start && nowHour < start + 2 })
  }
  return out
}

// Which organization grew the most compared with the previous period? Returns null if nothing to say.
export function fastestGrowth(current, previous) {
  let best = null
  for (const c of current) {
    const p = previous.find((x) => x.organization_id === c.organization_id)
    if (!p || Number(p.net_sales) <= 0) continue
    const pct = ((Number(c.net_sales) - Number(p.net_sales)) / Number(p.net_sales)) * 100
    if (!best || pct > best.pct) best = { name: c.organization_name, pct }
  }
  return best && best.pct > 0 ? best : null
}

// Share (0–100) of each organization in total sales
export function withShares(rows) {
  const total = rows.reduce((s, r) => s + Number(r.net_sales), 0)
  return rows.map((r) => ({ ...r, share: total ? (Number(r.net_sales) / total) * 100 : 0 }))
}

export const greeting = (hour = new Date().getHours()) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening')
