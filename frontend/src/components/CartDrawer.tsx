import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { formatKES } from '../lib/format';
import { BagIcon, CloseIcon, TrashIcon } from './Icons';
import { EmptyState, ProductImage, QuantityInput } from './ui';

export default function CartDrawer() {
  const cart = useCart();
  const navigate = useNavigate();

  useEffect(() => {
    if (!cart.isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cart.close();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [cart.isOpen, cart]);

  return (
    <>
      <div className={`drawer-backdrop ${cart.isOpen ? 'open' : ''}`} onClick={cart.close} aria-hidden="true" />
      <aside className={`drawer ${cart.isOpen ? 'open' : ''}`} aria-label="Shopping bag" aria-hidden={!cart.isOpen}>
        <div className="drawer-head">
          <h2>Your bag {cart.count > 0 && <span className="muted">({cart.count})</span>}</h2>
          <button className="icon-btn" onClick={cart.close} aria-label="Close bag">
            <CloseIcon />
          </button>
        </div>
        {cart.lines.length === 0 ? (
          <div className="drawer-body">
            <EmptyState
              icon={<BagIcon size={36} />}
              title="Your bag is empty"
              text="Browse our range and add something you love."
              action={
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    cart.close();
                    navigate('/shop');
                  }}
                >
                  Start shopping
                </button>
              }
            />
          </div>
        ) : (
          <>
            <ul className="drawer-body drawer-lines">
              {cart.lines.map((l) => (
                <li key={l.productId} className="drawer-line">
                  <Link to={`/product/${l.slug}`} onClick={cart.close} className="drawer-line-img">
                    <ProductImage src={l.image} alt={l.name} />
                  </Link>
                  <div className="drawer-line-info">
                    <Link to={`/product/${l.slug}`} onClick={cart.close} className="drawer-line-name">
                      {l.name}
                    </Link>
                    {l.sizeLabel && <span className="muted small">{l.sizeLabel}</span>}
                    <div className="drawer-line-row">
                      <QuantityInput size="sm" value={l.quantity} max={Math.max(1, Math.min(99, l.stockQuantity))} onChange={(n) => cart.setQuantity(l.productId, n)} />
                      <strong>{formatKES(l.price * l.quantity)}</strong>
                    </div>
                  </div>
                  <button className="icon-btn subtle" onClick={() => cart.remove(l.productId)} aria-label={`Remove ${l.name}`}>
                    <TrashIcon size={18} />
                  </button>
                </li>
              ))}
            </ul>
            <div className="drawer-foot">
              <div className="row-between">
                <span>Subtotal</span>
                <strong>{formatKES(cart.subtotal)}</strong>
              </div>
              <p className="muted small">Delivery fee is calculated at checkout based on your county.</p>
              <button
                className="btn btn-primary btn-block"
                onClick={() => {
                  cart.close();
                  navigate('/checkout');
                }}
              >
                Proceeed To Payment
              </button>
              <button
                className="btn btn-ghost btn-block"
                onClick={() => {
                  cart.close();
                  navigate('/cart');
                }}
              >
                View bag
              </button>
            </div>
          </>
        )}
      </aside>
    </>
  );
}
