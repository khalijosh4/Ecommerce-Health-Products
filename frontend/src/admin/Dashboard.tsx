import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { OrderSummary } from '../api/types';
import { ErrorState, PageLoader, StatusBadge } from '../components/ui';
import { formatDate, formatKES, ORDER_STATUS_LABELS, useDocumentTitle } from '../lib/format';

interface DashboardData {
  totals: { revenue: number; orders: number; pendingOrders: number; customers: number; products: number; todayOrders: number; todayRevenue: number };
  lowStock: { id: number; name: string; sku: string; stock: number; threshold: number }[];
  recentOrders: OrderSummary[];
  statusCounts: Record<string, number>;
}

export default function Dashboard() {
  useDocumentTitle('Admin dashboard');
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const load = () =>
    api
      .get<DashboardData>('/admin/dashboard')
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
  }, []);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <PageLoader />;
  const t = data.totals;

  return (
    <div className="stack">
      <h1 className="admin-title">Dashboard</h1>
      <div className="stat-grid">
        <div className="stat">
          <span>Today’s revenue (paid)</span>
          <strong>{formatKES(t.todayRevenue)}</strong>
          <small>{t.todayOrders} order(s) today</small>
        </div>
        <div className="stat">
          <span>Total revenue (paid)</span>
          <strong>{formatKES(t.revenue)}</strong>
          <small>{t.orders} active orders</small>
        </div>
        <Link to="/admin/orders?status=pending" className="stat stat-link">
          <span>Pending orders</span>
          <strong>{t.pendingOrders}</strong>
          <small>Need attention →</small>
        </Link>
        <div className="stat">
          <span>Customers</span>
          <strong>{t.customers}</strong>
          <small>{t.products} active products</small>
        </div>
      </div>

      <div className="two-col wide-left">
        <section className="card">
          <div className="row-between">
            <h2>Recent orders</h2>
            <Link to="/admin/orders" className="link-btn">
              View all
            </Link>
          </div>
          {data.recentOrders.length === 0 ? (
            <p className="muted">No orders yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Status</th>
                    <th>Payment</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentOrders.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <Link to={`/admin/orders/${o.id}`}>{o.orderNumber}</Link>
                        <div className="muted small">{formatDate(o.createdAt, true)}</div>
                      </td>
                      <td>{o.customer?.name}</td>
                      <td>
                        <StatusBadge status={o.status} />
                      </td>
                      <td>
                        <StatusBadge status={o.paymentStatus} kind="payment" />
                      </td>
                      <td className="num">{formatKES(o.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <div className="stack">
          <section className="card">
            <h2>Orders by status</h2>
            <ul className="kv-list">
              {Object.keys(ORDER_STATUS_LABELS).map((s) => (
                <li key={s}>
                  <Link to={`/admin/orders?status=${s}`}>
                    <StatusBadge status={s} />
                  </Link>
                  <strong>{data.statusCounts[s] ?? 0}</strong>
                </li>
              ))}
            </ul>
          </section>
          <section className="card">
            <div className="row-between">
              <h2>Low stock</h2>
              <Link to="/admin/products?status=low_stock" className="link-btn">
                Manage
              </Link>
            </div>
            {data.lowStock.length === 0 ? (
              <p className="muted">All products are well stocked.</p>
            ) : (
              <ul className="kv-list">
                {data.lowStock.map((p) => (
                  <li key={p.id}>
                    <Link to={`/admin/products/${p.id}`}>{p.name}</Link>
                    <span className={`tag ${p.stock === 0 ? 'tag-sale' : 'tag-warn'}`}>{p.stock} left</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
