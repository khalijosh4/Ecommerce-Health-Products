import assert from 'node:assert/strict';
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import { createFirstAdminSetup } from '../src/services/firstAdmin.js';

const person = { firstName: 'Jane', lastName: 'Doe', email: 'boss@example.com', password: 'chosen-pass-123' };

function fakeDb({ admins = 0, insertError } = {}) {
  const db = {
    admins,
    inserts: [],
    async query(sql, params) {
      if (sql.startsWith('SELECT')) return [Array.from({ length: db.admins }, () => ({ id: 1 }))];
      if (insertError) throw insertError;
      db.inserts.push(params);
      db.admins++;
      return [{ insertId: 7 }];
    },
  };
  return db;
}

test('the right code creates one admin, then stops working', async () => {
  const db = fakeDb();
  const setup = createFirstAdminSetup(db);
  const code = await setup.issueCode();
  assert.equal(await setup.createAdmin({ code: ` ${code.toUpperCase()} `, ...person }), 7);
  assert.equal(db.inserts[0][4], 'admin');
  assert.ok(await bcrypt.compare(person.password, db.inserts[0][3]));
  db.admins = 0; // even if the admin is removed later, the old code is dead
  await assert.rejects(setup.createAdmin({ code, ...person }), { status: 403 });
});

test('a wrong code, an empty code, or no issued code is refused', async () => {
  const db = fakeDb();
  const setup = createFirstAdminSetup(db);
  await assert.rejects(setup.createAdmin({ code: '', ...person }), { status: 403 });
  await setup.issueCode();
  await assert.rejects(setup.createAdmin({ code: '00000-00000-00000-00000', ...person }), { status: 403 });
  await assert.rejects(setup.createAdmin({ code: '', ...person }), { status: 403 });
  assert.equal(db.inserts.length, 0);
});

test('two requests at the same time create only one admin', async () => {
  const db = fakeDb();
  const setup = createFirstAdminSetup(db);
  const code = await setup.issueCode();
  const results = await Promise.allSettled([1, 2].map((n) => setup.createAdmin({ code, ...person, email: `a${n}@example.com` })));
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(db.inserts.length, 1);
});

test('no code is issued when an admin exists', async () => {
  assert.equal(await createFirstAdminSetup(fakeDb({ admins: 1 })).issueCode(), null);
});

test('an existing customer account is not promoted, and the code still works after', async () => {
  const db = fakeDb({ insertError: Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' }) });
  const setup = createFirstAdminSetup(db);
  const code = await setup.issueCode();
  await assert.rejects(setup.createAdmin({ code, ...person }), { status: 409 });
  setup.checkCode(code);
});
