import { useEffect, useState, type FormEvent } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import type { Category } from '../api/types';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useWishlist } from '../context/WishlistContext';
import { STORE } from '../lib/format';
import CartDrawer from './CartDrawer';
import { BagIcon, CloseIcon, FacebookIcon, HeartIcon, MenuIcon, PhoneIcon, SearchIcon, ShieldIcon, TikTokIcon, TruckIcon, UserIcon, XIcon, YouTubeIcon } from './Icons';
import { PageLoader } from './ui';

function useCategories() {
  const [cats, setCats] = useState<Category[]>([]);
  useEffect(() => {
    api.get<{ categories: Category[] }>('/categories').then((r) => setCats(r.categories)).catch(() => setCats([]));
  }, []);
  return cats;
}

function Header({ categories }: { categories: Category[] }) {
  const { user, isStaff } = useAuth();
  const cart = useCart();
  const wishlist = useWishlist();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState('');
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
    setSearchOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    navigate(term ? `/shop?q=${encodeURIComponent(term)}` : '/shop');
  };

  return (
    <>
      <div className="announcement" aria-label="Store announcement">
        <div className="announcement-track">
          <span className="announcement-item">
            <TruckIcon size={16} />Delivery  is done Countrywide ·  &nbsp;&nbsp;&nbsp; Feel Better. Look Better. Live Better.

          </span>
          <span className="announcement-item" aria-hidden="true">
            <TruckIcon size={16} /> Delivery is done Countrywide ·  &nbsp;&nbsp;&nbsp; Feel Better. Look Better. Live Better.

          </span>
        </div>
      </div>
      <header className={`site-header ${scrolled ? 'scrolled' : ''}`}>
        <div className="container header-inner">
          <button className="icon-btn mobile-only" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <MenuIcon />
          </button>
          <Link to="/" className="logo" aria-label={`${STORE.name} home`}>
            <img src="/mzima-logo.jfif" alt={STORE.name} className="logo-img" />
          </Link>
          <nav className="main-nav desktop-only" aria-label="Main">
            <NavLink to="/shop" end>
              Shop all
            </NavLink>
            {categories.slice(0, 4).map((c) => (
              <NavLink key={c.id} to={`/shop/${c.slug}`}>
                {c.name}
              </NavLink>
            ))}
            <NavLink to="/talk-to-doc">Talk To Doc</NavLink>
          </nav>
          <div className="header-actions">
            <button className="icon-btn" onClick={() => setSearchOpen((s) => !s)} aria-label="Search" aria-expanded={searchOpen}>
              <SearchIcon />
            </button>
            {isStaff && (
              <Link to="/admin" className="admin-pill desktop-only">
                Admin
              </Link>
            )}
            <Link to={user ? '/account' : '/login'} className="icon-btn" aria-label={user ? 'My account' : 'Sign in'}>
              <UserIcon />
            </Link>
            <Link to="/wishlist" className="icon-btn has-count desktop-only" aria-label="Wishlist">
              <HeartIcon />
              {wishlist.items.length > 0 && <span className="count">{wishlist.items.length}</span>}
            </Link>
            <button className="icon-btn has-count" onClick={cart.open} aria-label={`Bag, ${cart.count} items`}>
              <BagIcon />
              {cart.count > 0 && <span className="count">{cart.count}</span>}
            </button>
          </div>
        </div>
        <div className={`search-bar ${searchOpen ? 'open' : ''}`}>
          <form className="container search-form" onSubmit={submit} role="search">
            <SearchIcon size={20} />
            <input
              type="search"
              placeholder="Search vitamins, skincare, herbal teas…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search products"
              autoFocus={searchOpen}
              maxLength={100}
            />
            <button className="btn btn-primary btn-sm" type="submit">
              Search
            </button>
          </form>
        </div>
      </header>

      <div className={`drawer-backdrop ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen(false)} aria-hidden="true" />
      <aside className={`drawer drawer-left ${menuOpen ? 'open' : ''}`} aria-label="Menu" aria-hidden={!menuOpen}>
        <div className="drawer-head">
          <Link to="/" className="logo" aria-label={`${STORE.name} home`}>
            <img src="/mzima-logo.jfif" alt={STORE.name} className="logo-img" />
          </Link>
          <button className="icon-btn" onClick={() => setMenuOpen(false)} aria-label="Close menu">
            <CloseIcon />
          </button>
        </div>
        <nav className="mobile-nav drawer-body">
          <NavLink to="/shop" end>
            Shop all
          </NavLink>
          {categories.map((c) => (
            <NavLink key={c.id} to={`/shop/${c.slug}`}>
              {c.name}
            </NavLink>
          ))}
          <NavLink to="/talk-to-doc">Talk To Doc</NavLink>
          <hr />
          <NavLink to="/wishlist">Wishlist</NavLink>
          <NavLink to={user ? '/account' : '/login'}>{user ? 'My account' : 'Sign in / Register'}</NavLink>
          {user && <NavLink to="/account/orders">My orders</NavLink>}
          {isStaff && <NavLink to="/admin">Admin dashboard</NavLink>}
          <NavLink to="/delivery">Delivery & returns</NavLink>
        </nav>
      </aside>
    </>
  );
}

const SOCIAL_LINKS = [
  { name: 'Facebook', href: 'https://www.facebook.com/stephen.gachoki.3', className: 'social-facebook', Icon: FacebookIcon },
  { name: 'X', href: 'https://x.com/SteveBlessing1', className: 'social-x', Icon: XIcon },
  { name: 'TikTok', href: 'https://vt.tiktok.com/ZSGvkBq7C/', className: 'social-tiktok', Icon: TikTokIcon },
  { name: 'YouTube', href: 'https://youtube.com/@steveblessingworshiper6040?si=BB7XShUZ-asYbjid', className: 'social-youtube', Icon: YouTubeIcon },
] as const;

function Footer({ categories }: { categories: Category[] }) {
  return (
    <footer className="site-footer">
      <div className="container trust-row">
        <div>
          <TruckIcon />
          <div>
            <strong>Kenya-wide delivery</strong>
            <span>All 47 counties</span>
          </div>
        </div>
        <div>
          <PhoneIcon />
          <div>
            <strong>M-Pesa & cash on delivery</strong>
            <span>Pay the way that suits you</span>
          </div>
        </div>
        <div>
          <ShieldIcon />
          <div>
            <strong>Secure checkout</strong>
            <span>Your details stay private</span>
          </div>
        </div>
      </div>
      <div className="container footer-grid">
        <div>
          <Link to="/" className="logo logo-light" aria-label={`${STORE.name} home`}>
            <img src="/mzima-logo.jfif" alt={STORE.name} className="logo-img" />
          </Link>
          <p className="footer-tagline">{STORE.tagline}</p>
          {STORE.phone && <p>Call / WhatsApp: {STORE.phone}</p>}
          {STORE.email && <p>{STORE.email}</p>}
          <div className="footer-social">
            <span className="footer-social-label">Follow us</span>
            <div className="social-links">
              {SOCIAL_LINKS.map(({ name, href, className, Icon }) => (
                <a
                  key={name}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={name}
                  className={`social-link ${className}`}
                >
                  <Icon size={18} />
                </a>
              ))}
            </div>
          </div>
        </div>
        <div>
          <h4>Shop</h4>
          <Link to="/shop">All products</Link>
          {categories.map((c) => (
            <Link key={c.id} to={`/shop/${c.slug}`}>
              {c.name}
            </Link>
          ))}
        </div>
        <div>
          <h4>Help</h4>
          <Link to="/talk-to-doc">Talk To Doc</Link>
          <Link to="/delivery">Delivery & returns</Link>
          <Link to="/account/orders">Track an order</Link>
          <Link to="/account">My account</Link>
        </div>
      </div>
      <div className="container footer-bottom">
        <span>
          © {new Date().getFullYear()} {STORE.name}. Prices in KES.
        </span>
        <span className="muted">Product information is provided by manufacturers. Consult a qualified health professional before use.</span>
      </div>
    </footer>
  );
}

export function StoreLayout() {
  const categories = useCategories();
  const location = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  return (
    <div className="site">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Header categories={categories} />
      <main id="main" className="site-main">
        <Outlet />
      </main>
      <Footer categories={categories} />
      <CartDrawer />
      <a
        href="https://wa.me/254729580901?text=Hello%20Mzima%20Wellness%2C%20I%20would%20like%20to%20make%20an%20enquiry."
        className="whatsapp-float"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Chat with us on WhatsApp"
        title="Chat with us on WhatsApp"
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
        </svg>
      </a>
    </div>
  );
}

export function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

export function RequireStaff() {
  const { user, loading, isStaff } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!isStaff) return <Navigate to="/" replace />;
  return <Outlet />;
}
