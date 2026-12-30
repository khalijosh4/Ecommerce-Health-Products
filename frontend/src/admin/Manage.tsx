import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, errorMessage } from '../api/client';
import type { Category, County, OrderSummary, Pagination as PageInfo, Role } from '../api/types';
import { EmptyState, ErrorState, Modal, PageLoader, Pagination, StatusBadge, TextArea, TextInput } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDate, formatKES, formatPhone, useDocumentTitle } from '../lib/format';

/* ---------------- Categories ---------------- */

export function Categories() {
  useDocumentTitle('Categories');
  const toast = useToast();
  const [cats, setCats] = useState<Category[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const load = () =>
    api
      .get<{ categories: Category[] }>('/admin/categories')
      .then((r) => setCats(r.categories))
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
  }, []);

  const remove = async (c: Category) => {
    if (!window.confirm(`Delete category â€œ${c.name}â€?`)) return;
    try {
      await api.del(`/admin/categories/${c.id}`);
      toast.success('Category deleted');
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!cats) return <PageLoader />;
  return (
    <div className="stack">
      <div className="row-between">
        <h1 className="admin-title">Categories</h1>
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          + Add category
        </button>
      </div>
      <section className="card flush">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Slug</th>
                <th className="num">Products</th>
                <th className="num">Order</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {cats.map((c) => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.name}</strong>
                    {c.description && <div className="muted small clamp">{c.description}</div>}
                  </td>
                  <td className="small">{c.slug}</td>
                  <td className="num">
                    <Link to={`/admin/products?category=${c.id}`}>{c.productCount}</Link>
                  </td>
                  <td className="num">{c.sortOrder}</td>
                  <td>{c.isActive ? <span className="tag tag-green">Visible</span> : <span className="tag tag-muted">Hidden</span>}</td>
                  <td className="actions">
                    <button className="link-btn" onClick={() => setEditing(c)}>
                      Edit
                    </button>
                    <button className="link-btn danger" onClick={() => remove(c)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {editing && (
        <CategoryModal
          category={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function CategoryModal({ category, onClose, onSaved }: { category: Category | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: category?.name ?? '',
    slug: category?.slug ?? '',
    description: category?.description ?? '',
    sortOrder: String(category?.sortOrder ?? 0),
    isActive: category?.isActive ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError('');
    try {
      const body = { ...form, sortOrder: Number(form.sortOrder || 0) };
      if (category) await api.put(`/admin/categories/${category.id}`, body);
      else await api.post('/admin/categories', body);
      toast.success('Category saved');
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setErrors(err.fieldMap());
      else setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={category ? 'Edit category' : 'New category'} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        {formError && <div className="alert alert-error">{formError}</div>}
        <TextInput label="Name" value={form.name} error={errors.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <TextInput label="Slug (optional)" value={form.slug} error={errors.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
        <TextArea label="Description" rows={3} value={form.description} error={errors.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        <TextInput label="Sort order" type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} />
        <label className="check">
          <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Visible in store
        </label>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Savingâ€¦' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------- Customers ---------------- */

interface CustomerRow {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  isActive: boolean;
  createdAt: string;
  orderCount: number;
  totalSpent: number;
  lastOrderAt: string | null;
}

export function Customers() {
  useDocumentTitle('Customers');
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ customers: CustomerRow[]; pagination: PageInfo } | null>(null);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const q = params.get('q') || '';
  const role = params.get('role') || '';
  const page = Number(params.get('page') || 1);
  const load = () =>
    api
      .get<{ customers: CustomerRow[]; pagination: PageInfo }>('/admin/customers', { q, role, page })
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, role, page]);
  const update = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    if (k !== 'page') n.delete('page');
    setParams(n);
  };

  return (
    <div className="stack">
      <div className="row-between">
        <h1 className="admin-title">Customers</h1>
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
          + Add user
        </button>
      </div>
      <div className="admin-filters">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            update('q', (new FormData(e.currentTarget).get('q') as string).trim());
          }}
        >
          <input key={q} className="input" name="q" defaultValue={q} placeholder="Name, email or phone" aria-label="Search customers" />
        </form>
        <select className="input" value={role} onChange={(e) => update('role', e.target.value)} aria-label="Role">
          <option value="">All roles</option>
          <option value="customer">Customers</option>
          <option value="staff">Staff</option>
          <option value="admin">Admins</option>
        </select>
      </div>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <PageLoader />
      ) : data.customers.length === 0 ? (
        <EmptyState title="No customers found" />
      ) : (
        <section className="card flush">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Contact</th>
                  <th>Role</th>
                  <th className="num">Orders</th>
                  <th className="num">Spent (paid)</th>
                  <th>Joined</th>
                </tr>
              </thead>
              <tbody>
                {data.customers.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link to={`/admin/customers/${c.id}`}>{c.name}</Link>
                      {!c.isActive && <span className="tag tag-sale">Disabled</span>}
                    </td>
                    <td>
                      {c.email}
                      {c.phone && <div className="muted small">{formatPhone(c.phone)}</div>}
                    </td>
                    <td>
                      <span className="tag tag-muted">{c.role}</span>
                    </td>
                    <td className="num">{c.orderCount}</td>
                    <td className="num">{formatKES(c.totalSpent)}</td>
                    <td className="small">{formatDate(c.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {data && <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={(p) => update('page', String(p))} />}
      {showCreate && (
        <CreateUserModal
          onClose={() => setShowCreate(false)}
          onSaved={() => {
            setShowCreate(false);
            load();
          }}
        />
      )}
    </div>
  );
}

interface CustomerDetailData {
  customer: { id: number; firstName: string; lastName: string; email: string; phone: string | null; role: Role; isActive: boolean; createdAt: string };
  orders: OrderSummary[];
  addresses: { id: number; label: string | null; recipientName: string; phone: string; county: string; town: string; street: string }[];
}

function CreateUserModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    password: '',
    role: 'admin' as Role,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm({ ...form, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError('');
    try {
      await api.post('/admin/customers', form);
      toast.success('User created');
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setErrors(err.fieldMap());
      else setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Create user" onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        {formError && <div className="alert alert-error">{formError}</div>}
        <div className="form-row">
          <TextInput label="First name" value={form.firstName} error={errors.firstName} onChange={set('firstName')} />
          <TextInput label="Last name" value={form.lastName} error={errors.lastName} onChange={set('lastName')} />
        </div>
        <TextInput label="Email" type="email" value={form.email} error={errors.email} onChange={set('email')} />
        <TextInput label="Phone (optional)" type="tel" placeholder="0712 345 678" value={form.phone} error={errors.phone} onChange={set('phone')} />
        <label className="field">
          <span className="field-label">Role</span>
          <select className="input" value={form.role} onChange={set('role')}>
            <option value="admin">Admin</option>
            <option value="staff">Staff</option>
            <option value="customer">Customer</option>
          </select>
          {errors.role && <span className="field-error">{errors.role}</span>}
        </label>
        <TextInput
          label="Temporary password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters, with a letter and a number. Share it securely with the user."
          value={form.password}
          error={errors.password}
          onChange={set('password')}
        />
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Creatingâ€¦' : 'Create user'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ResetUserPasswordModal({ userId, name, onClose }: { userId: number; name: string; onClose: () => void }) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api.put(`/admin/customers/${userId}/password`, { password });
      toast.success('Password reset');
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Reset password`} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <p className="muted small">Set a new password for <strong>{name}</strong>. Share it securely with them.</p>
        {error && <div className="alert alert-error">{error}</div>}
        <TextInput label="New password" type="password" autoComplete="new-password" hint="At least 8 characters, with a letter and a number." value={password} onChange={(e) => setPassword(e.target.value)} />
        <TextInput label="Confirm password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Savingâ€¦' : 'Reset password'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function CustomerDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState<CustomerDetailData | null>(null);
  const [error, setError] = useState('');
  const [showReset, setShowReset] = useState(false);
  useDocumentTitle(data ? `${data.customer.firstName} ${data.customer.lastName}` : 'Customer');
  const load = () =>
    api
      .get<CustomerDetailData>(`/admin/customers/${id}`)
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <PageLoader />;
  const c = data.customer;
  const self = user?.id === c.id;

  const save = async (changes: { role?: Role; isActive?: boolean }) => {
    try {
      await api.put(`/admin/customers/${c.id}`, changes);
      toast.success('Account updated');
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const removeUser = async () => {
    if (!window.confirm(`Delete ${c.firstName} ${c.lastName} (${c.email})? This cannot be undone.`)) return;
    try {
      await api.del(`/admin/customers/${c.id}`);
      toast.success('User deleted');
      navigate('/admin/customers');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="stack">
      <div>
        <Link to="/admin/customers" className="muted small">
          â† Customers
        </Link>
        <h1 className="admin-title">
          {c.firstName} {c.lastName}
        </h1>
      </div>
      <div className="two-col wide-left">
        <section className="card">
          <h2>Orders</h2>
          {data.orders.length === 0 ? (
            <p className="muted">No orders yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Status</th>
                    <th>Payment</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.orders.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <Link to={`/admin/orders/${o.id}`}>{o.orderNumber}</Link>
                        <div className="muted small">{formatDate(o.createdAt)}</div>
                      </td>
                      <td>
                        <StatusBadge status={o.status} />
                      </td>
                      <td>
                        <StatusBadge status={o.paymentStatus} kind="payment" />
                      </td>
                      <td className="num">{formatKES(o.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <div className="stack">
          <section className="card">
            <h2>Account</h2>
            <p>
              {c.email}
              <br />
              {formatPhone(c.phone) || <span className="muted">No phone</span>}
              <br />
              <span className="muted small">Joined {formatDate(c.createdAt)}</span>
            </p>
            {self ? (
              <p className="muted small">This is your own account.</p>
            ) : (
              <div className="form">
                <label className="field">
                  <span className="field-label">Role</span>
                  <select className="input" value={c.role} onChange={(e) => window.confirm(`Change role to ${e.target.value}?`) && save({ role: e.target.value as Role })}>
                    <option value="customer">Customer</option>
                    <option value="staff">Staff (orders, products, reports)</option>
                    <option value="admin">Admin (full access)</option>
                  </select>
                </label>
                <button className={`btn btn-sm ${c.isActive ? 'btn-outline danger' : 'btn-primary'}`} onClick={() => window.confirm(c.isActive ? 'Disable this account? They will be signed out.' : 'Re-enable this account?') && save({ isActive: !c.isActive })}>
                  {c.isActive ? 'Disable account' : 'Enable account'}
                </button>
                <button className="btn btn-sm btn-outline" onClick={() => setShowReset(true)}>
                  Reset password
                </button>
                <button className="btn btn-sm btn-outline danger" onClick={removeUser}>
                  Delete user
                </button>
              </div>
            )}
          </section>
          <section className="card">
            <h2>Addresses</h2>
            {data.addresses.length === 0 ? (
              <p className="muted">None saved.</p>
            ) : (
              data.addresses.map((a) => (
                <p key={a.id}>
                  <strong>{a.label || a.recipientName}</strong>
                  <br />
                  {a.street}, {a.town}, {a.county}
                  <br />
                  {formatPhone(a.phone)}
                </p>
              ))
            )}
          </section>
        </div>
      </div>
      {showReset && (
        <ResetUserPasswordModal
          userId={c.id}
          name={`${c.firstName} ${c.lastName}`}
          onClose={() => setShowReset(false)}
        />
      )}
    </div>
  );
}

/* ---------------- Delivery fees ---------------- */

export function Delivery() {
  useDocumentTitle('Delivery fees');
  const { user } = useAuth();
  const toast = useToast();
  const [counties, setCounties] = useState<County[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<County | 'new' | null>(null);
  const isAdmin = user?.role === 'admin';
  const load = () =>
    api
      .get<{ counties: County[] }>('/admin/delivery/counties')
      .then((r) => setCounties(r.counties))
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
  }, []);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!counties) return <PageLoader />;

  return (
    <div className="stack">
      <div className="row-between">
        <div>
          <h1 className="admin-title">Delivery fees</h1>
          <p className="muted">Fees are charged per order based on the delivery county. {!isAdmin && 'Only admins can change them.'}</p>
        </div>
        {isAdmin && (
          <button className="btn btn-primary" onClick={() => setEditing('new')}>
            + Add county
          </button>
        )}
      </div>
      <section className="card flush">
        {counties.length === 0 ? (
          <div className="pad">
            <EmptyState title="No delivery counties yet" text="Add the counties/areas you deliver to so customers can place orders." />
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>County</th>
                  <th className="num">Fee</th>
                  <th className="num">Est. days</th>
                  <th>Status</th>
                  {isAdmin && <th />}
                </tr>
              </thead>
              <tbody>
                {counties.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td className="num">{formatKES(c.deliveryFee)}</td>
                    <td className="num">
                      {c.estDaysMin}-{c.estDaysMax}
                    </td>
                    <td>{c.isActive ? <span className="tag tag-green">Delivering</span> : <span className="tag tag-muted">Paused</span>}</td>
                    {isAdmin && (
                      <td className="actions">
                        <button className="link-btn" onClick={() => setEditing(c)}>
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {editing && (
        <CountyModal
          county={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.success(editing === 'new' ? 'County added' : 'Delivery settings saved');
            load();
          }}
        />
      )}
    </div>
  );
}

function CountyModal({ county, onClose, onSaved }: { county: County | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: county?.name ?? '',
    deliveryFee: String(county?.deliveryFee ?? ''),
    estDaysMin: String(county?.estDaysMin ?? 1),
    estDaysMax: String(county?.estDaysMax ?? 3),
    isActive: county?.isActive ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError('');
    try {
      const body = {
        name: form.name.trim(),
        deliveryFee: Number(form.deliveryFee),
        estDaysMin: Number(form.estDaysMin),
        estDaysMax: Number(form.estDaysMax),
        isActive: form.isActive,
      };
      if (county) await api.put(`/admin/delivery/counties/${county.id}`, body);
      else await api.post('/admin/delivery/counties', body);
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setErrors(err.fieldMap());
      else setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={county ? `Delivery - ${county.name}` : 'Add county'} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        {formError && <div className="alert alert-error">{formError}</div>}
        {!county && <TextInput label="County name" value={form.name} error={errors.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}
        <TextInput label="Delivery fee (KES)" type="number" min={0} value={form.deliveryFee} error={errors.deliveryFee} onChange={(e) => setForm({ ...form, deliveryFee: e.target.value })} />
        <div className="form-row">
          <TextInput label="Min days" type="number" min={0} value={form.estDaysMin} error={errors.estDaysMin} onChange={(e) => setForm({ ...form, estDaysMin: e.target.value })} />
          <TextInput label="Max days" type="number" min={0} value={form.estDaysMax} error={errors.estDaysMax} onChange={(e) => setForm({ ...form, estDaysMax: e.target.value })} />
        </div>
        <label className="check">
          <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Deliver to this county
        </label>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
/* ---------------- Audit log ---------------- */

interface LogRow {
  id: number;
  user: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: unknown;
  ip: string | null;
  createdAt: string;
}

export function AuditLogs() {
  useDocumentTitle('Audit log');
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ logs: LogRow[]; pagination: PageInfo } | null>(null);
  const [error, setError] = useState('');
  const entityType = params.get('entityType') || '';
  const page = Number(params.get('page') || 1);
  const load = () =>
    api
      .get<{ logs: LogRow[]; pagination: PageInfo }>('/admin/audit-logs', { entityType, page })
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityType, page]);

  const link = (l: LogRow) => {
    if (!l.entityId) return null;
    if (l.entityType === 'order') return `/admin/orders/${l.entityId}`;
    if (l.entityType === 'product') return `/admin/products/${l.entityId}`;
    if (l.entityType === 'user') return `/admin/customers/${l.entityId}`;
    return null;
  };

  return (
    <div className="stack">
      <h1 className="admin-title">Audit log</h1>
      <div className="admin-filters">
        <select
          className="input"
          value={entityType}
          onChange={(e) => {
            const n = new URLSearchParams();
            if (e.target.value) n.set('entityType', e.target.value);
            setParams(n);
          }}
          aria-label="Entity type"
        >
          <option value="">Everything</option>
          <option value="order">Orders</option>
          <option value="product">Products</option>
          <option value="category">Categories</option>
          <option value="user">Users</option>
          <option value="county">Delivery</option>
        </select>
      </div>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <PageLoader />
      ) : data.logs.length === 0 ? (
        <EmptyState title="No activity recorded yet" />
      ) : (
        <section className="card flush">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {data.logs.map((l) => {
                  const to = link(l);
                  return (
                    <tr key={l.id}>
                      <td className="small nowrap">{formatDate(l.createdAt, true)}</td>
                      <td className="small">{l.user ?? 'system'}</td>
                      <td>
                        <code>{l.action}</code>
                      </td>
                      <td className="small">
                        {to ? <Link to={to}>{`${l.entityType} #${l.entityId}`}</Link> : `${l.entityType}${l.entityId ? ` #${l.entityId}` : ''}`}
                      </td>
                      <td>
                        <code className="details">{l.details ? JSON.stringify(l.details) : ''}</code>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {data && (
        <Pagination
          page={data.pagination.page}
          pages={data.pagination.pages}
          onChange={(p) => {
            const n = new URLSearchParams(params);
            n.set('page', String(p));
            setParams(n);
          }}
        />
      )}
    </div>
  );
}

