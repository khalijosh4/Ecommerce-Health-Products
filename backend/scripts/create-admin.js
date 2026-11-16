// Creates (or promotes) an admin account. Credentials come from the command line
// or environment so nothing is hard-coded:
//   npm run create-admin -- --email you@example.com --password "S0me-strong-pass" --first Jane --last Doe
//   (or set ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_FIRST_NAME / ADMIN_LAST_NAME)
import bcrypt from 'bcryptjs';
import 'dotenv/config';
import { pool } from '../src/db.js';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const email = (arg('email') || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const password = arg('password') || process.env.ADMIN_PASSWORD || '';
const first = arg('first') || process.env.ADMIN_FIRST_NAME || 'Store';
const last = arg('last') || process.env.ADMIN_LAST_NAME || 'Admin';
const role = arg('role') === 'staff' ? 'staff' : 'admin';

if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error('Provide a valid --email.');
  process.exit(1);
}
if (password.length < 10 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
  console.error('Admin password must be at least 10 characters and include letters and numbers.');
  process.exit(1);
}

try {
  const hash = await bcrypt.hash(password, 12);
  const [rows] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
  if (rows.length) {
    await pool.execute('UPDATE users SET role = ?, password_hash = ?, is_active = 1 WHERE id = ?', [role, hash, rows[0].id]);
    console.log(`Updated existing user ${email} → ${role}.`);
  } else {
    await pool.execute(
      'INSERT INTO users (first_name, last_name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
      [first, last, email, hash, role]
    );
    console.log(`Created ${role} ${email}.`);
  }
} catch (err) {
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
