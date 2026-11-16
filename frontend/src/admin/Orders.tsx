import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { OrderDetail, OrderStatus, OrderSummary, Pagination as PageInfo } from '../api/types';
import { PrinterIcon } from '../components/Icons';
import { EmptyState, ErrorState, PageLoader, Pagination, ProductImage, StatusBadge, TextArea, TextInput } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDate, formatKES, formatPhone, ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS, useDocumentTitle } from '../lib/format';

function useQueryState() {
  const [params, setParams] = useSearchParams();
  const update = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next);
  };
  return { params, update };
}

export function OrderList() {
  useDocumentTitle('Orders');
  const { params, update } = useQueryState();
  const [data, setData] = useState<{ orders: OrderSummary[]; pagination: PageInfo } | null>(null);
  const [error, setError] = useState('');
  const f = {
    q: params.get('q') || '',
    status: params.get('status') || '',
    paymentStatus: params.get('paymentStatus') || '',
    paymentMethod: params.get('paymentMethod') || '',
    from: params.get('from') || '',
    to: params.get('to') || '',
    page: Number(params.get('page') || 1),
  };
  const load = () => {
    setError('');
    api
      .get<{ orders: OrderSummary[]; pagination: PageInfo }>('/admin/orders', f)
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [params.toString()]);

  return (
    <div className="stack">
      <h1 className="admin-title">Orders</h1>
      <div className="admin-filters">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            update('q', (new FormData(e.currentTarget).get('q') as string).trim());
          }}
        >
          <input key={f.q} className="input" name="q" defaultValue={f.q} placeholder="Order no., customer, phone" aria-label="Search orders" />
        </form>
        <select className="input" value={f.status} onChange={(e) => update('status', e.target.value)} aria-label="Order status">
          <option value="">All statuses</option>
          {Object.entries(ORDER_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select className="input" value={f.paymentStatus} onChange={(e) => update('paymentStatus', e.target.value)} aria-label="Payment status">
          <option value="">All payments</option>
          {['unpaid', 'pending', 'paid', 'failed', 'refunded'].map((k) => (
            <option key={k} value={k}>
              {PAYMENT_STATUS_LABELS[k]}
            </option>
          ))}
        </select>
        <select className="input" value={f.paymentMethod} onChange={(e) => update('paymentMethod', e.target.value)} aria-label="Payment method">
          <option value="">All methods</option>
          <option value="mpesa">M-Pesa</option>
          <option value="cod">Cash on delivery</option>
        </select>
        <input className="input" type="date" value={f.from} onChange={(e) => update('from', e.target.value)} aria-label="From date" />
        <input className="input" type="date" value={f.to} onChange={(e) => update('to', e.target.value)} aria-label="To date" />
      </div>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <PageLoader />
      ) : data.orders.length === 0 ? (
        <EmptyState title="No orders match these filters" />
      ) : (
        <section className="card flush">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Destination</th>
                  <th>Status</th>
                  <th>Payment</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <Link to={`/admin/orders/${o.id}`}>{o.orderNumber}</Link>
                      <div className="muted small">{formatDate(o.createdAt, true)}</div>
                    </td>
                    <td>
                      {o.customer?.name}
                      <div className="muted small">{formatPhone(o.shipping.phone)}</div>
                    </td>
                    <td>
                      {o.shipping.town}, {o.shipping.county}
                    </td>
                    <td>
                      <StatusBadge status={o.status} />
                    </td>
                    <td>
                      <StatusBadge status={o.paymentStatus} kind="payment" />
                      <div className="muted small">{o.paymentMethod === 'mpesa' ? 'M-Pesa' : 'COD'}</div>
                    </td>
                    <td className="num">{formatKES(o.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {data && <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={(p) => update('page', String(p))} />}
    </div>
  );
}

export function AdminOrderDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [allowed, setAllowed] = useState<OrderStatus[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [tracking, setTracking] = useState('');
  const [busy, setBusy] = useState(false);
  const [payNote, setPayNote] = useState('');
  useDocumentTitle(order ? `Order ${order.orderNumber}` : 'Order');

  const load = () =>
    api
      .get<{ order: OrderDetail; allowedTransitions: OrderStatus[] }>(`/admin/orders/${id}`)
      .then((r) => {
        setOrder(r.order);
        setAllowed(r.allowedTransitions);
        setTracking(r.order.trackingNote || '');
      })
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!order) return <PageLoader />;

  const changeStatus = async (status: OrderStatus) => {
    if (status === 'cancelled' && !window.confirm('Cancel this order? Stock will be returned to inventory.')) return;
    setBusy(true);
    try {
      const r = await api.put<{ order: OrderDetail; allowedTransitions: OrderStatus[] }>(`/admin/orders/${id}/status`, {
        status,
        note: note.trim() || undefined,
        trackingNote: tracking.trim() || undefined,
      });
      setOrder(r.order);
      setAllowed(r.allowedTransitions);
      setNote('');
      toast.success(`Order marked as ${ORDER_STATUS_LABELS[status].toLowerCase()}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const setPayment = async (paymentStatus: 'paid' | 'refunded' | 'unpaid') => {
    if (!payNote.trim()) {
      toast.error('Add a reason for the payment change.');
      return;
    }
    if (!window.confirm(`Mark payment as ${paymentStatus}?`)) return;
    try {
      const r = await api.put<{ order: OrderDetail }>(`/admin/orders/${id}/payment-status`, { paymentStatus, note: payNote.trim() });
      setOrder(r.order);
      setPayNote('');
      toast.success('Payment status updated');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="stack">
      <div className="row-between wrap">
        <div>
          <Link to="/admin/orders" className="muted small">
            ← Orders
          </Link>
          <h1 className="admin-title">
            {order.orderNumber} <StatusBadge status={order.status} /> <StatusBadge status={order.paymentStatus} kind="payment" />
          </h1>
          <span className="muted small">Placed {formatDate(order.createdAt, true)}</span>
        </div>
        <button className="btn btn-outline btn-sm" onClick={() => window.print()}>
          <PrinterIcon size={18} /> Print
        </button>
      </div>

      <div className="two-col wide-left">
        <div className="stack">
          <section className="card">
            <h2>Items</h2>
            <ul className="summary-lines">
              {order.items.map((i) => (
                <li key={i.id}>
                  <span className="summary-img">
                    <ProductImage src={i.image} alt="" />
                    <span className="summary-qty">{i.quantity}</span>
                  </span>
                  <span className="summary-name">
                    {i.name}
                    <span className="muted small">
                      {i.sku} · {formatKES(i.unitPrice)} each
                    </span>
                  </span>
                  <span>{formatKES(i.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <div className="row-between">
              <span>Subtotal</span>
              <span>{formatKES(order.subtotal)}</span>
            </div>
            <div className="row-between">
              <span>Delivery ({order.shipping.county})</span>
              <span>{formatKES(order.deliveryFee)}</span>
            </div>
            <div className="row-between total">
              <span>Total</span>
              <strong>{formatKES(order.total)}</strong>
            </div>
          </section>

          <section className="card">
            <h2>Payments</h2>
            {order.payments.length === 0 ? (
              <p className="muted">No payment attempts yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Method</th>
                      <th>Status</th>
                      <th className="num">Amount</th>
                      <th>Reference</th>
                      <th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.payments.map((p) => (
                      <tr key={p.id}>
                        <td>
                          {p.method === 'mpesa' ? 'M-Pesa' : 'Cash'}
                          {p.phone && <div className="muted small">{formatPhone(p.phone)}</div>}
                        </td>
                        <td>
                          <StatusBadge status={p.status} kind="payment" />
                          {p.description && <div className="muted small">{p.description}</div>}
                        </td>
                        <td className="num">{formatKES(p.amount)}</td>
                        <td>{p.receipt || '—'}</td>
                        <td className="small">{formatDate(p.updatedAt, true)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {user?.role === 'admin' && (
              <div className="manual-payment">
                <TextInput label="Manual payment change — reason" value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder="e.g. Cash received by rider, refund sent via M-Pesa" maxLength={255} />
                <div className="form-actions start">
                  {order.paymentStatus !== 'paid' && order.status !== 'cancelled' && (
                    <button className="btn btn-outline btn-sm" onClick={() => setPayment('paid')}>
                      Mark paid
                    </button>
                  )}
                  {order.paymentStatus === 'paid' && (
                    <button className="btn btn-outline btn-sm danger" onClick={() => setPayment('refunded')}>
                      Mark refunded
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="card">
            <h2>History</h2>
            <ul className="history">
              {[...order.history].reverse().map((h, i) => (
                <li key={i}>
                  <StatusBadge status={h.status} />
                  <span>{h.note}</span>
                  <span className="muted small">{formatDate(h.at, true)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <h2>Update status</h2>
            {allowed.length === 0 ? (
              <p className="muted">This order is {ORDER_STATUS_LABELS[order.status].toLowerCase()} — no further changes.</p>
            ) : (
              <div className="form">
                <TextInput label="Tracking info shown to customer" value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="e.g. Rider: John, 0712…" maxLength={500} />
                <TextArea label="Internal note for history (optional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
                <div className="form-actions start wrap">
                  {allowed.map((s) => (
                    <button key={s} className={`btn btn-sm ${s === 'cancelled' ? 'btn-outline danger' : 'btn-primary'}`} disabled={busy} onClick={() => changeStatus(s)}>
                      {s === 'cancelled' ? 'Cancel order' : `Mark ${ORDER_STATUS_LABELS[s].toLowerCase()}`}
                    </button>
                  ))}
                </div>
                {order.paymentMethod === 'cod' && allowed.includes('delivered') && <p className="muted small">Marking a cash-on-delivery order as delivered also marks it as paid.</p>}
                {order.paymentMethod === 'mpesa' && order.paymentStatus !== 'paid' && order.status === 'pending' && (
                  <p className="alert alert-info small">M-Pesa payment not yet received. Unpaid M-Pesa orders are cancelled automatically after the configured time.</p>
                )}
              </div>
            )}
          </section>
          <section className="card">
            <h2>Customer</h2>
            <p>
              {order.customer?.name}
              <br />
              <a href={`mailto:${order.customer?.email}`}>{order.customer?.email}</a>
            </p>
            {user?.role === 'admin' && order.customer && (
              <Link to={`/admin/customers/${order.customer.id}`} className="link-btn">
                View customer
              </Link>
            )}
            <h2>Deliver to</h2>
            <p>
              {order.shipping.recipient}
              <br />
              <a href={`tel:+${order.shipping.phone}`}>{formatPhone(order.shipping.phone)}</a>
              <br />
              {order.shipping.street}
              {order.shipping.landmark && (
                <>
                  <br />
                  {order.shipping.landmark}
                </>
              )}
              <br />
              {order.shipping.town}, {order.shipping.county}
            </p>
            {order.customerNote && (
              <>
                <h2>Customer note</h2>
                <p className="muted">{order.customerNote}</p>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

interface PaymentRow {
  id: number;
  orderId: number;
  orderNumber: string;
  method: 'mpesa' | 'cod';
  status: string;
  amount: number;
  phone: string | null;
  receipt: string | null;
  description: string | null;
  createdAt: string;
}

export function Payments() {
  useDocumentTitle('Payments');
  const { params, update } = useQueryState();
  const [data, setData] = useState<{ payments: PaymentRow[]; pagination: PageInfo } | null>(null);
  const [error, setError] = useState('');
  const f = { status: params.get('status') || '', method: params.get('method') || '', q: params.get('q') || '', page: Number(params.get('page') || 1) };
  const load = () =>
    api
      .get<{ payments: PaymentRow[]; pagination: PageInfo }>('/admin/payments', f)
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void load(), [params.toString()]);

  return (
    <div className="stack">
      <h1 className="admin-title">Payments</h1>
      <div className="admin-filters">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            update('q', (new FormData(e.currentTarget).get('q') as string).trim());
          }}
        >
          <input key={f.q} className="input" name="q" defaultValue={f.q} placeholder="Order no., M-Pesa ref, phone" aria-label="Search payments" />
        </form>
        <select className="input" value={f.status} onChange={(e) => update('status', e.target.value)} aria-label="Status">
          <option value="">All statuses</option>
          {['pending', 'paid', 'failed', 'cancelled', 'refunded'].map((s) => (
            <option key={s} value={s}>
              {PAYMENT_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select className="input" value={f.method} onChange={(e) => update('method', e.target.value)} aria-label="Method">
          <option value="">All methods</option>
          <option value="mpesa">M-Pesa</option>
          <option value="cod">Cash on delivery</option>
        </select>
      </div>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <PageLoader />
      ) : data.payments.length === 0 ? (
        <EmptyState title="No payments found" />
      ) : (
        <section className="card flush">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Order</th>
                  <th>Method</th>
                  <th>Status</th>
                  <th>M-Pesa ref</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="small">{formatDate(p.createdAt, true)}</td>
                    <td>
                      <Link to={`/admin/orders/${p.orderId}`}>{p.orderNumber}</Link>
                    </td>
                    <td>
                      {p.method === 'mpesa' ? 'M-Pesa' : 'Cash'}
                      {p.phone && <div className="muted small">{formatPhone(p.phone)}</div>}
                    </td>
                    <td>
                      <StatusBadge status={p.status} kind="payment" />
                      {p.description && <div className="muted small clamp">{p.description}</div>}
                    </td>
                    <td>{p.receipt || '—'}</td>
                    <td className="num">{formatKES(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {data && <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={(p) => update('page', String(p))} />}
    </div>
  );
}
