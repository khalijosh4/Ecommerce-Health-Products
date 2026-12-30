import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError, errorMessage } from '../api/client';
// logo image used from public assets
import { PageLoader, TextInput } from '../components/ui';
import type { User } from '../api/types';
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
          <img src="/mzima-logo.jfif" alt={STORE.name} className="logo-img big" />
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
        <div style={{ textAlign: 'right', marginTop: -4, marginBottom: 12 }}>
          <Link to="/forgot-password" className="link-btn small">Forgot password?</Link>
        </div>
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

export function ForgotPassword() {
  useDocumentTitle('Forgot password');
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [devResetUrl, setDevResetUrl] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post<{ message: string; devResetUrl?: string }>('/auth/forgot-password', { email });
      setDevResetUrl(r.devResetUrl || '');
      setSent(true);
      toast.success('If the account exists, reset instructions are ready.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Reset your password" subtitle="Enter your account email and we’ll help you set a new password.">
      {sent ? (
        <div className="stack">
          <div className="alert alert-success">
            If an account exists for <strong>{email}</strong>, a password reset link has been prepared.
          </div>
          {devResetUrl ? (
            <div className="alert" style={{ wordBreak: 'break-word' }}>
              <strong>Dev reset link:</strong>{' '}
              <a href={devResetUrl}>{devResetUrl}</a>
            </div>
          ) : (
            <p className="muted small">
              If you don’t receive reset instructions, please contact the store admin for help resetting your password.
            </p>
          )}
          <Link to="/login" className="btn btn-primary btn-block">Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="form" noValidate>
          {error && <div className="alert alert-error">{error}</div>}
          <TextInput label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
            {busy ? 'Sending…' : 'Send reset link'}
          </button>
        </form>
      )}
      <p className="auth-switch">
        Remembered it? <Link to="/login">Sign in</Link>
      </p>
    </AuthShell>
  );
}

export function ResetPassword() {
  useDocumentTitle('Set new password');
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const token = new URLSearchParams(location.search).get('token') || '';
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!token) {
    return (
      <AuthShell title="Reset link missing" subtitle="This password reset link is incomplete.">
        <div className="stack">
          <div className="alert alert-error">No reset token was provided.</div>
          <Link to="/forgot-password" className="btn btn-primary btn-block">Request a new link</Link>
        </div>
      </AuthShell>
    );
  }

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
      await api.post('/auth/reset-password', { token, password: form.password });
      toast.success('Password updated. Please sign in.');
      navigate('/login', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setErrors(err.fieldMap());
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Set a new password" subtitle="Choose a new password for your account.">
      <form onSubmit={submit} className="form" noValidate>
        {formError && <div className="alert alert-error">{formError}</div>}
        <TextInput label="New password" type="password" autoComplete="new-password" hint="At least 8 characters, with a letter and a number." value={form.password} error={errors.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <TextInput label="Confirm new password" type="password" autoComplete="new-password" value={form.confirm} error={errors.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
          {busy ? 'Updating…' : 'Update password'}
        </button>
      </form>
      <p className="auth-switch">
        <Link to="/login">Back to sign in</Link>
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

/** One-time page: creates the first admin with the setup code from the server log. */
export function FirstAdminSetup() {
  useDocumentTitle('Store setup');
  const { setUser } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [needed, setNeeded] = useState<boolean | null>(null);
  const [form, setForm] = useState({ code: '', firstName: '', lastName: '', email: 'admin@mzimawellness.co.ke', password: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get<{ needed: boolean }>('/setup')
      .then((r) => setNeeded(r.needed))
      .catch((err) => {
        setFormError(errorMessage(err));
        setNeeded(true);
      });
  }, []);

  if (needed === null) return <PageLoader />;
  if (!needed) return <Navigate to="/login" replace />;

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
      const r = await api.post<{ user: User }>('/setup/admin', payload);
      setUser(r.user);
      toast.success('Your admin account is ready.');
      navigate('/admin', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setErrors(err.fieldMap());
      setFormError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Set up your store" subtitle="Create the first admin account. This page works only once.">
      <form onSubmit={submit} className="form" noValidate>
        {formError && <div className="alert alert-error">{formError}</div>}
        <TextInput label="Setup code" autoComplete="off" hint="Shown in the server log when the store starts." value={form.code} error={errors.code} onChange={set('code')} />
        <div className="form-row">
          <TextInput label="First name" autoComplete="given-name" value={form.firstName} error={errors.firstName} onChange={set('firstName')} />
          <TextInput label="Last name" autoComplete="family-name" value={form.lastName} error={errors.lastName} onChange={set('lastName')} />
        </div>
        <TextInput label="Email" type="email" autoComplete="email" value={form.email} error={errors.email} onChange={set('email')} />
        <TextInput label="Password" type="password" autoComplete="new-password" hint="At least 10 characters, with a letter and a number." value={form.password} error={errors.password} onChange={set('password')} />
        <TextInput label="Confirm password" type="password" autoComplete="new-password" value={form.confirm} error={errors.confirm} onChange={set('confirm')} />
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
          {busy ? 'Creating admin…' : 'Create admin'}
        </button>
      </form>
    </AuthShell>
  );
}
