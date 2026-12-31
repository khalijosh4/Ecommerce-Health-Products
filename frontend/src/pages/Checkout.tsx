import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, ApiError, errorMessage } from '../api/client';
import type { County, OrderDetail, QuoteProblem } from '../api/types';
import { CashIcon, PhoneIcon } from '../components/Icons';
import MpesaPay from '../components/MpesaPay';
import { PageLoader, ProductImage, Select, TextArea, TextInput } from '../components/ui';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { formatKES, formatPhone, useDocumentTitle } from '../lib/format';
import { useCartQuote } from './Cart';

export default function Checkout() {
  useDocumentTitle('Checkout');
  const cart = useCart();
  const toast = useToast();
  const quoteProblems = useCartQuote();

  const [counties, setCounties] = useState<County[] | null>(null);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    phone: '',
    email: '',
    countyId: '',
    town: '',
    street: '',
    landmark: '',
  });
  const [method, setMethod] = useState<'mpesa' | 'cod'>('mpesa');
  const [mpesaAvailable, setMpesaAvailable] = useState(true);
  const [note, setNote] = useState('');
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState('');
  const [problems, setProblems] = useState<QuoteProblem[]>([]);
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);

  useEffect(() => {
    api
      .get<{ counties: County[] }>('/delivery/counties')
      .then((r) => setCounties(r.counties))
      .catch(() => setCounties([]));
    api
      .get<{ available: boolean }>('/payments/mpesa/config')
      .then((r) => {
        setMpesaAvailable(r.available);
        if (!r.available) setMethod('cod');
      })
      .catch(() => undefined);
  }, []);

  const selectedCounty = useMemo(
    () => (counties ?? []).find((c) => String(c.id) === form.countyId) ?? null,
    [counties, form.countyId]
  );
  const deliveryFee = selectedCounty?.deliveryFee ?? 0;
  const allProblems = problems.length ? problems : quoteProblems;

  if (!order && cart.lines.length === 0) return <Navigate to="/cart" replace />;
  if (counties === null) return <PageLoader />;

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const placeOrder = async () => {
    setError('');
    setProblems([]);
    if (!form.firstName.trim() || !form.lastName.trim()) return setError('Please enter your first and last name.');
    if (!form.phone.trim()) return setError('Please enter your phone number.');
    if (!form.countyId) return setError('Please select your delivery county.');
    if (!form.town.trim() || !form.street.trim()) return setError('Please enter your town and street/address.');

    setPlacing(true);
    try {
      const r = await api.post<{ order: OrderDetail; guestToken: string | null }>('/orders', {
        items: cart.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
        guest: {
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          phone: form.phone.trim(),
          email: form.email.trim() || undefined,
          countyId: Number(form.countyId),
          town: form.town.trim(),
          street: form.street.trim(),
          landmark: form.landmark.trim() || undefined,
        },
        paymentMethod: method,
        note: note.trim() || null,
      });
      cart.clear();
      setOrder(r.order);
      setGuestToken(r.guestToken ?? null);
      if (method === 'cod') {
        toast.success('Order placed! We will contact you about delivery.');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err instanceof ApiError && Array.isArray(err.details)) setProblems(err.details as QuoteProblem[]);
      setError(errorMessage(err));
    } finally {
      setPlacing(false);
    }
  };

  // Order placed: M-Pesa payment step or COD confirmation.
  if (order) {
    if (method === 'mpesa' && !paid) {
      return (
        <div className="container section narrow">
          <h1 className="page-title">Complete your payment</h1>
          <p className="muted">
            Your order <strong>{order.orderNumber}</strong> has been received. Pay now to confirm it.
          </p>
          <MpesaPay
            orderNumber={order.orderNumber}
            amount={order.total}
            defaultPhone={form.phone}
            guestToken={guestToken}
            onPaid={() => {
              setPaid(true);
              toast.success('Payment received - thank you!');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
          <p className="muted small center">Keep your order number <strong>{order.orderNumber}</strong> for reference.</p>
        </div>
      );
    }

    return (
      <div className="container section narrow">
        <div className="card" style={{ padding: 24 }}>
          <h1 className="page-title" style={{ marginBottom: 8 }}>{paid ? 'Payment received' : 'Order placed'}</h1>
          <p className="muted" style={{ marginTop: 0 }}>
            {paid
              ? `Thank you! Your payment for order ${order.orderNumber} was received.`
              : `Thank you! Your order ${order.orderNumber} has been placed. We will contact you about delivery.`}
          </p>
          <div className="stack" style={{ gap: 8 }}>
            <p><strong>Order number:</strong> {order.orderNumber}</p>
            <p><strong>Name:</strong> {order.shipping?.recipient || `${form.firstName} ${form.lastName}`}</p>
            <p><strong>Phone:</strong> {formatPhone(order.shipping?.phone || form.phone)}</p>
            <p><strong>Delivery to:</strong> {[order.shipping?.street, order.shipping?.town, order.shipping?.county].filter(Boolean).join(', ')}</p>
            <p><strong>Total:</strong> {formatKES(order.total)}</p>
            <p><strong>Payment:</strong> {paid ? 'M-Pesa (paid)' : method === 'cod' ? 'Cash on delivery' : 'M-Pesa'}</p>
          </div>
          <div style={{ marginTop: 20 }}>
            <Link to="/shop" className="btn btn-primary">Continue shopping</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container section">
      <h1 className="page-title">Checkout</h1>
      <div className="checkout-layout">
        <div className="checkout-steps">
          <section className="card checkout-step">
            <h2>
              <span className="step-num">1</span> Your details
            </h2>
            <p className="muted small" style={{ marginTop: -4, marginBottom: 12 }}>No account needed — just your contact and delivery details.</p>
            <div className="form-row">
              <TextInput label="First name" value={form.firstName} onChange={set('firstName')} autoComplete="given-name" required />
              <TextInput label="Last name" value={form.lastName} onChange={set('lastName')} autoComplete="family-name" required />
            </div>
            <div className="form-row">
              <TextInput label="Phone number" type="tel" placeholder="0712 345 678" value={form.phone} onChange={set('phone')} autoComplete="tel" required />
              <TextInput label="Email (optional)" type="email" value={form.email} onChange={set('email')} autoComplete="email" />
            </div>
          </section>

          <section className="card checkout-step">
            <h2>
              <span className="step-num">2</span> Delivery address
            </h2>
            {counties.length === 0 ? (
              <div className="alert alert-error">Delivery areas are not set up yet. Please contact us to place your order.</div>
            ) : (
              <>
                <Select label="County" value={form.countyId} onChange={set('countyId')} required>
                  <option value="">Select county</option>
                  {counties.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {formatKES(c.deliveryFee)} delivery
                    </option>
                  ))}
                </Select>
                <div className="form-row">
                  <TextInput label="Town / Area" value={form.town} onChange={set('town')} required />
                  <TextInput label="Street / Building / Estate" value={form.street} onChange={set('street')} required />
                </div>
                <TextInput label="Landmark (optional)" value={form.landmark} onChange={set('landmark')} placeholder="Near..." />
              </>
            )}
          </section>

          <section className="card checkout-step">
            <h2>
              <span className="step-num">3</span> Payment method
            </h2>
            <div className="pay-options">
              <label className={`pay-option ${method === 'mpesa' ? 'selected' : ''} ${!mpesaAvailable ? 'disabled' : ''}`}>
                <input type="radio" name="pay" checked={method === 'mpesa'} disabled={!mpesaAvailable} onChange={() => setMethod('mpesa')} />
                <PhoneIcon />
                <div>
                  <strong>M-Pesa</strong>
                  <span className="muted small">{mpesaAvailable ? 'Get an STK prompt on your phone' : 'Temporarily unavailable'}</span>
                </div>
              </label>
              <label className={`pay-option ${method === 'cod' ? 'selected' : ''}`}>
                <input type="radio" name="pay" checked={method === 'cod'} onChange={() => setMethod('cod')} />
                <CashIcon />
                <div>
                  <strong>Cash on delivery</strong>
                  <span className="muted small">Pay when your order arrives</span>
                </div>
              </label>
            </div>
            <TextArea label="Order note (optional)" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Delivery instructions, preferred time..." />
          </section>
        </div>

        <aside className="card summary">
          <h2>Order summary</h2>
          <ul className="summary-lines">
            {cart.lines.map((l) => {
              const p = allProblems.find((x) => x.productId === l.productId);
              return (
                <li key={l.productId}>
                  <span className="summary-img">
                    <ProductImage src={l.image} alt="" />
                    <span className="summary-qty">{l.quantity}</span>
                  </span>
                  <span className="summary-name">
                    {l.name}
                    {p && <span className="field-error">{p.message}</span>}
                  </span>
                  <span>{formatKES(l.price * l.quantity)}</span>
                </li>
              );
            })}
          </ul>
          <div className="row-between">
            <span>Subtotal</span>
            <span>{formatKES(cart.subtotal)}</span>
          </div>
          <div className="row-between">
            <span>Delivery {selectedCounty ? `to ${selectedCounty.name}` : ''}</span>
            <span>{selectedCounty ? formatKES(deliveryFee) : '—'}</span>
          </div>
          <hr />
          <div className="row-between total">
            <span>Total</span>
            <strong>{formatKES(cart.subtotal + (selectedCounty ? deliveryFee : 0))}</strong>
          </div>
          <p className="muted small">Prices and delivery fee are confirmed when you place the order.</p>
          {error && <div className="alert alert-error">{error}</div>}
          {allProblems.length > 0 && (
            <Link to="/cart" className="btn btn-outline btn-block">
              Review bag
            </Link>
          )}
          <button className="btn btn-primary btn-block btn-lg" disabled={placing || allProblems.length > 0 || counties.length === 0} onClick={placeOrder}>
            {placing ? 'Placing order...' : method === 'mpesa' ? 'Place order & pay' : 'Place order'}
          </button>
        </aside>
      </div>
    </div>
  );
}
