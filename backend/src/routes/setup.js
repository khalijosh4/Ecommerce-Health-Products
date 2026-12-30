import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { audit } from '../middleware/audit.js';
import { setAuthCookie, signToken } from '../middleware/auth.js';
import { conflict } from '../middleware/errors.js';
import { createFirstAdminSetup } from '../services/firstAdmin.js';
import { publicUser } from './auth.js';

const router = Router();
export const firstAdminSetup = createFirstAdminSetup(pool);

const setupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});

const codeSchema = z.object({ code: z.string().trim().min(1, 'Enter the setup code.').max(100) });

const adminSchema = codeSchema.extend({
  firstName: z.string().trim().min(1, 'First name is required.').max(80),
  lastName: z.string().trim().min(1, 'Last name is required.').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(190),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters.')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must contain a letter.')
    .regex(/[0-9]/, 'Password must contain a number.'),
});

router.get('/', async (req, res) => {
  res.json({ needed: await firstAdminSetup.needed() });
});

router.post('/admin', setupLimiter, async (req, res) => {
  if (!(await firstAdminSetup.needed())) throw conflict('This store already has an admin.');
  firstAdminSetup.checkCode(codeSchema.parse(req.body).code);
  const id = await firstAdminSetup.createAdmin(adminSchema.parse(req.body));
  const [user] = await query('SELECT * FROM users WHERE id = ?', [id]);
  req.user = user;
  await audit(req, 'admin.first_setup', 'user', id, { email: user.email });
  setAuthCookie(res, signToken(user));
  res.status(201).json({ user: publicUser(user) });
});

export default router;
