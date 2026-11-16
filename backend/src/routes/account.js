import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { badRequest, notFound } from '../middleware/errors.js';
import { idParam, kenyanPhone } from '../utils/helpers.js';
import { mapProduct } from './catalog.js';

const router = Router();
router.use(requireAuth);

/* ---------------- Addresses ---------------- */

const addressSchema = z.object({
  label: z.string().trim().max(40).optional().nullable(),
  recipientName: z.string().trim().min(2, 'Recipient name is required.').max(160),
  phone: kenyanPhone,
  countyId: z.coerce.number().int().positive('Select a county.'),
  town: z.string().trim().min(2, 'Town / area is required.').max(120),
  street: z.string().trim().min(2, 'Street / building is required.').max(255),
  landmark: z.string().trim().max(255).optional().nullable(),
  isDefault: z.boolean().optional(),
});

function mapAddress(a) {
  return {
    id: a.id,
    label: a.label,
    recipientName: a.recipient_name,
    phone: a.phone,
    countyId: a.county_id,
    county: a.county_name,
    deliveryFee: a.delivery_fee == null ? null : Number(a.delivery_fee),
    town: a.town,
    street: a.street,
    landmark: a.landmark,
    isDefault: Boolean(a.is_default),
  };
}

async function listAddresses(userId) {
  const rows = await query(
    `SELECT a.*, dc.name AS county_name, dc.delivery_fee FROM addresses a
     JOIN delivery_counties dc ON dc.id = a.county_id
     WHERE a.user_id = ? ORDER BY a.is_default DESC, a.id DESC`,
    [userId]
  );
  return rows.map(mapAddress);
}

async function assertCounty(conn, countyId) {
  const [rows] = await conn.execute('SELECT id FROM delivery_counties WHERE id = ? AND is_active = 1', [countyId]);
  if (!rows.length) throw badRequest('We do not currently deliver to the selected county.');
}

router.get('/addresses', async (req, res) => {
  res.json({ addresses: await listAddresses(req.user.id) });
});

router.post('/addresses', async (req, res) => {
  const d = addressSchema.parse(req.body);
  await withTransaction(async (conn) => {
    await assertCounty(conn, d.countyId);
    const [[{ n }]] = await conn.execute('SELECT COUNT(*) AS n FROM addresses WHERE user_id = ?', [req.user.id]);
    if (n >= 10) throw badRequest('You can save up to 10 addresses.');
    const makeDefault = d.isDefault || n === 0;
    if (makeDefault) await conn.execute('UPDATE addresses SET is_default = 0 WHERE user_id = ?', [req.user.id]);
    await conn.execute(
      `INSERT INTO addresses (user_id, label, recipient_name, phone, county_id, town, street, landmark, is_default)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, d.label || null, d.recipientName, d.phone, d.countyId, d.town, d.street, d.landmark || null, makeDefault ? 1 : 0]
    );
  });
  res.status(201).json({ addresses: await listAddresses(req.user.id) });
});

router.put('/addresses/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const d = addressSchema.parse(req.body);
  await withTransaction(async (conn) => {
    const [own] = await conn.execute('SELECT id FROM addresses WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!own.length) throw notFound('Address not found.');
    await assertCounty(conn, d.countyId);
    if (d.isDefault) await conn.execute('UPDATE addresses SET is_default = 0 WHERE user_id = ?', [req.user.id]);
    await conn.execute(
      `UPDATE addresses SET label = ?, recipient_name = ?, phone = ?, county_id = ?, town = ?, street = ?, landmark = ?,
         is_default = IF(?, 1, is_default) WHERE id = ?`,
      [d.label || null, d.recipientName, d.phone, d.countyId, d.town, d.street, d.landmark || null, d.isDefault ? 1 : 0, id]
    );
  });
  res.json({ addresses: await listAddresses(req.user.id) });
});

router.delete('/addresses/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  await withTransaction(async (conn) => {
    const [rows] = await conn.execute('SELECT is_default FROM addresses WHERE id = ? AND user_id = ?', [id, req.user.id]);
    if (!rows.length) throw notFound('Address not found.');
    await conn.execute('DELETE FROM addresses WHERE id = ?', [id]);
    if (rows[0].is_default) {
      await conn.execute(
        'UPDATE addresses SET is_default = 1 WHERE user_id = ? ORDER BY id DESC LIMIT 1',
        [req.user.id]
      );
    }
  });
  res.json({ addresses: await listAddresses(req.user.id) });
});

/* ---------------- Wishlist ---------------- */

async function listWishlist(userId) {
  const rows = await query(
    `SELECT p.*, c.name AS category_name, c.slug AS category_slug,
       (SELECT url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS primary_image
     FROM wishlist_items w JOIN products p ON p.id = w.product_id
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE w.user_id = ? AND p.is_active = 1 ORDER BY w.created_at DESC`,
    [userId]
  );
  return rows.map((p) => mapProduct(p));
}

router.get('/wishlist', async (req, res) => {
  res.json({ items: await listWishlist(req.user.id) });
});

router.post('/wishlist/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const [p] = await query('SELECT id FROM products WHERE id = ? AND is_active = 1', [id]);
  if (!p) throw notFound('Product not found.');
  await query('INSERT IGNORE INTO wishlist_items (user_id, product_id) VALUES (?, ?)', [req.user.id, id]);
  res.status(201).json({ items: await listWishlist(req.user.id) });
});

router.delete('/wishlist/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  await query('DELETE FROM wishlist_items WHERE user_id = ? AND product_id = ?', [req.user.id, id]);
  res.json({ items: await listWishlist(req.user.id) });
});

export default router;
