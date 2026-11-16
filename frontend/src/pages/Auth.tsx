import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ApiError, errorMessage } from '../api/client';
import { LeafIcon } from '../components/Icons';
import { TextInput } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { STORE, useDocumentTitle } from '../lib/format';

function useRedirectTarget() {
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  // Only allow same-site relative paths (prevents open redirects).
  return from && from.startsWith('/') && !from.startsWith('//') ? from : null;
}

function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="auth-page">
      <div className="auth-card card">
        <div className="auth-head">
          <span className="logo-mark big">
            <LeafIcon size={24} />
          </span>
          <h1>{title}</h1>
          <p className="muted">{subtitle}</p>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Login() {
  useDocumentTitle('Sign in');
  const { login, user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const target = useRedirectTarget();
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user && !busy) return <Navigate to={target || '/account'} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError('');
    try {
      const u = await login(form.email, form.password);
      toast.success(`Welcome back, ${u.firstName}!`);
      navigate(target || (u.role === 'customer' ? '/account' : '/admin'), { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setErrors(err.fieldMap());
      setFormError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Welcome back" subtitle={`Sign in to your ${STORE.name} account`}>
      <form onSubmit={submit} className="form" noValidate>
        {formError && <div className="alert alert-error">{formError}</div>}
        <TextInput label="Email" type="email" autoComplete="email" required value={form.email} error={errors.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <TextInput label="Password" type="password" autoComplete="current-password" required value={form.password} error={errors.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className="auth-switch">
        New here?{' '}
        <Link to="/register" state={target ? { from: target } : undefined}>
          Create an account
        </Link>
      </p>
    </AuthShell>
  );
}

export function Register() {
  useDocumentTitle('Create account');
  const { register, user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const target = useRedirectTarget();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user && !busy) return <Navigate to={target || '/account'} replace />;

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErrors({});
    setFormError('');
    if (form.password !== form.confirm) {
      setErrors({ confirm: 'Passwords do not match.' });
      return;
    }
    setBusy(true);
    try {
      const { confirm: _confirm, ...payload } = form;
      void _confirm;
      const u = await register(payload);
      toast.success(`Welcome, ${u.firstName}! Your account is ready.`);
      navigate(target || '/account', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setErrors(err.fieldMap());
      setFormError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Create your account" subtitle="Track orders, save addresses and keep a wishlist.">
      <form onSubmit={submit} className="form" noValidate>
        {formError && <div className="alert alert-error">{formError}</div>}
        <div className="form-row">
          <TextInput label="First name" autoComplete="given-name" value={form.firstName} error={errors.firstName} onChange={set('firstName')} />
          <TextInput label="Last name" autoComplete="family-name" value={form.lastName} error={errors.lastName} onChange={set('lastName')} />
        </div>
        <TextInput label="Email" type="email" autoComplete="email" value={form.email} error={errors.email} onChange={set('email')} />
        <TextInput label="Phone (optional)" type="tel" autoComplete="tel" placeholder="0712 345 678" value={form.phone} error={errors.phone} onChange={set('phone')} />
        <TextInput label="Password" type="password" autoComplete="new-password" hint="At least 8 characters, with a letter and a number." value={form.password} error={errors.password} onChange={set('password')} />
        <TextInput label="Confirm password" type="password" autoComplete="new-password" value={form.confirm} error={errors.confirm} onChange={set('confirm')} />
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
          {busy ? 'Creating account…' : 'Create account'}
        </button>
      </form>
      <p className="auth-switch">
        Already have an account?{' '}
        <Link to="/login" state={target ? { from: target } : undefined}>
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}
