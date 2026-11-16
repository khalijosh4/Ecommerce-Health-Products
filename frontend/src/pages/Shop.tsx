import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { Category, Pagination as PageInfo, Product } from '../api/types';
import ProductCard from '../components/ProductCard';
import { CloseIcon, FilterIcon, SearchIcon } from '../components/Icons';
import { EmptyState, ErrorState, Pagination, Spinner } from '../components/ui';
import { useDocumentTitle } from '../lib/format';

interface ListResponse {
  products: Product[];
  pagination: PageInfo;
  facets: { priceRange: { min: number; max: number }; brands: string[] };
}

const SORT_OPTIONS = [
  ['newest', 'Newest'],
  ['popular', 'Best selling'],
  ['price_asc', 'Price: low to high'],
  ['price_desc', 'Price: high to low'],
  ['name_asc', 'Name: A–Z'],
] as const;

export default function Shop() {
  const { category: categorySlug } = useParams();
  const [params, setParams] = useSearchParams();
  const [categories, setCategories] = useState<Category[]>([]);
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const q = params.get('q') || '';
  const sort = params.get('sort') || 'newest';
  const page = Number(params.get('page') || 1);
  const minPrice = params.get('minPrice') || '';
  const maxPrice = params.get('maxPrice') || '';
  const inStock = params.get('inStock') === 'true';
  const onSale = params.get('onSale') === 'true';
  const brand = params.get('brand') || '';

  const [priceDraft, setPriceDraft] = useState({ min: minPrice, max: maxPrice });
  useEffect(() => setPriceDraft({ min: minPrice, max: maxPrice }), [minPrice, maxPrice]);

  const current = categories.find((c) => c.slug === categorySlug);
  useDocumentTitle(q ? `Search: ${q}` : current?.name || 'Shop all');

  useEffect(() => {
    api.get<{ categories: Category[] }>('/categories').then((r) => setCategories(r.categories)).catch(() => undefined);
  }, []);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api
      .get<ListResponse>('/products', {
        q,
        category: categorySlug,
        sort,
        page,
        limit: 12,
        minPrice,
        maxPrice,
        inStock: inStock ? 'true' : undefined,
        onSale: onSale ? 'true' : undefined,
        brand,
      })
      .then(setData)
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoading(false));
  }, [q, categorySlug, sort, page, minPrice, maxPrice, inStock, onSale, brand, reloadKey]);

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next);
  };

  const activeFilters = useMemo(() => {
    const chips: { label: string; clear: () => void }[] = [];
    if (q) chips.push({ label: `“${q}”`, clear: () => update({ q: null }) });
    if (minPrice || maxPrice)
      chips.push({ label: `KES ${minPrice || '0'} – ${maxPrice || 'any'}`, clear: () => update({ minPrice: null, maxPrice: null }) });
    if (inStock) chips.push({ label: 'In stock', clear: () => update({ inStock: null }) });
    if (onSale) chips.push({ label: 'On offer', clear: () => update({ onSale: null }) });
    if (brand) chips.push({ label: brand, clear: () => update({ brand: null }) });
    return chips;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, minPrice, maxPrice, inStock, onSale, brand, params]);

  const filters = (
    <div className="filters">
      <div className="filter-group">
        <h4>Category</h4>
        <Link to={{ pathname: '/shop', search: params.toString() }} className={!categorySlug ? 'active' : ''}>
          All products
        </Link>
        {categories.map((c) => (
          <Link key={c.id} to={{ pathname: `/shop/${c.slug}`, search: params.toString() }} className={c.slug === categorySlug ? 'active' : ''}>
            {c.name} <span className="muted">({c.productCount})</span>
          </Link>
        ))}
      </div>
      <div className="filter-group">
        <h4>Price (KES)</h4>
        <form
          className="price-filter"
          onSubmit={(e) => {
            e.preventDefault();
            update({ minPrice: priceDraft.min, maxPrice: priceDraft.max });
            setFiltersOpen(false);
          }}
        >
          <input className="input" type="number" min={0} placeholder="Min" value={priceDraft.min} onChange={(e) => setPriceDraft((d) => ({ ...d, min: e.target.value }))} aria-label="Minimum price" />
          <span>–</span>
          <input className="input" type="number" min={0} placeholder="Max" value={priceDraft.max} onChange={(e) => setPriceDraft((d) => ({ ...d, max: e.target.value }))} aria-label="Maximum price" />
          <button className="btn btn-outline btn-sm" type="submit">
            Go
          </button>
        </form>
      </div>
      <div className="filter-group">
        <h4>Availability</h4>
        <label className="check">
          <input type="checkbox" checked={inStock} onChange={(e) => update({ inStock: e.target.checked ? 'true' : null })} /> In stock only
        </label>
        <label className="check">
          <input type="checkbox" checked={onSale} onChange={(e) => update({ onSale: e.target.checked ? 'true' : null })} /> On offer
        </label>
      </div>
      {data && data.facets.brands.length > 1 && (
        <div className="filter-group">
          <h4>Brand</h4>
          <select className="input" value={brand} onChange={(e) => update({ brand: e.target.value })} aria-label="Brand">
            <option value="">All brands</option>
            {data.facets.brands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );

  return (
    <div className="container shop-page">
      <div className="shop-hero">
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <Link to="/">Home</Link> / <Link to="/shop">Shop</Link>
          {current && <> / {current.name}</>}
        </nav>
        <h1>{q ? `Results for “${q}”` : current?.name || 'Shop all products'}</h1>
        {current?.description && !q && <p className="muted">{current.description}</p>}
      </div>

      <div className="shop-layout">
        <aside className="shop-sidebar desktop-only">{filters}</aside>

        <div>
          <div className="shop-toolbar">
            <button className="btn btn-outline btn-sm mobile-only" onClick={() => setFiltersOpen(true)}>
              <FilterIcon size={18} /> Filters
            </button>
            <form
              className="inline-search"
              onSubmit={(e) => {
                e.preventDefault();
                const v = new FormData(e.currentTarget).get('q') as string;
                update({ q: v.trim() || null });
              }}
              role="search"
            >
              <SearchIcon size={18} />
              <input key={q} name="q" defaultValue={q} placeholder="Search in shop" aria-label="Search in shop" maxLength={100} />
            </form>
            <span className="muted small result-count">{data ? `${data.pagination.total} product${data.pagination.total === 1 ? '' : 's'}` : ''}</span>
            <label className="sort-select">
              <span className="sr-only">Sort by</span>
              <select className="input" value={sort} onChange={(e) => update({ sort: e.target.value })}>
                {SORT_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {activeFilters.length > 0 && (
            <div className="chips">
              {activeFilters.map((c) => (
                <button key={c.label} className="chip" onClick={c.clear}>
                  {c.label} <CloseIcon size={14} />
                </button>
              ))}
              <button className="link-btn" onClick={() => setParams(new URLSearchParams(sort !== 'newest' ? { sort } : {}))}>
                Clear all
              </button>
            </div>
          )}

          {error ? (
            <ErrorState message={error} onRetry={() => setReloadKey((k) => k + 1)} />
          ) : loading && !data ? (
            <Spinner />
          ) : data && data.products.length === 0 ? (
            <EmptyState
              icon={<SearchIcon size={36} />}
              title="No products found"
              text="Try a different search term or remove some filters."
              action={
                <Link to="/shop" className="btn btn-primary">
                  View all products
                </Link>
              }
            />
          ) : (
            data && (
              <>
                <div className={`product-grid ${loading ? 'is-loading' : ''}`}>
                  {data.products.map((p) => (
                    <ProductCard key={p.id} product={p} />
                  ))}
                </div>
                <Pagination
                  page={data.pagination.page}
                  pages={data.pagination.pages}
                  onChange={(p) => {
                    update({ page: String(p) });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                />
              </>
            )
          )}
        </div>
      </div>

      <div className={`drawer-backdrop ${filtersOpen ? 'open' : ''}`} onClick={() => setFiltersOpen(false)} aria-hidden="true" />
      <aside className={`drawer drawer-left ${filtersOpen ? 'open' : ''}`} aria-label="Filters" aria-hidden={!filtersOpen}>
        <div className="drawer-head">
          <h2>Filters</h2>
          <button className="icon-btn" onClick={() => setFiltersOpen(false)} aria-label="Close filters">
            <CloseIcon />
          </button>
        </div>
        <div className="drawer-body">{filters}</div>
        <div className="drawer-foot">
          <button className="btn btn-primary btn-block" onClick={() => setFiltersOpen(false)}>
            Show {data?.pagination.total ?? ''} results
          </button>
        </div>
      </aside>
    </div>
  );
}
