import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, ApiError, errorMessage } from '../api/client';
import type { Address, OrderDetail, QuoteProblem } from '../api/types';
import AddressForm from '../components/AddressForm';
import { CashIcon, PhoneIcon } from '../components/Icons';
import MpesaPay from '../components/MpesaPay';
import { PageLoader, ProductImage, TextArea } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { formatKES, formatPhone, useDocumentTitle } from '../lib/format';
import { useCartQuote } from './Cart';

export default function Checkout() {
  useDocumentTitle('Checkout');
  const { user } = useAuth();
  const cart = useCart();
  const toast = useToast();
  const navigate = useNavigate();
  const quoteProblems = useCartQuote();

  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [addressId, setAddressId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [method, setMethod] = useState<'mpesa' | 'cod'>('mpesa');
  const [mpesaAvailable, setMpesaAvailable] = useState(true);
  const [note, setNote] = useState('');
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState('');
  const [problems, setProblems] = useState<QuoteProblem[]>([]);
  const [order, setOrder] = useState<OrderDetail | null>(null);

  useEffect(() => {
    api
      .get<{ addresses: Address[] }>('/account/addresses')
      .then((r) => {
        setAddresses(r.addresses);
        setAddressId(r.addresses.find((a) => a.isDefault)?.id ?? r.addresses[0]?.id ?? null);
        setAdding(r.addresses.length === 0);
      })
      .catch(() => setAddresses([]));
    api
      .get<{ available: boolean }>('/payments/mpesa/config')
      .then((r) => {
        setMpesaAvailable(r.available);
        if (!r.available) setMethod('cod');
      })
      .catch(() => undefined);
  }, []);

  if (!order && cart.lines.length === 0) return <Navigate to="/cart" replace />;
  if (addresses === null) return <PageLoader />;

  const address = addresses.find((a) => a.id === addressId) ?? null;
  const deliveryFee = address?.deliveryFee ?? 0;
  const allProblems = problems.length ? problems : quoteProblems;

  const placeOrder = async () => {
    if (!address) {
      setError('Please add or choose a delivery address.');
      return;
    }
    setPlacing(true);
    setError('');
    setProblems([]);
    try {
      const r = await api.post<{ order: OrderDetail }>('/orders', {
        items: cart.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
        addressId: address.id,
        paymentMethod: method,
        note: note.trim() || null,
      });
      cart.clear();
      if (method === 'cod') {
        toast.success('Order placed! We’ll be in touch about delivery.');
        navigate(`/account/orders/${r.order.orderNumber}?placed=1`, { replace: true });
      } else {
        setOrder(r.order);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      if (err instanceof ApiError && Array.isArray(err.details)) setProblems(err.details as QuoteProblem[]);
      setError(errorMessage(err));
    } finally {
      setPlacing(false);
    }
  };

  // Order created with M-Pesa: show payment step.
  if (order) {
    return (
      <div className="container section narrow">
        <h1 className="page-title">Complete your payment</h1>
        <p className="muted">
          Your order <strong>{order.orderNumber}</strong> has been reserved. Pay now to confirm it.
        </p>
        <MpesaPay
          orderNumber={order.orderNumber}
          amount={order.total}
          defaultPhone={address?.phone ?? user?.phone}
          onPaid={() => {
            toast.success('Payment received — thank you!');
            navigate(`/account/orders/${order.orderNumber}?placed=1`, { replace: true });
          }}
        />
        <p className="muted small center">
          Prefer to pay later? You can complete payment from <Link to={`/account/orders/${order.orderNumber}`}>your order page</Link>. Unpaid orders are released after a while.
        </p>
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
              <span className="step-num">1</span> Delivery address
            </h2>
            {addresses.length > 0 && !adding && (
              <div className="address-options">
                {addresses.map((a) => (
                  <label key={a.id} className={`address-option ${a.id === addressId ? 'selected' : ''}`}>
                    <input type="radio" name="address" checked={a.id === addressId} onChange={() => setAddressId(a.id)} />
                    <div>
                      <strong>
                        {a.recipientName} {a.label && <span className="tag tag-muted">{a.label}</span>}
                      </strong>
                      <span>
                        {a.street}, {a.town}, {a.county}
                      </span>
                      <span className="muted small">
                        {formatPhone(a.phone)} · Delivery {formatKES(a.deliveryFee ?? 0)}
                      </span>
                    </div>
                  </label>
                ))}
                <button className="link-btn" onClick={() => setAdding(true)}>
                  + Add a new address
                </button>
              </div>
            )}
            {adding && (
              <AddressForm
                defaultName={user ? `${user.firstName} ${user.lastName}` : ''}
                defaultPhone={user?.phone}
                submitLabel="Use this address"
                onCancel={addresses.length ? () => setAdding(false) : undefined}
                onSaved={(list) => {
                  setAddresses(list);
                  const newest = [...list].sort((a, b) => b.id - a.id)[0];
                  setAddressId(newest?.id ?? null);
                  setAdding(false);
                }}
              />
            )}
          </section>

          <section className="card checkout-step">
            <h2>
              <span className="step-num">2</span> Payment method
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
            <TextArea label="Order note (optional)" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Delivery instructions, preferred time…" />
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
            <span>Delivery {address ? `to ${address.county}` : ''}</span>
            <span>{address ? formatKES(deliveryFee) : '—'}</span>
          </div>
          <hr />
          <div className="row-between total">
            <span>Total</span>
            <strong>{formatKES(cart.subtotal + deliveryFee)}</strong>
          </div>
          <p className="muted small">Final prices and any free-delivery offer are confirmed when you place the order.</p>
          {error && <div className="alert alert-error">{error}</div>}
          {allProblems.length > 0 && (
            <Link to="/cart" className="btn btn-outline btn-block">
              Review bag
            </Link>
          )}
          <button className="btn btn-primary btn-block btn-lg" disabled={placing || !address || adding || allProblems.length > 0} onClick={placeOrder}>
            {placing ? 'Placing order…' : method === 'mpesa' ? 'Place order & pay' : 'Place order'}
          </button>
        </aside>
      </div>
    </div>
  );
}
