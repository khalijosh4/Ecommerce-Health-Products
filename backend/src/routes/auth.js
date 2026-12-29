import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db.js';
import { clearAuthCookie, optionalAuth, requireAuth, setAuthCookie, signToken } from '../middleware/auth.js';
import { badRequest, conflict, unauthorized } from '../middleware/errors.js';
import { kenyanPhone } from '../utils/helpers.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});

const password = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128)
  .regex(/[A-Za-z]/, 'Password must contain a letter.')
  .regex(/[0-9]/, 'Password must contain a number.');

const registerSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required.').max(80),
  lastName: z.string().trim().min(1, 'Last name is required.').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(190),
  phone: kenyanPhone.optional().or(z.literal('').transform(() => undefined)),
  password,
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.').max(128),
});

export function publicUser(u) {
  return {
    id: u.id,
    firstName: u.first_name,
    lastName: u.last_name,
    email: u.email,
    phone: u.phone,
    role: u.role,
  };
}

router.post('/register', authLimiter, async (req, res) => {
  const data = registerSchema.parse(req.body);
  const existing = await query('SELECT id FROM users WHERE email = ?', [data.email]);
  if (existing.length) throw conflict('An account with this email already exists.');
  const hash = await bcrypt.hash(data.password, 12);
  const result = await query(
    'INSERT INTO users (first_name, last_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
    [data.firstName, data.lastName, data.email, data.phone ?? null, hash, 'customer']
  );
  const [user] = await query('SELECT * FROM users WHERE id = ?', [result.insertId]);
  const token = signToken(user);
  setAuthCookie(res, token);
  res.status(201).json({ user: publicUser(user) });
});

// Pre-computed hash so login timing is similar whether or not the email exists.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);

router.post('/login', authLimiter, async (req, res) => {
  const data = loginSchema.parse(req.body);
  const [user] = await query('SELECT * FROM users WHERE email = ?', [data.email]);
  const ok = await bcrypt.compare(data.password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) throw unauthorized('Incorrect email or password.');
  if (!user.is_active) throw unauthorized('This account has been deactivated. Please contact support.');
  setAuthCookie(res, signToken(user));
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get('/me', optionalAuth, (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null });
});

const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: kenyanPhone.optional().or(z.literal('').transform(() => undefined)),
});

router.put('/profile', requireAuth, async (req, res) => {
  const data = profileSchema.parse(req.body);
  await query('UPDATE users SET first_name = ?, last_name = ?, phone = ? WHERE id = ?', [
    data.firstName,
    data.lastName,
    data.phone ?? null,
    req.user.id,
  ]);
  const [user] = await query('SELECT * FROM users WHERE id = ?', [req.user.id]);
  res.json({ user: publicUser(user) });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: password,
});

router.put('/password', requireAuth, authLimiter, async (req, res) => {
  const data = changePasswordSchema.parse(req.body);
  const [user] = await query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!(await bcrypt.compare(data.currentPassword, user.password_hash))) {
    throw badRequest('Your current password is incorrect.');
  }
  const hash = await bcrypt.hash(data.newPassword, 12);
  await query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, req.user.id]);
  res.json({ ok: true });
});

function hashResetToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

router.post('/forgot-password', authLimiter, async (req, res) => {
  const { email } = z
    .object({ email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(190) })
    .parse(req.body);

  // Always return the same message to avoid account enumeration.
  const generic = { ok: true, message: 'If an account exists for that email, password reset instructions have been prepared.' };

  const [user] = await query('SELECT id, email, is_active FROM users WHERE email = ?', [email]);
  if (!user || !user.is_active) return res.json(generic);

  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashResetToken(token);
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  await query('UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [user.id]);
  await query('INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)', [user.id, tokenHash, expiresAt]);

  const base = (config.corsOrigins[0] || 'http://localhost:6060').replace(/\/+$/, '');
  const resetUrl = `${base}/reset-password?token=${token}`;

  // No mailer is configured in this project; log the link so the store owner/dev can deliver it.
  console.log(`[password-reset] Reset link for ${user.email}: ${resetUrl}`);

  // In non-production we return the link to make local testing possible.
  if (!config.isProduction) return res.json({ ...generic, devResetUrl: resetUrl });

  return res.json(generic);
});

router.post('/reset-password', authLimiter, async (req, res) => {
  const data = z
    .object({
      token: z.string().min(20).max(200),
      password,
    })
    .parse(req.body);

  const tokenHash = hashResetToken(data.token);
  const [row] = await query(
    `SELECT prt.id, prt.user_id, prt.expires_at, prt.used_at
     FROM password_reset_tokens prt
     JOIN users u ON u.id = prt.user_id AND u.is_active = 1
     WHERE prt.token_hash = ? LIMIT 1`,
    [tokenHash]
  );

  if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) {
    throw badRequest('This reset link is invalid or has expired. Please request a new one.');
  }

  const hash = await bcrypt.hash(data.password, 12);
  await query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, row.user_id]);
  await query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = ?', [row.id]);
  // Invalidate any other outstanding tokens for this user.
  await query('UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [row.user_id]);

  res.json({ ok: true, message: 'Password updated. You can now sign in.' });
});

export default router;
