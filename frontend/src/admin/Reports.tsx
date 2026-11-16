import { useEffect, useState } from 'react';
import { api, errorMessage } from '../api/client';
import { ErrorState, PageLoader } from '../components/ui';
import { formatKES, useDocumentTitle } from '../lib/format';

interface ReportData {
  from: string;
  to: string;
  summary: { orders: number; revenue: number; averageOrder: number; cancelled: number };
  daily: { day: string; orders: number; revenue: number }[];
  topProducts: { productId: number | null; name: string; units: number; revenue: number }[];
  byCategory: { category: string; revenue: number; units: number }[];
  byPaymentMethod: { method: string; orders: number; amount: number }[];
  byCounty: { county: string; orders: number; amount: number }[];
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

function RevenueChart({ data }: { data: ReportData['daily'] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 220;
  const pad = { l: 8, r: 8, t: 16, b: 24 };
  const max = Math.max(1, ...data.map((d) => d.revenue));
  const bw = (W - pad.l - pad.r) / data.length;
  const h = hover != null ? data[hover] : null;
  return (
    <div className="chart">
      <div className="chart-readout">
        {h ? (
          <>
            <strong>{formatKES(h.revenue)}</strong> · {h.orders} order(s) · {new Date(h.day + 'T00:00:00Z').toLocaleDateString('en-KE', { day: 'numeric', month: 'short', timeZone: 'UTC' })}
          </>
        ) : (
          <span className="muted">Hover a bar for details</span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Daily paid revenue" preserveAspectRatio="none">
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} className="chart-axis" />
        {data.map((d, i) => {
          const bh = ((H - pad.t - pad.b) * d.revenue) / max;
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={pad.l + i * bw} y={pad.t} width={bw} height={H - pad.t - pad.b} fill="transparent" />
              <rect
                x={pad.l + i * bw + bw * 0.18}
                y={H - pad.b - Math.max(bh, d.revenue > 0 ? 2 : 0)}
                width={bw * 0.64}
                height={Math.max(bh, d.revenue > 0 ? 2 : 0)}
                rx={Math.min(4, bw * 0.2)}
                className={`chart-bar ${hover === i ? 'active' : ''}`}
              />
            </g>
          );
        })}
        {[0, Math.floor(data.length / 2), data.length - 1].map((i) =>
          data[i] ? (
            <text key={i} x={pad.l + i * bw + bw / 2} y={H - 6} textAnchor="middle" className="chart-label">
              {new Date(data[i].day + 'T00:00:00Z').toLocaleDateString('en-KE', { day: 'numeric', month: 'short', timeZone: 'UTC' })}
            </text>
          ) : null
        )}
      </svg>
    </div>
  );
}

function BarList({ rows }: { rows: { label: string; value: number; sub?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="muted">No data for this period.</p>;
  return (
    <ul className="bar-list">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="row-between">
            <span>{r.label}</span>
            <strong>{r.sub ?? r.value}</strong>
          </div>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function Reports() {
  useDocumentTitle('Reports');
  const [range, setRange] = useState({ from: iso(new Date(Date.now() - 29 * 86400000)), to: iso(new Date()) });
  const [data, setData] = useState<ReportData | null>(null);
  const [error, setError] = useState('');
  const load = () => {
    setError('');
    api
      .get<ReportData>('/admin/reports', range)
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [range.from, range.to]);

  const preset = (days: number) => setRange({ from: iso(new Date(Date.now() - (days - 1) * 86400000)), to: iso(new Date()) });

  const exportCsv = () => {
    if (!data) return;
    const rows = [['Date', 'Orders', 'Paid revenue (KES)'], ...data.daily.map((d) => [d.day, String(d.orders), d.revenue.toFixed(2)])];
    const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sales_${data.from}_${data.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="stack">
      <div className="row-between wrap">
        <h1 className="admin-title">Reports</h1>
        <div className="admin-filters">
          <button className="btn btn-ghost btn-sm" onClick={() => preset(7)}>
            7 days
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => preset(30)}>
            30 days
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => preset(90)}>
            90 days
          </button>
          <input className="input" type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} aria-label="From" />
          <input className="input" type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} aria-label="To" />
          <button className="btn btn-outline btn-sm" onClick={exportCsv} disabled={!data}>
            Export CSV
          </button>
        </div>
      </div>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <PageLoader />
      ) : (
        <>
          <div className="stat-grid">
            <div className="stat">
              <span>Paid revenue</span>
              <strong>{formatKES(data.summary.revenue)}</strong>
            </div>
            <div className="stat">
              <span>Orders</span>
              <strong>{data.summary.orders}</strong>
              <small>{data.summary.cancelled} cancelled</small>
            </div>
            <div className="stat">
              <span>Average order</span>
              <strong>{formatKES(data.summary.averageOrder)}</strong>
            </div>
          </div>
          <section className="card">
            <h2>Daily paid revenue</h2>
            <RevenueChart data={data.daily} />
          </section>
          <div className="two-col">
            <section className="card">
              <h2>Top products (units)</h2>
              <BarList rows={data.topProducts.map((p) => ({ label: p.name, value: p.units, sub: `${p.units} · ${formatKES(p.revenue)}` }))} />
            </section>
            <section className="card">
              <h2>Sales by category</h2>
              <BarList rows={data.byCategory.map((c) => ({ label: c.category, value: c.revenue, sub: formatKES(c.revenue) }))} />
            </section>
            <section className="card">
              <h2>Payment methods</h2>
              <BarList rows={data.byPaymentMethod.map((m) => ({ label: m.method === 'mpesa' ? 'M-Pesa' : 'Cash on delivery', value: m.orders, sub: `${m.orders} · ${formatKES(m.amount)}` }))} />
            </section>
            <section className="card">
              <h2>Top counties</h2>
              <BarList rows={data.byCounty.map((c) => ({ label: c.county, value: c.orders, sub: `${c.orders} · ${formatKES(c.amount)}` }))} />
            </section>
          </div>
        </>
      )}
    </div>
  );
}
