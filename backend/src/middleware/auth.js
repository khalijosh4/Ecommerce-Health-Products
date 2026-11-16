import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';
import { forbidden, unauthorized } from './errors.js';

export const AUTH_COOKIE = 'hs_token';

export function signToken(user) {
  return jwt.sign({ sub: String(user.id), role: user.role }, config.jwt.secret, {
    expiresIn: config.jwt.expiresIn,
    algorithm: 'HS256',
  });
}

export function setAuthCookie(res, token) {
  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(AUTH_COOKIE, { httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', path: '/' });
}

function readToken(req) {
  const header = req.get('authorization');
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return req.cookies?.[AUTH_COOKIE];
}

/**
 * Loads the user from the token on every request so that role changes and
 * deactivations take effect immediately (not only when the token expires).
 */
async function loadUser(req) {
  const token = readToken(req);
  if (!token) return null;
  let payload;
  try {
    payload = jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
  const rows = await query(
    'SELECT id, first_name, last_name, email, phone, role, is_active FROM users WHERE id = ?',
    [Number(payload.sub)]
  );
  const user = rows[0];
  if (!user || !user.is_active) return null;
  return user;
}

export async function optionalAuth(req, res, next) {
  req.user = await loadUser(req);
  next();
}

export async function requireAuth(req, res, next) {
  req.user = await loadUser(req);
  if (!req.user) throw unauthorized();
  next();
}

export function requireRole(...roles) {
  return async (req, res, next) => {
    if (!req.user) req.user = await loadUser(req);
    if (!req.user) throw unauthorized();
    if (!roles.includes(req.user.role)) throw forbidden();
    next();
  };
}

export const requireStaff = requireRole('staff', 'admin');
export const requireAdmin = requireRole('admin');
