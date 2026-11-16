import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, errorMessage } from '../api/client';
import type { Category, Pagination as PageInfo, Product, ProductImage as Img } from '../api/types';
import { TrashIcon } from '../components/Icons';
import { EmptyState, ErrorState, Modal, PageLoader, Pagination, ProductImage, Select, TextArea, TextInput } from '../components/ui';
import { useToast } from '../context/ToastContext';
import { formatKES, useDocumentTitle } from '../lib/format';

export function useAdminCategories() {
  const [cats, setCats] = useState<Category[]>([]);
  useEffect(() => {
    api.get<{ categories: Category[] }>('/admin/categories').then((r) => setCats(r.categories)).catch(() => undefined);
  }, []);
  return cats;
}

export function ProductList() {
  useDocumentTitle('Products');
  const [params, setParams] = useSearchParams();
  const categories = useAdminCategories();
  const toast = useToast();
  const [data, setData] = useState<{ products: Product[]; pagination: PageInfo } | null>(null);
  const [error, setError] = useState('');
  const [stockFor, setStockFor] = useState<Product | null>(null);
  const q = params.get('q') || '';
  const status = params.get('status') || '';
  const category = params.get('category') || '';
  const page = Number(params.get('page') || 1);

  const load = () => {
    setError('');
    api
      .get<{ products: Product[]; pagination: PageInfo }>('/admin/products', { q, status, category, page })
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  };
  useEffect(load, [q, status, category, page]);

  const update = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next);
  };

  const remove = async (p: Product) => {
    if (!window.confirm(`Delete “${p.name}”? Products with past orders are hidden instead of deleted.`)) return;
    try {
      const r = await api.del<{ archived: boolean; message?: string }>(`/admin/products/${p.id}`);
      toast.success(r.archived ? r.message || 'Product hidden' : 'Product deleted');
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="stack">
      <div className="row-between wrap">
        <h1 className="admin-title">Products</h1>
        <Link to="/admin/products/new" className="btn btn-primary">
          + Add product
        </Link>
      </div>
      <div className="admin-filters">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            update('q', (new FormData(e.currentTarget).get('q') as string).trim());
          }}
        >
          <input key={q} className="input" name="q" defaultValue={q} placeholder="Search name, SKU, brand" aria-label="Search products" />
        </form>
        <select className="input" value={category} onChange={(e) => update('category', e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select className="input" value={status} onChange={(e) => update('status', e.target.value)} aria-label="Status">
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Hidden</option>
          <option value="low_stock">Low stock</option>
          <option value="out_of_stock">Out of stock</option>
        </select>
      </div>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <PageLoader />
      ) : data.products.length === 0 ? (
        <EmptyState title="No products found" />
      ) : (
        <section className="card flush">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th className="num">Price</th>
                  <th className="num">Stock</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.products.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="cell-product">
                        <span className="thumb">
                          <ProductImage src={p.image} alt="" />
                        </span>
                        <div>
                          <Link to={`/admin/products/${p.id}`}>{p.name}</Link>
                          <div className="muted small">{p.sku}</div>
                        </div>
                      </div>
                    </td>
                    <td>{p.category?.name ?? '—'}</td>
                    <td className="num">{formatKES(p.price)}</td>
                    <td className="num">
                      <button className={`stock-pill ${p.stockQuantity === 0 ? 'out' : p.stockQuantity <= p.lowStockThreshold ? 'low' : ''}`} onClick={() => setStockFor(p)} title="Adjust stock">
                        {p.stockQuantity}
                      </button>
                    </td>
                    <td>
                      {p.isActive ? <span className="tag tag-green">Active</span> : <span className="tag tag-muted">Hidden</span>}
                      {p.isFeatured && <span className="tag tag-warn">Featured</span>}
                    </td>
                    <td className="actions">
                      <Link to={`/admin/products/${p.id}`} className="link-btn">
                        Edit
                      </Link>
                      <button className="link-btn danger" onClick={() => remove(p)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {data && <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={(p) => update('page', String(p))} />}
      {stockFor && (
        <StockModal
          product={stockFor}
          onClose={() => setStockFor(null)}
          onDone={() => {
            setStockFor(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function StockModal({ product, onClose, onDone }: { product: Product; onClose: () => void; onDone: (n: number) => void }) {
  const toast = useToast();
  const [change, setChange] = useState('');
  const [reason, setReason] = useState('Restock');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post<{ stockQuantity: number }>(`/admin/products/${product.id}/stock`, { change: Number(change), reason });
      toast.success(`Stock updated to ${r.stockQuantity}`);
      onDone(r.stockQuantity);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`Adjust stock — ${product.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">
          Current stock: <strong>{product.stockQuantity}</strong>
        </p>
        {error && <div className="alert alert-error">{error}</div>}
        <TextInput label="Change (+ to add, − to remove)" type="number" value={change} onChange={(e) => setChange(e.target.value)} placeholder="e.g. 20 or -2" required />
        <TextInput label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={200} />
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy || !change || Number(change) === 0}>
            {busy ? 'Saving…' : 'Update stock'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const EMPTY = {
  name: '',
  slug: '',
  sku: '',
  categoryId: '',
  brand: '',
  sizeLabel: '',
  shortDescription: '',
  description: '',
  ingredients: '',
  usageInfo: '',
  warnings: '',
  price: '',
  compareAtPrice: '',
  stockQuantity: '0',
  lowStockThreshold: '5',
  isActive: true,
  isFeatured: false,
};

export function ProductForm() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  useDocumentTitle(isNew ? 'New product' : 'Edit product');
  const navigate = useNavigate();
  const toast = useToast();
  const categories = useAdminCategories();
  const [form, setForm] = useState(EMPTY);
  const [images, setImages] = useState<Img[]>([]);
  const [loaded, setLoaded] = useState(isNew);
  const [loadError, setLoadError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [stockOpen, setStockOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isNew) return;
    api
      .get<{ product: Product }>(`/admin/products/${id}`)
      .then(({ product: p }) => {
        setForm({
          name: p.name,
          slug: p.slug,
          sku: p.sku,
          categoryId: p.category ? String(p.category.id) : '',
          brand: p.brand ?? '',
          sizeLabel: p.sizeLabel ?? '',
          shortDescription: p.shortDescription ?? '',
          description: p.description ?? '',
          ingredients: p.ingredients ?? '',
          usageInfo: p.usageInfo ?? '',
          warnings: p.warnings ?? '',
          price: String(p.price),
          compareAtPrice: p.compareAtPrice != null ? String(p.compareAtPrice) : '',
          stockQuantity: String(p.stockQuantity),
          lowStockThreshold: String(p.lowStockThreshold),
          isActive: p.isActive,
          isFeatured: p.isFeatured,
        });
        setImages(p.images);
        setLoaded(true);
      })
      .catch((e) => setLoadError(errorMessage(e)));
  }, [id, isNew]);

  if (loadError) return <ErrorState message={loadError} />;
  if (!loaded) return <PageLoader />;

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError('');
    const body = {
      ...form,
      categoryId: form.categoryId ? Number(form.categoryId) : null,
      price: form.price === '' ? undefined : Number(form.price),
      compareAtPrice: form.compareAtPrice === '' ? null : Number(form.compareAtPrice),
      stockQuantity: Number(form.stockQuantity || 0),
      lowStockThreshold: Number(form.lowStockThreshold || 0),
    };
    try {
      if (isNew) {
        const r = await api.post<{ id: number }>('/admin/products', body);
        toast.success('Product created — now add images');
        navigate(`/admin/products/${r.id}`, { replace: true });
      } else {
        await api.put(`/admin/products/${id}`, body);
        toast.success('Product saved');
      }
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setErrors(err.fieldMap());
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append('images', f));
    fd.append('altText', form.name);
    setUploading(true);
    try {
      const r = await api.post<{ images: Img[] }>(`/admin/products/${id}/images`, fd);
      setImages(r.images);
      toast.success('Images uploaded');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removeImage = async (img: Img) => {
    if (!window.confirm('Remove this image?')) return;
    try {
      await api.del(`/admin/products/${id}/images/${img.id}`);
      setImages((all) => all.filter((i) => i.id !== img.id));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const makePrimary = async (img: Img) => {
    const order = [img, ...images.filter((i) => i.id !== img.id)];
    setImages(order);
    try {
      await api.put(`/admin/products/${id}/images/order`, { imageIds: order.map((i) => i.id) });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="stack">
      <div className="row-between wrap">
        <div>
          <Link to="/admin/products" className="muted small">
            ← Products
          </Link>
          <h1 className="admin-title">{isNew ? 'Add product' : form.name || 'Edit product'}</h1>
        </div>
        {!isNew && form.isActive && (
          <Link to={`/product/${form.slug}`} className="btn btn-ghost btn-sm" target="_blank">
            View in store ↗
          </Link>
        )}
      </div>
      <form className="admin-form-grid" onSubmit={submit} noValidate>
        <div className="stack">
          <section className="card form">
            <h2>Basic information</h2>
            {formError && <div className="alert alert-error">{formError}</div>}
            <TextInput label="Product name" value={form.name} error={errors.name} onChange={set('name')} required />
            <div className="form-row">
              <TextInput label="SKU" value={form.sku} error={errors.sku} onChange={set('sku')} required />
              <TextInput label="URL slug (optional)" value={form.slug} error={errors.slug} onChange={set('slug')} hint="Generated from the name if left blank." />
            </div>
            <div className="form-row">
              <TextInput label="Brand" value={form.brand} error={errors.brand} onChange={set('brand')} />
              <TextInput label="Size / pack" value={form.sizeLabel} error={errors.sizeLabel} onChange={set('sizeLabel')} placeholder="e.g. 60 tablets, 200 ml" />
            </div>
            <TextArea label="Short description" rows={2} value={form.shortDescription} error={errors.shortDescription} onChange={set('shortDescription')} maxLength={500} />
            <TextArea label="Full description" rows={5} value={form.description} error={errors.description} onChange={set('description')} />
          </section>
          <section className="card form">
            <h2>Product information (from manufacturer)</h2>
            <p className="alert alert-info small">
              Only enter ingredients, directions and warnings exactly as stated on the manufacturer’s label or approved documentation. Do not add health or medical claims that have not been verified. Empty sections are hidden from customers.
            </p>
            <TextArea label="Ingredients" rows={3} value={form.ingredients} error={errors.ingredients} onChange={set('ingredients')} />
            <TextArea label="How to use" rows={3} value={form.usageInfo} error={errors.usageInfo} onChange={set('usageInfo')} />
            <TextArea label="Warnings" rows={3} value={form.warnings} error={errors.warnings} onChange={set('warnings')} />
          </section>
          {!isNew && (
            <section className="card">
              <h2>Images</h2>
              <p className="muted small">JPG, PNG or WEBP. The first image is shown in listings.</p>
              <div className="image-grid">
                {images.map((img, i) => (
                  <div key={img.id} className="image-tile">
                    <ProductImage src={img.url} alt={img.altText || ''} />
                    {i === 0 ? (
                      <span className="tag tag-green">Main</span>
                    ) : (
                      <button type="button" className="tag tag-muted as-btn" onClick={() => makePrimary(img)}>
                        Make main
                      </button>
                    )}
                    <button type="button" className="icon-btn image-remove" onClick={() => removeImage(img)} aria-label="Remove image">
                      <TrashIcon size={16} />
                    </button>
                  </div>
                ))}
                <label className="image-tile upload-tile">
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => upload(e.target.files)} />
                  {uploading ? 'Uploading…' : '+ Upload'}
                </label>
              </div>
            </section>
          )}
        </div>
        <div className="stack">
          <section className="card form">
            <h2>Pricing & stock</h2>
            <TextInput label="Price (KES)" type="number" min={0} step="0.01" value={form.price} error={errors.price} onChange={set('price')} required />
            <TextInput label="Compare-at price (KES)" type="number" min={0} step="0.01" value={form.compareAtPrice} error={errors.compareAtPrice} onChange={set('compareAtPrice')} hint="Optional original price, shown crossed out." />
            <TextInput
              label={isNew ? 'Opening stock' : 'Stock quantity'}
              type="number"
              min={0}
              value={form.stockQuantity}
              error={errors.stockQuantity}
              onChange={set('stockQuantity')}
              disabled={!isNew}
              hint={isNew ? undefined : 'Use “Adjust stock” so changes are recorded and never overwrite recent sales.'}
            />
            {!isNew && (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setStockOpen(true)}>
                Adjust stock
              </button>
            )}
            <TextInput label="Low-stock alert at" type="number" min={0} value={form.lowStockThreshold} error={errors.lowStockThreshold} onChange={set('lowStockThreshold')} />
          </section>
          <section className="card form">
            <h2>Organisation</h2>
            <Select label="Category" value={form.categoryId} error={errors.categoryId} onChange={set('categoryId')}>
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <label className="check">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Visible in store
            </label>
            <label className="check">
              <input type="checkbox" checked={form.isFeatured} onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })} /> Featured on homepage
            </label>
          </section>
          <button className="btn btn-primary btn-lg btn-block" disabled={busy}>
            {busy ? 'Saving…' : isNew ? 'Create product' : 'Save changes'}
          </button>
        </div>
      </form>
      {stockOpen && !isNew && (
        <StockModal
          product={{ id: Number(id), name: form.name, stockQuantity: Number(form.stockQuantity) } as Product}
          onClose={() => setStockOpen(false)}
          onDone={(n) => {
            setForm((f) => ({ ...f, stockQuantity: String(n) }));
            setStockOpen(false);
          }}
        />
      )}
    </div>
  );
}
