import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { conflict, forbidden } from '../middleware/errors.js';

const digest = (code) => crypto.createHash('sha256').update(code).digest();
const normalize = (code) => String(code).toLowerCase().replace(/[^0-9a-f]/g, '');

/**
 * Lets the store owner create the first admin, and nobody else.
 *
 * While there is no admin, the server prints a one-time setup code in its own log.
 * Only somebody who can read that log can use the setup route, so a stranger who
 * finds the page first cannot claim the store. The code lives in memory only: it
 * stops working once an admin exists or the server restarts (which prints a new one).
 *
 * `db` is a mysql2 pool or connection.
 */
export function createFirstAdminSetup(db) {
  let codeHash = null;
  let busy = false;

  async function needed() {
    const [admins] = await db.query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
    return admins.length === 0;
  }

  /** Makes a new code and returns it for printing, or null when an admin exists. */
  async function issueCode() {
    try {
      if (!(await needed())) return null;
    } catch (err) {
      // Migrations not run yet: there is no admin either, and the code will work once they are.
      if (err?.code !== 'ER_NO_SUCH_TABLE') throw err;
    }
    const code = crypto.randomBytes(10).toString('hex');
    codeHash = digest(code);
    return code.match(/.{5}/g).join('-');
  }

  function checkCode(code) {
    if (!codeHash || !crypto.timingSafeEqual(digest(normalize(code)), codeHash)) {
      throw forbidden('The setup code is wrong or has expired. Use the newest one in the server log.');
    }
  }

  /** Creates the admin and returns its id. The code stops working on success. */
  async function createAdmin({ code, firstName, lastName, email, password }) {
    checkCode(code);
    if (busy) throw conflict('Setup is already running. Please wait.');
    busy = true; // one at a time, so two requests can never both create an admin
    try {
      if (!(await needed())) {
        codeHash = null;
        throw conflict('This store already has an admin.');
      }
      const hash = await bcrypt.hash(password, 12);
      const [result] = await db.query(
        'INSERT INTO users (first_name, last_name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
        [firstName, lastName, email, hash, 'admin']
      );
      codeHash = null;
      return result.insertId;
    } catch (err) {
      // Never promote an existing account: whoever registered it may still be signed in.
      if (err?.code === 'ER_DUP_ENTRY') throw conflict('This email already has a customer account. Use another email.');
      throw err;
    } finally {
      busy = false;
    }
  }

  return { needed, issueCode, checkCode, createAdmin };
}
