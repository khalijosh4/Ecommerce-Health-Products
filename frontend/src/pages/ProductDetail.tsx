import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, errorMessage } from '../api/client';
import type { Product } from '../api/types';
import ProductCard from '../components/ProductCard';
import { HeartIcon, PhoneIcon, ShieldIcon, TruckIcon } from '../components/Icons';
import { EmptyState, ErrorState, PageLoader, Price, ProductImage, QuantityInput } from '../components/ui';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { useWishlist } from '../context/WishlistContext';
import { useDocumentTitle } from '../lib/format';

export default function ProductDetail() {
  const { slug } = useParams();
  const [product, setProduct] = useState<Product | null>(null);
  const [related, setRelated] = useState<Product[]>([]);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [activeImage, setActiveImage] = useState(0);
  const [qty, setQty] = useState(1);
  const [tab, setTab] = useState<'description' | 'ingredients' | 'usage' | 'warnings'>('description');
  const [reload, setReload] = useState(0);
  const cart = useCart();
  const toast = useToast();
  const wishlist = useWishlist();

  useDocumentTitle(product?.name);

  useEffect(() => {
    setProduct(null);
    setError(null);
    setActiveImage(0);
    setQty(1);
    setTab('description');
    api
      .get<{ product: Product; related: Product[] }>(`/products/${encodeURIComponent(slug || '')}`)
      .then((r) => {
        setProduct(r.product);
        setRelated(r.related);
      })
      .catch((e) => setError({ status: e instanceof ApiError ? e.status : 0, message: errorMessage(e) }));
  }, [slug, reload]);

  if (error?.status === 404) {
    return (
      <div className="container section">
        <EmptyState
          title="Product not found"
          text="It may have been removed or is no longer available."
          action={
            <Link to="/shop" className="btn btn-primary">
              Continue shopping
            </Link>
          }
        />
      </div>
    );
  }
  if (error) return <div className="container section"><ErrorState message={error.message} onRetry={() => setReload((n) => n + 1)} /></div>;
  if (!product) return <PageLoader />;

  const images = product.images.length ? product.images : [{ id: 0, url: product.image || '', altText: product.name }];
  const saved = wishlist.has(product.id);
  const inCart = cart.lines.find((l) => l.productId === product.id)?.quantity ?? 0;
  const maxQty = Math.max(1, Math.min(99, product.stockQuantity - inCart));
  const canAdd = product.inStock && product.stockQuantity - inCart > 0;

  const tabs = [
    ['description', 'Description', product.description || product.shortDescription],
    ['ingredients', 'Ingredients', product.ingredients],
    ['usage', 'How to use', product.usageInfo],
    ['warnings', 'Warnings', product.warnings],
  ].filter(([, , content]) => !!content) as [typeof tab, string, string][];

  return (
    <div className="container pdp">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link to="/">Home</Link> / <Link to="/shop">Shop</Link>
        {product.category && (
          <>
            {' '}
            / <Link to={`/shop/${product.category.slug}`}>{product.category.name}</Link>
          </>
        )}
      </nav>

      <div className="pdp-grid">
        <div className="pdp-gallery">
          <div className="pdp-main-image">
            <ProductImage src={images[activeImage]?.url || null} alt={images[activeImage]?.altText || product.name} />
          </div>
          {images.length > 1 && (
            <div className="pdp-thumbs">
              {images.map((img, i) => (
                <button key={img.id} className={i === activeImage ? 'active' : ''} onClick={() => setActiveImage(i)} aria-label={`Show image ${i + 1}`}>
                  <ProductImage src={img.url} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="pdp-info">
          {product.brand && <span className="eyebrow">{product.brand}</span>}
          <h1>{product.name}</h1>
          {product.sizeLabel && <p className="muted">{product.sizeLabel}</p>}
          <Price price={product.price} compareAt={product.compareAtPrice} size="lg" />

          <p className={`stock ${product.inStock ? (product.stockQuantity <= product.lowStockThreshold ? 'low' : 'ok') : 'out'}`}>
            {!product.inStock
              ? 'Out of stock'
              : product.stockQuantity <= product.lowStockThreshold
                ? `Hurry — only ${product.stockQuantity} left`
                : 'In stock, ready to ship'}
          </p>

          {product.shortDescription && <p className="pdp-short">{product.shortDescription}</p>}

          <div className="pdp-actions">
            {canAdd && <QuantityInput value={Math.min(qty, maxQty)} max={maxQty} onChange={setQty} />}
            <button
              className="btn btn-primary btn-lg pdp-add"
              disabled={!canAdd}
              onClick={() => {
                cart.add(product, Math.min(qty, maxQty));
                toast.success('Added to your bag');
                cart.open();
              }}
            >
              {!product.inStock ? 'Sold out' : !canAdd ? 'All stock in your bag' : 'Add to bag'}
            </button>
            <button className={`btn btn-outline btn-lg icon-only ${saved ? 'saved' : ''}`} onClick={() => wishlist.toggle(product.id)} aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'} aria-pressed={saved}>
              <HeartIcon filled={saved} />
            </button>
          </div>

          <ul className="pdp-perks">
            <li>
              <TruckIcon size={20} /> Delivery to all 47 counties — fee shown at checkout
            </li>
            <li>
              <PhoneIcon size={20} /> Pay securely with M-Pesa or cash on delivery
            </li>
            <li>
              <ShieldIcon size={20} /> SKU {product.sku}
            </li>
          </ul>

          {tabs.length > 0 && (
            <div className="pdp-tabs">
              <div className="tab-list" role="tablist">
                {tabs.map(([key, label]) => (
                  <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="tab-panel" role="tabpanel">
                {(tabs.find(([k]) => k === tab) ?? tabs[0])[2]
                  .split(/\n+/)
                  .map((para, i) => (
                    <p key={i}>{para}</p>
                  ))}
              </div>
            </div>
          )}
          <p className="disclaimer">
            Product information is supplied by the manufacturer. Always read the label, and consult a qualified health professional if you are pregnant, nursing, taking medication or have a medical condition.
          </p>
        </div>
      </div>

      {related.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>You may also like</h2>
          </div>
          <div className="product-grid">
            {related.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
