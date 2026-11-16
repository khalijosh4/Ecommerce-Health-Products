import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { QuoteProblem } from '../api/types';
import { BagIcon, TrashIcon } from '../components/Icons';
import { EmptyState, ProductImage, QuantityInput } from '../components/ui';
import { useCart } from '../context/CartContext';
import { formatKES, useDocumentTitle } from '../lib/format';

interface Quote {
  lines: { productId: number; unitPrice: number; quantity: number }[];
  subtotal: number;
  problems: QuoteProblem[];
}

/** Re-prices the cart against the server whenever it changes. */
export function useCartQuote() {
  const cart = useCart();
  const [problems, setProblems] = useState<QuoteProblem[]>([]);
  const key = cart.lines.map((l) => `${l.productId}:${l.quantity}`).join(',');

  useEffect(() => {
    if (!cart.lines.length) {
      setProblems([]);
      return;
    }
    const ctrl = { cancelled: false };
    api
      .post<Quote>('/cart/quote', { items: cart.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })) })
      .then((q) => {
        if (ctrl.cancelled) return;
        setProblems(q.problems);
        cart.sync([
          ...q.lines.map((l) => ({ productId: l.productId, price: l.unitPrice })),
          ...q.problems.filter((p) => p.available != null).map((p) => ({ productId: p.productId, stockQuantity: p.available })),
        ]);
      })
      .catch(() => undefined);
    return () => {
      ctrl.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return problems;
}

export default function Cart() {
  useDocumentTitle('Your bag');
  const cart = useCart();
  const navigate = useNavigate();
  const problems = useCartQuote();
  const problemFor = (id: number) => problems.find((p) => p.productId === id);

  if (!cart.lines.length) {
    return (
      <div className="container section">
        <EmptyState
          icon={<BagIcon size={40} />}
          title="Your bag is empty"
          text="Looks like you haven’t added anything yet."
          action={
            <Link to="/shop" className="btn btn-primary">
              Start shopping
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="container section">
      <h1 className="page-title">Your bag</h1>
      <div className="cart-layout">
        <ul className="cart-lines card">
          {cart.lines.map((l) => {
            const problem = problemFor(l.productId);
            return (
              <li key={l.productId} className="cart-line">
                <Link to={`/product/${l.slug}`} className="cart-line-img">
                  <ProductImage src={l.image} alt={l.name} />
                </Link>
                <div className="cart-line-info">
                  <Link to={`/product/${l.slug}`} className="cart-line-name">
                    {l.name}
                  </Link>
                  {l.sizeLabel && <span className="muted small">{l.sizeLabel}</span>}
                  <span className="muted small">{formatKES(l.price)} each</span>
                  {problem && <span className="field-error">{problem.message}</span>}
                  <div className="cart-line-controls">
                    <QuantityInput size="sm" value={l.quantity} max={Math.max(1, Math.min(99, l.stockQuantity))} onChange={(n) => cart.setQuantity(l.productId, n)} />
                    <button className="link-btn danger" onClick={() => cart.remove(l.productId)}>
                      <TrashIcon size={16} /> Remove
                    </button>
                  </div>
                </div>
                <strong className="cart-line-total">{formatKES(l.price * l.quantity)}</strong>
              </li>
            );
          })}
        </ul>
        <aside className="card summary">
          <h2>Order summary</h2>
          <div className="row-between">
            <span>Subtotal ({cart.count} item{cart.count === 1 ? '' : 's'})</span>
            <strong>{formatKES(cart.subtotal)}</strong>
          </div>
          <div className="row-between muted">
            <span>Delivery</span>
            <span>Calculated at checkout</span>
          </div>
          <hr />
          <div className="row-between total">
            <span>Estimated total</span>
            <strong>{formatKES(cart.subtotal)}</strong>
          </div>
          {problems.length > 0 && <p className="field-error">Please fix the items marked above before checking out.</p>}
          <button className="btn btn-primary btn-block btn-lg" disabled={problems.length > 0} onClick={() => navigate('/checkout')}>
            Proceed to checkout
          </button>
          <Link to="/shop" className="btn btn-ghost btn-block">
            Continue shopping
          </Link>
        </aside>
      </div>
    </div>
  );
}
