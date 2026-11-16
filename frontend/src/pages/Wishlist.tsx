import { Link } from 'react-router-dom';
import { HeartIcon } from '../components/Icons';
import ProductCard from '../components/ProductCard';
import { EmptyState, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useWishlist } from '../context/WishlistContext';
import { useDocumentTitle } from '../lib/format';

export default function Wishlist() {
  useDocumentTitle('Wishlist');
  const { user } = useAuth();
  const wishlist = useWishlist();

  return (
    <div className="container section">
      <h1 className="page-title">Wishlist</h1>
      {!user ? (
        <EmptyState
          icon={<HeartIcon size={40} />}
          title="Save your favourites"
          text="Sign in to keep a wishlist you can come back to on any device."
          action={
            <Link to="/login" state={{ from: '/wishlist' }} className="btn btn-primary">
              Sign in
            </Link>
          }
        />
      ) : wishlist.loading ? (
        <Spinner />
      ) : wishlist.items.length === 0 ? (
        <EmptyState
          icon={<HeartIcon size={40} />}
          title="Your wishlist is empty"
          text="Tap the heart on any product to save it here."
          action={
            <Link to="/shop" className="btn btn-primary">
              Browse products
            </Link>
          }
        />
      ) : (
        <div className="product-grid">
          {wishlist.items.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      )}
    </div>
  );
}
