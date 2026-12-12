import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import SalesTrend from '../components/charts/SalesTrend'
import SalesBars from '../components/charts/SalesBars'
import HourlyBars from '../components/charts/HourlyBars'
import OrgDonut from '../components/charts/OrgDonut'
import StockHealth from '../components/charts/StockHealth'
import RankedBars from '../components/charts/RankedBars'
import ChartTooltip from '../components/charts/ChartTooltip'

const months = Array.from({ length: 8 }, (_, i) => ({ month: `2026-0${i + 1}-01`, net_sales: (i + 1) * 1000 }))

describe('dashboard charts', () => {
  it('render without crashing and keep their accessible labels', () => {
    render(<><SalesTrend data={months} /><SalesBars data={months} /><HourlyBars data={[{ label: '8a', count: 2, current: false }, { label: '10a', count: 5, current: true }]} />
      <OrgDonut data={[{ organization_name: 'A', net_sales: 5 }, { organization_name: 'B', net_sales: 0 }]} centerLabel="$5" /></>)
    for (const name of [/trend chart/, /bar chart/, /by hour/, /by organization/]) expect(screen.getByRole('img', { name })).toBeInTheDocument()
  })
  it('stock health splits units and shows products out of stock', () => {
    render(<StockHealth healthy={80} low={20} out={3} />)
    expect(screen.getByRole('img', { name: /80 healthy units, 20 low-stock units, 3 products/ })).toBeInTheDocument()
    expect(screen.getByText('80.0% of units')).toBeInTheDocument()
  })
  it('stock health handles zero stock', () => { render(<StockHealth />); expect(screen.getByText('Healthy')).toBeInTheDocument() })
  it('ranked bars scale against the best seller', () => {
    const { container } = render(<RankedBars items={[{ key: 'a', label: 'A', value: 200 }, { key: 'b', label: 'B', value: 100 }]} />)
    const widths = [...container.querySelectorAll('[style*="width"]')].map((n) => n.style.width)
    expect(widths).toEqual(['100%', '50%'])
  })
  it('tooltip renders nothing when inactive', () => { const { container } = render(<ChartTooltip active={false} payload={[]} />); expect(container).toBeEmptyDOMElement() })
})
