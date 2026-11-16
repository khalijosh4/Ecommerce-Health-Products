import { Link } from 'react-router-dom';
import type { Product } from '../api/types';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { useWishlist } from '../context/WishlistContext';
import { HeartIcon } from './Icons';
import { Price, ProductImage } from './ui';

export default function ProductCard({ product }: { product: Product }) {
  const cart = useCart();
  const toast = useToast();
  const wishlist = useWishlist();
  const saved = wishlist.has(product.id);
  const onSale = product.compareAtPrice != null && product.compareAtPrice > product.price;
  const pct = onSale ? Math.round((1 - product.price / product.compareAtPrice!) * 100) : 0;
  const lowStock = product.inStock && product.stockQuantity <= product.lowStockThreshold;

  return (
    <article className="product-card">
      <div className="product-card-media">
        <Link to={`/product/${product.slug}`} aria-label={product.name}>
          <ProductImage src={product.image} alt={product.name} />
        </Link>
        <div className="product-card-tags">
          {onSale && <span className="tag tag-sale">−{pct}%</span>}
          {!product.inStock && <span className="tag tag-muted">Sold out</span>}
          {lowStock && <span className="tag tag-warn">Only {product.stockQuantity} left</span>}
        </div>
        <button
          className={`wish-btn ${saved ? 'saved' : ''}`}
          onClick={() => wishlist.toggle(product.id)}
          aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
          aria-pressed={saved}
        >
          <HeartIcon size={18} filled={saved} />
        </button>
        {product.inStock && (
          <button
            className="quick-add"
            onClick={() => {
              cart.add(product);
              toast.success(`${product.name} added to your bag`);
            }}
          >
            Add to bag
          </button>
        )}
      </div>
      <div className="product-card-body">
        {product.category && <span className="product-card-cat">{product.category.name}</span>}
        <h3 className="product-card-title">
          <Link to={`/product/${product.slug}`}>{product.name}</Link>
        </h3>
        {product.sizeLabel && <span className="product-card-size">{product.sizeLabel}</span>}
        <Price price={product.price} compareAt={product.compareAtPrice} />
      </div>
    </article>
  );
}
