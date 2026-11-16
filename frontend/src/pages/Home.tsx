import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import type { Category, Product } from '../api/types';
import ProductCard from '../components/ProductCard';
import { ChevronRight, LeafIcon, PhoneIcon, ShieldIcon, TruckIcon } from '../components/Icons';
import { ProductImage, Spinner } from '../components/ui';
import { STORE, useDocumentTitle } from '../lib/format';

const CATEGORY_STYLES = ['cat-sun', 'cat-rose', 'cat-sage', 'cat-sky', 'cat-sand'];

export default function Home() {
  useDocumentTitle();
  const [featured, setFeatured] = useState<Product[] | null>(null);
  const [sale, setSale] = useState<Product[]>([]);
  const [newest, setNewest] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  useEffect(() => {
    api.get<{ products: Product[] }>('/products', { featured: 'true', limit: 8, sort: 'popular' }).then((r) => setFeatured(r.products)).catch(() => setFeatured([]));
    api.get<{ products: Product[] }>('/products', { onSale: 'true', limit: 4 }).then((r) => setSale(r.products)).catch(() => undefined);
    api.get<{ products: Product[] }>('/products', { sort: 'newest', limit: 4 }).then((r) => setNewest(r.products)).catch(() => undefined);
    api.get<{ categories: Category[] }>('/categories').then((r) => setCategories(r.categories)).catch(() => undefined);
  }, []);

  const heroProducts = (featured ?? []).filter((p) => p.image).slice(0, 3);

  return (
    <>
      <section className="hero">
        <div className="container hero-inner">
          <div className="hero-copy">
            <span className="eyebrow">
              <LeafIcon size={16} /> Wellness essentials
            </span>
            <h1>
              Feel your best,
              <br />
              <em>every day.</em>
            </h1>
            <p className="hero-lead">
              Supplements, skincare, herbal and everyday wellness products — carefully selected and delivered to your door anywhere in Kenya.
            </p>
            <div className="hero-ctas">
              <Link to="/shop" className="btn btn-primary btn-lg">
                Shop now
              </Link>
              {categories[0] && (
                <Link to={`/shop/${categories[0].slug}`} className="btn btn-outline btn-lg">
                  Explore {categories[0].name.split(' ')[0]}
                </Link>
              )}
            </div>
            <ul className="hero-points">
              <li>
                <PhoneIcon size={18} /> Pay with M-Pesa
              </li>
              <li>
                <TruckIcon size={18} /> 47-county delivery
              </li>
              <li>
                <ShieldIcon size={18} /> Secure checkout
              </li>
            </ul>
          </div>
          <div className="hero-visual" aria-hidden="true">
            <div className="hero-blob" />
            {heroProducts.map((p, i) => (
              <Link key={p.id} to={`/product/${p.slug}`} className={`hero-tile hero-tile-${i}`} tabIndex={-1}>
                <ProductImage src={p.image} alt="" />
              </Link>
            ))}
            {heroProducts.length === 0 && (
              <div className="hero-tile hero-tile-0 hero-tile-empty">
                <LeafIcon size={64} />
              </div>
            )}
          </div>
        </div>
      </section>

      {categories.length > 0 && (
        <section className="section container">
          <div className="section-head">
            <h2>Shop by category</h2>
            <Link to="/shop" className="link-arrow">
              View all <ChevronRight size={16} />
            </Link>
          </div>
          <div className="category-grid">
            {categories.map((c, i) => (
              <Link key={c.id} to={`/shop/${c.slug}`} className={`category-tile ${CATEGORY_STYLES[i % CATEGORY_STYLES.length]}`}>
                <div>
                  <h3>{c.name}</h3>
                  {c.description && <p>{c.description}</p>}
                </div>
                <span className="category-count">
                  {c.productCount} product{c.productCount === 1 ? '' : 's'} <ChevronRight size={16} />
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="section container">
        <div className="section-head">
          <h2>Bestsellers & favourites</h2>
          <Link to="/shop?sort=popular" className="link-arrow">
            Shop bestsellers <ChevronRight size={16} />
          </Link>
        </div>
        {featured === null ? (
          <Spinner />
        ) : featured.length === 0 ? (
          <p className="muted">Products will appear here soon.</p>
        ) : (
          <div className="product-grid">
            {featured.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>

      <section className="promo-band">
        <div className="container promo-inner">
          <div>
            <span className="eyebrow light">Simple, safe payments</span>
            <h2>Checkout in seconds with M-Pesa</h2>
            <p>Get a payment prompt straight to your phone — or choose cash on delivery if you prefer.</p>
          </div>
          <Link to="/shop" className="btn btn-light btn-lg">
            Start shopping
          </Link>
        </div>
      </section>

      {sale.length > 0 && (
        <section className="section container">
          <div className="section-head">
            <h2>Special offers</h2>
            <Link to="/shop?onSale=true" className="link-arrow">
              All offers <ChevronRight size={16} />
            </Link>
          </div>
          <div className="product-grid">
            {sale.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      {newest.length > 0 && (
        <section className="section container">
          <div className="section-head">
            <h2>New arrivals</h2>
            <Link to="/shop?sort=newest" className="link-arrow">
              See what’s new <ChevronRight size={16} />
            </Link>
          </div>
          <div className="product-grid">
            {newest.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      <section className="section container">
        <div className="values">
          <div>
            <h3>Carefully selected</h3>
            <p>We stock products from suppliers we know, with product details provided by the manufacturer.</p>
          </div>
          <div>
            <h3>Delivered nationwide</h3>
            <p>From Nairobi to Turkana — clear delivery fees and estimated times for every county.</p>
          </div>
          <div>
            <h3>Here to help</h3>
            <p>Questions about an order? Track it from your account or get in touch with the {STORE.name} team.</p>
          </div>
        </div>
      </section>
    </>
  );
}
