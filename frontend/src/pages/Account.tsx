import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, errorMessage } from '../api/client';
import type { Address, OrderDetail as Order, OrderSummary, User } from '../api/types';
import AddressForm from '../components/AddressForm';
import { BoxIcon, CheckIcon, LogoutIcon, MapIcon, PrinterIcon, UserIcon } from '../components/Icons';
import MpesaPay from '../components/MpesaPay';
import { EmptyState, ErrorState, Modal, PageLoader, ProductImage, StatusBadge, TextInput } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDate, formatKES, formatPhone, ORDER_STATUS_LABELS, STORE, useDocumentTitle } from '../lib/format';

export function AccountLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="container section account">
      <div className="account-head">
        <h1 className="page-title">Hi, {user?.firstName}</h1>
        <button
          className="btn btn-ghost btn-sm"
          onClick={async () => {
            await logout();
            navigate('/');
          }}
        >
          <LogoutIcon size={18} /> Sign out
        </button>
      </div>
      <div className="account-layout">
        <nav className="account-nav" aria-label="Account">
          <NavLink to="/account" end>
            <UserIcon size={18} /> Profile
          </NavLink>
          <NavLink to="/account/orders">
            <BoxIcon size={18} /> Orders
          </NavLink>
          <NavLink to="/account/addresses">
            <MapIcon size={18} /> Addresses
          </NavLink>
        </nav>
        <div className="account-content">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

export function Profile() {
  useDocumentTitle('My account');
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({ firstName: user!.firstName, lastName: user!.lastName, phone: formatPhone(user!.phone) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [pwBusy, setPwBusy] = useState(false);

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await api.put<{ user: User }>('/auth/profile', form);
      setUser(r.user);
      toast.success('Profile updated');
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setErrors(err.fieldMap());
      else toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwErrors({});
    if (pw.newPassword !== pw.confirm) {
      setPwErrors({ confirm: 'Passwords do not match.' });
      return;
    }
    setPwBusy(true);
    try {
      await api.put('/auth/password', { currentPassword: pw.currentPassword, newPassword: pw.newPassword });
      setPw({ currentPassword: '', newPassword: '', confirm: '' });
      toast.success('Password changed');
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setPwErrors(err.fieldMap());
      else setPwErrors({ currentPassword: errorMessage(err) });
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <h2>Personal details</h2>
        <form className="form" onSubmit={saveProfile} noValidate>
          <div className="form-row">
            <TextInput label="First name" value={form.firstName} error={errors.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
            <TextInput label="Last name" value={form.lastName} error={errors.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
          </div>
          <div className="form-row">
            <TextInput label="Email" value={user!.email} disabled hint="Contact us to change your email." />
            <TextInput label="Phone" type="tel" value={form.phone} error={errors.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div className="form-actions">
            <button className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </section>
      <section className="card">
        <h2>Change password</h2>
        <form className="form" onSubmit={savePassword} noValidate>
          <TextInput label="Current password" type="password" autoComplete="current-password" value={pw.currentPassword} error={pwErrors.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
          <div className="form-row">
            <TextInput label="New password" type="password" autoComplete="new-password" value={pw.newPassword} error={pwErrors.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
            <TextInput label="Confirm new password" type="password" autoComplete="new-password" value={pw.confirm} error={pwErrors.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
          </div>
          <div className="form-actions">
            <button className="btn btn-outline" disabled={pwBusy || !pw.currentPassword || !pw.newPassword}>
              {pwBusy ? 'Updating…' : 'Update password'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function Addresses() {
  useDocumentTitle('My addresses');
  const { user } = useAuth();
  const toast = useToast();
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [editing, setEditing] = useState<Address | 'new' | null>(null);
  const [error, setError] = useState('');

  const load = () =>
    api
      .get<{ addresses: Address[] }>('/account/addresses')
      .then((r) => setAddresses(r.addresses))
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
  }, []);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!addresses) return <PageLoader />;

  const remove = async (a: Address) => {
    if (!window.confirm(`Delete the address for ${a.recipientName}?`)) return;
    try {
      const r = await api.del<{ addresses: Address[] }>(`/account/addresses/${a.id}`);
      setAddresses(r.addresses);
      toast.success('Address deleted');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="stack">
      <div className="row-between">
        <h2>Saved addresses</h2>
        <button className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>
          + Add address
        </button>
      </div>
      {addresses.length === 0 ? (
        <EmptyState icon={<MapIcon size={36} />} title="No saved addresses" text="Add a delivery address to speed up checkout." />
      ) : (
        <div className="address-grid">
          {addresses.map((a) => (
            <div key={a.id} className="card address-card">
              <div className="row-between">
                <strong>{a.label || a.recipientName}</strong>
                {a.isDefault && <span className="tag tag-green">Default</span>}
              </div>
              <p>
                {a.recipientName}
                <br />
                {a.street}
                {a.landmark && (
                  <>
                    <br />
                    {a.landmark}
                  </>
                )}
                <br />
                {a.town}, {a.county}
                <br />
                {formatPhone(a.phone)}
              </p>
              <div className="form-actions start">
                <button className="link-btn" onClick={() => setEditing(a)}>
                  Edit
                </button>
                <button className="link-btn danger" onClick={() => remove(a)}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <Modal title={editing === 'new' ? 'Add address' : 'Edit address'} onClose={() => setEditing(null)}>
          <AddressForm
            initial={editing === 'new' ? null : editing}
            defaultName={user ? `${user.firstName} ${user.lastName}` : ''}
            defaultPhone={user?.phone}
            onCancel={() => setEditing(null)}
            onSaved={(list) => {
              setAddresses(list);
              setEditing(null);
              toast.success('Address saved');
            }}
          />
        </Modal>
      )}
    </div>
  );
}

export function Orders() {
  useDocumentTitle('My orders');
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [error, setError] = useState('');
  const load = () =>
    api
      .get<{ orders: OrderSummary[] }>('/orders')
      .then((r) => setOrders(r.orders))
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
  }, []);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!orders) return <PageLoader />;
  if (!orders.length)
    return (
      <EmptyState
        icon={<BoxIcon size={36} />}
        title="No orders yet"
        text="When you place an order, you can track it here."
        action={
          <Link to="/shop" className="btn btn-primary">
            Start shopping
          </Link>
        }
      />
    );

  return (
    <div className="stack">
      <h2>Order history</h2>
      <div className="order-list">
        {orders.map((o) => (
          <Link key={o.id} to={`/account/orders/${o.orderNumber}`} className="card order-row">
            <div>
              <strong>{o.orderNumber}</strong>
              <span className="muted small">
                {formatDate(o.createdAt)} · {o.itemCount} item{o.itemCount === 1 ? '' : 's'}
              </span>
            </div>
            <div className="order-row-badges">
              <StatusBadge status={o.status} />
              <StatusBadge status={o.paymentStatus} kind="payment" />
            </div>
            <strong>{formatKES(o.total)}</strong>
          </Link>
        ))}
      </div>
    </div>
  );
}

const TRACK_STEPS = ['pending', 'confirmed', 'processing', 'shipped', 'delivered'] as const;

export function OrderDetail() {
  const { orderNumber } = useParams();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const toast = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  useDocumentTitle(order ? `Order ${order.orderNumber}` : 'Order');

  const load = () =>
    api
      .get<{ order: Order }>(`/orders/${encodeURIComponent(orderNumber || '')}`)
      .then((r) => setOrder(r.order))
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderNumber]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!order) return <PageLoader />;

  const placed = params.get('placed') === '1';
  const stepIndex = TRACK_STEPS.indexOf(order.status as (typeof TRACK_STEPS)[number]);
  const needsPayment = order.paymentMethod === 'mpesa' && order.status === 'pending' && order.paymentStatus !== 'paid';
  const canCancel = order.status === 'pending' && order.paymentStatus !== 'paid' && order.paymentStatus !== 'pending';

  const cancel = async () => {
    if (!window.confirm('Cancel this order?')) return;
    setCancelling(true);
    try {
      const r = await api.post<{ order: Order }>(`/orders/${order.orderNumber}/cancel`);
      setOrder(r.order);
      toast.success('Order cancelled');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="stack">
      {placed && (
        <div className="alert alert-success success-banner">
          <CheckIcon />
          <div>
            <strong>Thank you for your order!</strong>
            <span>
              {order.paymentStatus === 'paid'
                ? 'Your payment has been received and your order is confirmed.'
                : order.paymentMethod === 'cod'
                  ? `Please have ${formatKES(order.total)} ready when your order arrives.`
                  : 'Complete your M-Pesa payment below to confirm the order.'}
            </span>
          </div>
          <button className="icon-btn" aria-label="Dismiss" onClick={() => setParams({})}>
            ×
          </button>
        </div>
      )}
      <div className="row-between wrap">
        <div>
          <Link to="/account/orders" className="muted small">
            ← All orders
          </Link>
          <h2>Order {order.orderNumber}</h2>
          <span className="muted small">Placed {formatDate(order.createdAt, true)}</span>
        </div>
        <div className="form-actions">
          <Link to={`/account/orders/${order.orderNumber}/receipt`} className="btn btn-outline btn-sm">
            <PrinterIcon size={18} /> Receipt
          </Link>
          {canCancel && (
            <button className="btn btn-ghost btn-sm danger" onClick={cancel} disabled={cancelling}>
              Cancel order
            </button>
          )}
        </div>
      </div>

      {needsPayment && <MpesaPay orderNumber={order.orderNumber} amount={order.total} defaultPhone={order.shipping.phone || user?.phone} onPaid={load} />}

      <section className="card">
        <h3>Tracking</h3>
        {order.status === 'cancelled' ? (
          <p className="muted">This order was cancelled.</p>
        ) : (
          <ol className="tracker">
            {TRACK_STEPS.map((s, i) => (
              <li key={s} className={i <= stepIndex ? 'done' : ''}>
                <span className="tracker-dot">{i <= stepIndex ? <CheckIcon size={14} /> : null}</span>
                <span>{ORDER_STATUS_LABELS[s]}</span>
              </li>
            ))}
          </ol>
        )}
        {order.trackingNote && <p className="tracking-note">{order.trackingNote}</p>}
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

      <div className="two-col">
        <section className="card">
          <h3>Items</h3>
          <ul className="summary-lines">
            {order.items.map((i) => (
              <li key={i.id}>
                <span className="summary-img">
                  <ProductImage src={i.image} alt="" />
                  <span className="summary-qty">{i.quantity}</span>
                </span>
                <span className="summary-name">{i.slug ? <Link to={`/product/${i.slug}`}>{i.name}</Link> : i.name}</span>
                <span>{formatKES(i.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <div className="row-between">
            <span>Subtotal</span>
            <span>{formatKES(order.subtotal)}</span>
          </div>
          <div className="row-between">
            <span>Delivery</span>
            <span>{order.deliveryFee ? formatKES(order.deliveryFee) : 'Free'}</span>
          </div>
          <div className="row-between total">
            <span>Total</span>
            <strong>{formatKES(order.total)}</strong>
          </div>
        </section>
        <section className="card">
          <h3>Delivery</h3>
          <p>
            {order.shipping.recipient}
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
            <br />
            {formatPhone(order.shipping.phone)}
          </p>
          <h3>Payment</h3>
          <p>
            {order.paymentMethod === 'mpesa' ? 'M-Pesa' : 'Cash on delivery'} · <StatusBadge status={order.paymentStatus} kind="payment" />
          </p>
          {order.payments
            .filter((p) => p.receipt)
            .map((p) => (
              <p key={p.id} className="muted small">
                M-Pesa receipt: <strong>{p.receipt}</strong>
              </p>
            ))}
          {order.customerNote && (
            <>
              <h3>Your note</h3>
              <p className="muted">{order.customerNote}</p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export function Receipt() {
  const { orderNumber } = useParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const receiptRef = useRef<HTMLElement>(null);
  useDocumentTitle(order ? `Receipt ${order.orderNumber}` : 'Receipt');

  useEffect(() => {
    api
      .get<{ order: Order }>(`/orders/${encodeURIComponent(orderNumber || '')}`)
      .then((r) => setOrder(r.order))
      .catch((e) => setError(errorMessage(e)));
  }, [orderNumber]);

  if (error) return <div className="container section"><ErrorState message={error} /></div>;
  if (!order) return <PageLoader />;
  const receipt = order.payments.find((p) => p.status === 'paid');

  const downloadPdf = async () => {
    if (!receiptRef.current) return;
    setDownloading(true);
    try {
      const mod = await import('html2pdf.js');
      const html2pdf = (mod.default ?? mod) as any;
      await html2pdf()
        .set({
          margin: 10,
          filename: `${order.orderNumber}-receipt.pdf`,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: { scale: 2, useCORS: true },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
          pagebreak: { mode: ['avoid-all', 'css', 'legacy'] },
        })
        .from(receiptRef.current)
        .save();
    } catch {
      window.print();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="container section receipt-page">
      <div className="no-print form-actions">
        <Link to={`/account/orders/${order.orderNumber}`} className="btn btn-ghost btn-sm">
          ← Back to order
        </Link>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-outline btn-sm" onClick={() => window.print()}>
            <PrinterIcon size={18} /> Print
          </button>
          <button className="btn btn-primary btn-sm" onClick={downloadPdf} disabled={downloading}>
            <PrinterIcon size={18} /> {downloading ? 'Downloading…' : 'Download PDF'}
          </button>
        </div>
      </div>
      <article className="receipt card" ref={receiptRef}>
        <header className="receipt-head">
          <div>
            <img src="/mzima-logo.jfif" alt={STORE.name} className="receipt-logo" />
            {STORE.phone && <div>{STORE.phone}</div>}
            {STORE.email && <div>{STORE.email}</div>}
          </div>
          <div className="right">
            <h2>{order.paymentStatus === 'paid' ? 'RECEIPT' : 'ORDER SUMMARY'}</h2>
            <div>{order.orderNumber}</div>
            <div>{formatDate(order.createdAt, true)}</div>
          </div>
        </header>
        <div className="receipt-meta">
          <div>
            <strong>Billed / delivered to</strong>
            <div>{order.shipping.recipient}</div>
            <div>
              {order.shipping.street}, {order.shipping.town}, {order.shipping.county}
            </div>
            <div>{formatPhone(order.shipping.phone)}</div>
          </div>
          <div className="right">
            <strong>Payment</strong>
            <div>{order.paymentMethod === 'mpesa' ? 'M-Pesa' : 'Cash on delivery'}</div>
            <div>Status: {order.paymentStatus.toUpperCase()}</div>
            {receipt?.receipt && <div>Ref: {receipt.receipt}</div>}
          </div>
        </div>
        <table className="receipt-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>SKU</th>
              <th className="num">Qty</th>
              <th className="num">Unit price</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((i) => (
              <tr key={i.id}>
                <td>{i.name}</td>
                <td>{i.sku}</td>
                <td className="num">{i.quantity}</td>
                <td className="num">{formatKES(i.unitPrice)}</td>
                <td className="num">{formatKES(i.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}>Subtotal</td>
              <td className="num">{formatKES(order.subtotal)}</td>
            </tr>
            <tr>
              <td colSpan={4}>Delivery</td>
              <td className="num">{formatKES(order.deliveryFee)}</td>
            </tr>
            <tr className="grand">
              <td colSpan={4}>Total ({order.currency})</td>
              <td className="num">{formatKES(order.total)}</td>
            </tr>
          </tfoot>
        </table>
        <p className="muted small center">Thank you for shopping with {STORE.name}.</p>
      </article>
    </div>
  );
}
