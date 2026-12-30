import { Router } from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { requireAdmin, requireStaff } from '../middleware/auth.js';
import { audit } from '../middleware/audit.js';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../middleware/errors.js';
import { idParam, kenyanPhone, paginate, slugify } from '../utils/helpers.js';
import { mapProduct } from './catalog.js';
import { loadOrderDetail, mapOrder, ORDER_STATUSES, restockOrder, STATUS_TRANSITIONS } from '../services/orders.js';

const router = Router();
router.use(requireStaff);

/* ---------------- Image uploads ---------------- */

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const uploadRoot = path.isAbsolute(config.uploadDir)
  ? config.uploadDir
  : path.resolve(backendRoot, config.uploadDir);
export const productUploadDir = path.join(uploadRoot, 'products');
fs.mkdirSync(productUploadDir, { recursive: true });

const ALLOWED_IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 8 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES[file.mimetype]) cb(null, true);
    else cb(badRequest('Only JPG, PNG or WEBP images are allowed.'));
  },
});

/** Check magic bytes so a renamed non-image can't be stored. */
function sniffImage(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return '.webp';
  return null;
}

async function saveImage(file) {
  const ext = sniffImage(file.buffer);
  if (!ext) throw badRequest(`${file.originalname} is not a valid image.`);
  const name = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
  await fsp.writeFile(path.join(productUploadDir, name), file.buffer);
  // Keep a copy in MySQL as a fallback if files are lost or not synced on deploy.
  try {
    await query(
      'INSERT INTO media_files (filename, mime_type, data, size_bytes) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), mime_type = VALUES(mime_type), size_bytes = VALUES(size_bytes)',
      [name, file.mimetype, file.buffer, file.buffer.length]
    );
  } catch (err) {
    console.warn('Image DB backup skipped:', err.message);
  }
  return `/uploads/products/${name}`;
}

async function deleteImageFile(url) {
  if (!url?.startsWith('/uploads/products/')) return;
  const name = path.basename(url);
  const file = path.join(productUploadDir, name);
  await fsp.unlink(file).catch(() => {});
  await query('DELETE FROM media_files WHERE filename = ?', [name]).catch(() => {});
}

/* ---------------- Dashboard ---------------- */

router.get('/dashboard', async (req, res) => {
  const [[totals], [today], lowStock, recent, statusCounts] = await Promise.all([
    query(`SELECT
        COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total END), 0) AS revenue,
        COUNT(*) AS orders,
        SUM(status = 'pending') AS pending_orders,
        (SELECT COUNT(*) FROM users WHERE role = 'customer') AS customers,
        (SELECT COUNT(*) FROM products WHERE is_active = 1) AS products
      FROM orders WHERE status <> 'cancelled'`),
    query(`SELECT COUNT(*) AS orders, COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total END), 0) AS revenue
      FROM orders WHERE status <> 'cancelled' AND created_at >= UTC_DATE()`),
    query(`SELECT id, name, sku, stock_quantity, low_stock_threshold FROM products
      WHERE is_active = 1 AND stock_quantity <= low_stock_threshold ORDER BY stock_quantity ASC LIMIT 10`),
    query(`SELECT o.*, u.first_name AS customer_first, u.last_name AS customer_last, u.email AS customer_email
      FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC, o.id DESC LIMIT 8`),
    query('SELECT status, COUNT(*) AS n FROM orders GROUP BY status'),
  ]);
  res.json({
    totals: {
      revenue: Number(totals.revenue),
      orders: Number(totals.orders),
      pendingOrders: Number(totals.pending_orders || 0),
      customers: Number(totals.customers),
      products: Number(totals.products),
      todayOrders: Number(today.orders),
      todayRevenue: Number(today.revenue),
    },
    lowStock: lowStock.map((p) => ({ id: p.id, name: p.name, sku: p.sku, stock: p.stock_quantity, threshold: p.low_stock_threshold })),
    recentOrders: recent.map(mapOrder),
    statusCounts: Object.fromEntries(statusCounts.map((s) => [s.status, Number(s.n)])),
  });
});

/* ---------------- Categories ---------------- */

const categorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().max(140).optional().or(z.literal('')),
  description: z.string().trim().max(2000).optional().nullable(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  sortOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.get('/categories', async (req, res) => {
  const rows = await query(
    `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
     FROM categories c ORDER BY c.sort_order, c.name`
  );
  res.json({
    categories: rows.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      imageUrl: c.image_url,
      sortOrder: c.sort_order,
      isActive: Boolean(c.is_active),
      productCount: Number(c.product_count),
    })),
  });
});

router.post('/categories', async (req, res) => {
  const d = categorySchema.parse(req.body);
  const slug = slugify(d.slug || d.name);
  if (!slug) throw badRequest('Category name must contain letters or numbers.');
  const r = await query(
    'INSERT INTO categories (name, slug, description, image_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)',
    [d.name, slug, d.description || null, d.imageUrl || null, d.sortOrder ?? 0, d.isActive === false ? 0 : 1]
  );
  await audit(req, 'category.create', 'category', r.insertId, { name: d.name });
  res.status(201).json({ id: r.insertId });
});

router.put('/categories/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const d = categorySchema.parse(req.body);
  const slug = slugify(d.slug || d.name);
  const r = await query(
    'UPDATE categories SET name = ?, slug = ?, description = ?, image_url = ?, sort_order = ?, is_active = ? WHERE id = ?',
    [d.name, slug, d.description || null, d.imageUrl || null, d.sortOrder ?? 0, d.isActive === false ? 0 : 1, id]
  );
  if (!r.affectedRows) throw notFound('Category not found.');
  await audit(req, 'category.update', 'category', id, d);
  res.json({ ok: true });
});

router.delete('/categories/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const [{ n }] = await query('SELECT COUNT(*) AS n FROM products WHERE category_id = ?', [id]);
  if (n > 0) throw conflict('Move or delete the products in this category first.');
  const r = await query('DELETE FROM categories WHERE id = ?', [id]);
  if (!r.affectedRows) throw notFound('Category not found.');
  await audit(req, 'category.delete', 'category', id);
  res.json({ ok: true });
});

/* ---------------- Products ---------------- */

const optionalText = (max) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);

const productSchema = z
  .object({
    name: z.string().trim().min(2, 'Name is required.').max(200),
    slug: z.string().trim().max(220).optional().or(z.literal('')),
    sku: z.string().trim().min(1, 'SKU is required.').max(64),
    categoryId: z.coerce.number().int().positive().nullable().optional(),
    shortDescription: optionalText(500),
    description: optionalText(10000),
    ingredients: optionalText(5000),
    usageInfo: optionalText(5000),
    warnings: optionalText(5000),
    brand: optionalText(120),
    sizeLabel: optionalText(60),
    price: z.coerce.number().min(0, 'Price cannot be negative.').max(10_000_000),
    compareAtPrice: z.coerce.number().min(0).max(10_000_000).nullable().optional(),
    stockQuantity: z.coerce.number().int().min(0).max(1_000_000),
    lowStockThreshold: z.coerce.number().int().min(0).max(100_000).optional(),
    isActive: z.boolean().optional(),
    isFeatured: z.boolean().optional(),
  })
  .refine((d) => d.compareAtPrice == null || d.compareAtPrice === 0 || d.compareAtPrice > d.price, {
    message: 'Compare-at price must be higher than the selling price.',
    path: ['compareAtPrice'],
  });

function productParams(d) {
  return [
    d.categoryId ?? null,
    d.name,
    slugify(d.slug || d.name),
    d.sku,
    d.shortDescription,
    d.description,
    d.ingredients,
    d.usageInfo,
    d.warnings,
    d.brand,
    d.sizeLabel,
    d.price,
    d.compareAtPrice || null,
    d.stockQuantity,
    d.lowStockThreshold ?? 5,
    d.isActive === false ? 0 : 1,
    d.isFeatured ? 1 : 0,
  ];
}

/**
 * Validates SKU uniqueness and resolves the URL slug. An explicitly entered slug must be
 * unique; a slug generated from the name gets "-2", "-3"… appended when needed.
 */
function productParamsWithSlug(d, slug) {
  const p = productParams(d);
  p[2] = slug;
  return p;
}

async function resolveProductIdentity(d, excludeId = 0) {
  const [skuTaken] = await query('SELECT id FROM products WHERE sku = ? AND id <> ?', [d.sku, excludeId]);
  if (skuTaken) throw new HttpError(400, 'Please check the highlighted fields.', undefined, [{ path: 'sku', message: 'Another product already uses this SKU.' }]);
  const base = slugify(d.slug || d.name);
  if (!base) throw new HttpError(400, 'Please check the highlighted fields.', undefined, [{ path: 'name', message: 'Name must contain letters or numbers.' }]);
  const rows = await query('SELECT slug FROM products WHERE (slug = ? OR slug LIKE ?) AND id <> ?', [base, `${base}-%`, excludeId]);
  const taken = new Set(rows.map((r) => r.slug));
  if (!taken.has(base)) return base;
  if (d.slug) throw new HttpError(400, 'Please check the highlighted fields.', undefined, [{ path: 'slug', message: 'Another product already uses this URL slug.' }]);
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

router.get('/products', async (req, res) => {
  const f = z
    .object({
      q: z.string().trim().max(100).optional(),
      category: z.coerce.number().int().optional(),
      status: z.enum(['active', 'inactive', 'low_stock', 'out_of_stock']).optional(),
      page: z.coerce.number().optional(),
      limit: z.coerce.number().optional(),
    })
    .parse(req.query);
  const { page, limit, offset } = paginate(f, { defaultLimit: 20, maxLimit: 100 });
  const where = ['1=1'];
  const params = [];
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
    where.push('(p.name LIKE ? OR p.sku LIKE ? OR p.brand LIKE ?)');
    params.push(like, like, like);
  }
  if (f.category) {
    where.push('p.category_id = ?');
    params.push(f.category);
  }
  if (f.status === 'active') where.push('p.is_active = 1');
  if (f.status === 'inactive') where.push('p.is_active = 0');
  if (f.status === 'low_stock') where.push('p.stock_quantity <= p.low_stock_threshold AND p.stock_quantity > 0');
  if (f.status === 'out_of_stock') where.push('p.stock_quantity = 0');
  const w = where.join(' AND ');
  const rows = await query(
    `SELECT p.*, c.name AS category_name, c.slug AS category_slug,
      (SELECT url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS primary_image
     FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE ${w}
     ORDER BY p.updated_at DESC, p.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM products p WHERE ${w}`, params);
  res.json({
    products: rows.map((p) => mapProduct(p)),
    pagination: { page, limit, total: Number(total), pages: Math.max(1, Math.ceil(Number(total) / limit)) },
  });
});

router.get('/products/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const [p] = await query(
    `SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p
     LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?`,
    [id]
  );
  if (!p) throw notFound('Product not found.');
  const images = await query('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order, id', [id]);
  res.json({ product: mapProduct(p, images) });
});

router.post('/products', async (req, res) => {
  const d = productSchema.parse(req.body);
  const r = await query(
    `INSERT INTO products (category_id, name, slug, sku, short_description, description, ingredients, usage_info, warnings,
       brand, size_label, price, compare_at_price, stock_quantity, low_stock_threshold, is_active, is_featured)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    productParamsWithSlug(d, await resolveProductIdentity(d))
  );
  await audit(req, 'product.create', 'product', r.insertId, { name: d.name, sku: d.sku, price: d.price, stock: d.stockQuantity });
  res.status(201).json({ id: r.insertId });
});

router.put('/products/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  // Stock is NOT changed here: edits made from a form loaded earlier would overwrite
  // stock sold in the meantime. Use POST /products/:id/stock (atomic + audited) instead.
  const d = productSchema.parse({ ...req.body, stockQuantity: 0 });
  const [before] = await query('SELECT price, is_active FROM products WHERE id = ?', [id]);
  if (!before) throw notFound('Product not found.');
  const params = productParamsWithSlug(d, await resolveProductIdentity(d, id));
  params.splice(13, 1); // drop stock_quantity
  await query(
    `UPDATE products SET category_id = ?, name = ?, slug = ?, sku = ?, short_description = ?, description = ?, ingredients = ?,
       usage_info = ?, warnings = ?, brand = ?, size_label = ?, price = ?, compare_at_price = ?,
       low_stock_threshold = ?, is_active = ?, is_featured = ? WHERE id = ?`,
    [...params, id]
  );
  await audit(req, 'product.update', 'product', id, {
    name: d.name,
    price: { from: Number(before.price), to: d.price },
    active: d.isActive !== false,
  });
  res.json({ ok: true });
});

router.delete('/products/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const [p] = await query('SELECT name FROM products WHERE id = ?', [id]);
  if (!p) throw notFound('Product not found.');
  const [{ n }] = await query('SELECT COUNT(*) AS n FROM order_items WHERE product_id = ?', [id]);
  if (n > 0) {
    // Keep order history intact: products that were ordered are archived, not deleted.
    await query('UPDATE products SET is_active = 0 WHERE id = ?', [id]);
    await audit(req, 'product.archive', 'product', id, { name: p.name, reason: 'has orders' });
    return res.json({ ok: true, archived: true, message: 'Product has past orders, so it was hidden instead of deleted.' });
  }
  const images = await query('SELECT url FROM product_images WHERE product_id = ?', [id]);
  await query('DELETE FROM products WHERE id = ?', [id]);
  await Promise.all(images.map((i) => deleteImageFile(i.url)));
  await audit(req, 'product.delete', 'product', id, { name: p.name });
  res.json({ ok: true, archived: false });
});

router.post('/products/:id/images', upload.array('images', 8), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const [p] = await query('SELECT id FROM products WHERE id = ?', [id]);
  if (!p) throw notFound('Product not found.');
  if (!req.files?.length) throw badRequest('Choose at least one image.');
  const [{ maxOrder }] = await query('SELECT COALESCE(MAX(sort_order), -1) AS maxOrder FROM product_images WHERE product_id = ?', [id]);
  let order = Number(maxOrder);
  const saved = [];
  for (const file of req.files) {
    const url = await saveImage(file);
    saved.push(url);
    await query('INSERT INTO product_images (product_id, url, alt_text, sort_order) VALUES (?, ?, ?, ?)', [
      id,
      url,
      (req.body.altText || '').slice(0, 200) || null,
      ++order,
    ]);
  }
  await audit(req, 'product.images.add', 'product', id, { count: saved.length });
  const images = await query('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order, id', [id]);
  res.status(201).json({ images: images.map((i) => ({ id: i.id, url: i.url, altText: i.alt_text })) });
});

router.put('/products/:id/images/order', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { imageIds } = z.object({ imageIds: z.array(z.coerce.number().int().positive()).max(50) }).parse(req.body);
  await withTransaction(async (conn) => {
    for (let i = 0; i < imageIds.length; i++) {
      await conn.execute('UPDATE product_images SET sort_order = ? WHERE id = ? AND product_id = ?', [i, imageIds[i], id]);
    }
  });
  res.json({ ok: true });
});

router.delete('/products/:id/images/:imageId', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const imageId = z.coerce.number().int().positive().parse(req.params.imageId);
  const [img] = await query('SELECT url FROM product_images WHERE id = ? AND product_id = ?', [imageId, id]);
  if (!img) throw notFound('Image not found.');
  await query('DELETE FROM product_images WHERE id = ?', [imageId]);
  await deleteImageFile(img.url);
  await audit(req, 'product.images.delete', 'product', id, { imageId });
  res.json({ ok: true });
});

/** Quick inventory adjustment (+/-) with a reason, e.g. restock or damaged goods. */
router.post('/products/:id/stock', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const d = z
    .object({
      change: z.coerce.number().int().refine((n) => n !== 0, 'Change cannot be zero.'),
      reason: z.string().trim().min(2, 'Give a reason.').max(200),
    })
    .parse(req.body);
  const result = await withTransaction(async (conn) => {
    const [[p]] = await conn.execute('SELECT stock_quantity FROM products WHERE id = ? FOR UPDATE', [id]);
    if (!p) throw notFound('Product not found.');
    const next = p.stock_quantity + d.change;
    if (next < 0) throw badRequest(`Stock cannot go below zero (current: ${p.stock_quantity}).`);
    await conn.execute('UPDATE products SET stock_quantity = ? WHERE id = ?', [next, id]);
    await audit(req, 'product.stock.adjust', 'product', id, { from: p.stock_quantity, to: next, reason: d.reason }, conn);
    return next;
  });
  res.json({ stockQuantity: result });
});

/* ---------------- Orders ---------------- */

router.get('/orders', async (req, res) => {
  const f = z
    .object({
      q: z.string().trim().max(100).optional(),
      status: z.enum(ORDER_STATUSES).optional(),
      paymentStatus: z.enum(['unpaid', 'pending', 'paid', 'failed', 'refunded']).optional(),
      paymentMethod: z.enum(['mpesa', 'cod']).optional(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      page: z.coerce.number().optional(),
      limit: z.coerce.number().optional(),
    })
    .parse(req.query);
  const { page, limit, offset } = paginate(f, { defaultLimit: 20, maxLimit: 100 });
  const where = ['1=1'];
  const params = [];
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
    where.push('(o.order_number LIKE ? OR u.email LIKE ? OR CONCAT(u.first_name, " ", u.last_name) LIKE ? OR o.ship_phone LIKE ?)');
    params.push(like, like, like, like);
  }
  if (f.status) (where.push('o.status = ?'), params.push(f.status));
  if (f.paymentStatus) (where.push('o.payment_status = ?'), params.push(f.paymentStatus));
  if (f.paymentMethod) (where.push('o.payment_method = ?'), params.push(f.paymentMethod));
  if (f.from) (where.push('o.created_at >= ?'), params.push(`${f.from} 00:00:00`));
  if (f.to) (where.push('o.created_at <= ?'), params.push(`${f.to} 23:59:59`));
  const w = where.join(' AND ');
  const rows = await query(
    `SELECT o.*, u.first_name AS customer_first, u.last_name AS customer_last, u.email AS customer_email,
       (SELECT COALESCE(SUM(quantity),0) FROM order_items WHERE order_id = o.id) AS item_count
     FROM orders o JOIN users u ON u.id = o.user_id WHERE ${w}
     ORDER BY o.created_at DESC, o.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM orders o JOIN users u ON u.id = o.user_id WHERE ${w}`, params);
  res.json({
    orders: rows.map(mapOrder),
    pagination: { page, limit, total: Number(total), pages: Math.max(1, Math.ceil(Number(total) / limit)) },
  });
});

router.get('/orders/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const order = await loadOrderDetail(id);
  if (!order) throw notFound('Order not found.');
  res.json({ order, allowedTransitions: STATUS_TRANSITIONS[order.status] });
});

router.put('/orders/:id/status', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const d = z
    .object({ status: z.enum(ORDER_STATUSES), note: z.string().trim().max(500).optional(), trackingNote: z.string().trim().max(500).optional() })
    .parse(req.body);
  await withTransaction(async (conn) => {
    const [[o]] = await conn.execute('SELECT * FROM orders WHERE id = ? FOR UPDATE', [id]);
    if (!o) throw notFound('Order not found.');
    if (!STATUS_TRANSITIONS[o.status].includes(d.status)) {
      throw badRequest(`An order that is "${o.status}" cannot be moved to "${d.status}".`);
    }
    await conn.execute('UPDATE orders SET status = ?, tracking_note = COALESCE(?, tracking_note) WHERE id = ?', [
      d.status,
      d.trackingNote || null,
      id,
    ]);
    await conn.execute('INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)', [
      id,
      d.status,
      d.note || null,
      req.user.id,
    ]);
    if (d.status === 'cancelled') {
      await restockOrder(conn, id);
      await conn.execute("UPDATE payments SET status = 'cancelled' WHERE order_id = ? AND status = 'pending'", [id]);
    }
    // Cash on delivery is collected on delivery.
    if (d.status === 'delivered' && o.payment_method === 'cod' && o.payment_status !== 'paid') {
      await conn.execute("UPDATE orders SET payment_status = 'paid' WHERE id = ?", [id]);
      await conn.execute("UPDATE payments SET status = 'paid', result_desc = 'Cash collected on delivery' WHERE order_id = ? AND method = 'cod' AND status = 'pending'", [id]);
    }
    await audit(req, 'order.status', 'order', id, { from: o.status, to: d.status, note: d.note }, conn);
  });
  const order = await loadOrderDetail(id);
  res.json({ order, allowedTransitions: STATUS_TRANSITIONS[order.status] });
});

router.put('/orders/:id/payment-status', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const d = z
    .object({ paymentStatus: z.enum(['unpaid', 'paid', 'refunded']), note: z.string().trim().min(3, 'Give a reason.').max(255) })
    .parse(req.body);
  await withTransaction(async (conn) => {
    const [[o]] = await conn.execute('SELECT payment_status, payment_method, total FROM orders WHERE id = ? FOR UPDATE', [id]);
    if (!o) throw notFound('Order not found.');
    await conn.execute('UPDATE orders SET payment_status = ? WHERE id = ?', [d.paymentStatus, id]);
    if (d.paymentStatus === 'paid' && o.payment_method === 'cod') {
      await conn.execute("UPDATE payments SET status = 'paid', result_desc = ? WHERE order_id = ? AND method = 'cod' AND status = 'pending'", [d.note, id]);
    }
    if (d.paymentStatus === 'refunded') {
      await conn.execute("UPDATE payments SET status = 'refunded', result_desc = ? WHERE order_id = ? AND status = 'paid'", [d.note, id]);
    }
    await audit(req, 'order.payment_status', 'order', id, { from: o.payment_status, to: d.paymentStatus, note: d.note }, conn);
  });
  res.json({ order: await loadOrderDetail(id) });
});

/* ---------------- Payments ---------------- */

router.get('/payments', async (req, res) => {
  const f = z
    .object({
      status: z.enum(['pending', 'paid', 'failed', 'cancelled', 'refunded']).optional(),
      method: z.enum(['mpesa', 'cod']).optional(),
      q: z.string().trim().max(100).optional(),
      page: z.coerce.number().optional(),
      limit: z.coerce.number().optional(),
    })
    .parse(req.query);
  const { page, limit, offset } = paginate(f, { defaultLimit: 25, maxLimit: 100 });
  const where = ['1=1'];
  const params = [];
  if (f.status) (where.push('p.status = ?'), params.push(f.status));
  if (f.method) (where.push('p.method = ?'), params.push(f.method));
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
    where.push('(o.order_number LIKE ? OR p.mpesa_receipt LIKE ? OR p.phone LIKE ?)');
    params.push(like, like, like);
  }
  const w = where.join(' AND ');
  const rows = await query(
    `SELECT p.id, p.order_id, p.method, p.status, p.amount, p.phone, p.mpesa_receipt, p.checkout_request_id, p.result_desc,
       p.created_at, p.updated_at, o.order_number
     FROM payments p JOIN orders o ON o.id = p.order_id WHERE ${w}
     ORDER BY p.created_at DESC, p.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM payments p JOIN orders o ON o.id = p.order_id WHERE ${w}`, params);
  res.json({
    payments: rows.map((p) => ({
      id: p.id,
      orderId: p.order_id,
      orderNumber: p.order_number,
      method: p.method,
      status: p.status,
      amount: Number(p.amount),
      phone: p.phone,
      receipt: p.mpesa_receipt,
      checkoutRequestId: p.checkout_request_id,
      description: p.result_desc,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    })),
    pagination: { page, limit, total: Number(total), pages: Math.max(1, Math.ceil(Number(total) / limit)) },
  });
});

/* ---------------- Customers (admin only) ---------------- */

const createUserSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required.').max(80),
  lastName: z.string().trim().min(1, 'Last name is required.').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(190),
  phone: kenyanPhone.optional().or(z.literal('').transform(() => undefined)),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must contain a letter.')
    .regex(/[0-9]/, 'Password must contain a number.'),
  role: z.enum(['customer', 'staff', 'admin']),
});

router.post('/customers', requireAdmin, async (req, res) => {
  const d = createUserSchema.parse(req.body);
  const existing = await query('SELECT id FROM users WHERE email = ?', [d.email]);
  if (existing.length) throw conflict('An account with this email already exists.');
  const hash = await bcrypt.hash(d.password, 12);
  const r = await query(
    'INSERT INTO users (first_name, last_name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
    [d.firstName, d.lastName, d.email, d.phone ?? null, hash, d.role]
  );
  await audit(req, 'user.create', 'user', r.insertId, { email: d.email, role: d.role });
  const [user] = await query(
    'SELECT id, first_name, last_name, email, phone, role, is_active, created_at FROM users WHERE id = ?',
    [r.insertId]
  );
  res.status(201).json({
    user: {
      id: user.id,
      firstName: user.first_name,
      lastName: user.last_name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      isActive: Boolean(user.is_active),
      createdAt: user.created_at,
    },
  });
});

router.get('/customers', requireAdmin, async (req, res) => {
  const f = z
    .object({ q: z.string().trim().max(100).optional(), role: z.enum(['customer', 'staff', 'admin']).optional(), page: z.coerce.number().optional(), limit: z.coerce.number().optional() })
    .parse(req.query);
  const { page, limit, offset } = paginate(f, { defaultLimit: 20, maxLimit: 100 });
  const where = ['1=1'];
  const params = [];
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
    where.push('(u.email LIKE ? OR CONCAT(u.first_name, " ", u.last_name) LIKE ? OR u.phone LIKE ?)');
    params.push(like, like, like);
  }
  if (f.role) (where.push('u.role = ?'), params.push(f.role));
  const w = where.join(' AND ');
  const rows = await query(
    `SELECT u.id, u.first_name, u.last_name, u.email, u.phone, u.role, u.is_active, u.created_at,
       COUNT(o.id) AS order_count,
       COALESCE(SUM(CASE WHEN o.payment_status = 'paid' THEN o.total END), 0) AS total_spent,
       MAX(o.created_at) AS last_order_at
     FROM users u LEFT JOIN orders o ON o.user_id = u.id AND o.status <> 'cancelled'
     WHERE ${w} GROUP BY u.id ORDER BY u.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
    params
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM users u WHERE ${w}`, params);
  res.json({
    customers: rows.map((u) => ({
      id: u.id,
      name: `${u.first_name} ${u.last_name}`,
      email: u.email,
      phone: u.phone,
      role: u.role,
      isActive: Boolean(u.is_active),
      createdAt: u.created_at,
      orderCount: Number(u.order_count),
      totalSpent: Number(u.total_spent),
      lastOrderAt: u.last_order_at,
    })),
    pagination: { page, limit, total: Number(total), pages: Math.max(1, Math.ceil(Number(total) / limit)) },
  });
});

router.get('/customers/:id', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const [u] = await query('SELECT id, first_name, last_name, email, phone, role, is_active, created_at FROM users WHERE id = ?', [id]);
  if (!u) throw notFound('Customer not found.');
  const orders = await query(
    `SELECT o.*, (SELECT COALESCE(SUM(quantity),0) FROM order_items WHERE order_id = o.id) AS item_count
     FROM orders o WHERE o.user_id = ? ORDER BY o.created_at DESC LIMIT 50`,
    [id]
  );
  const addresses = await query(
    'SELECT a.*, dc.name AS county_name FROM addresses a JOIN delivery_counties dc ON dc.id = a.county_id WHERE a.user_id = ?',
    [id]
  );
  res.json({
    customer: {
      id: u.id,
      firstName: u.first_name,
      lastName: u.last_name,
      email: u.email,
      phone: u.phone,
      role: u.role,
      isActive: Boolean(u.is_active),
      createdAt: u.created_at,
    },
    orders: orders.map(mapOrder),
    addresses: addresses.map((a) => ({ id: a.id, label: a.label, recipientName: a.recipient_name, phone: a.phone, county: a.county_name, town: a.town, street: a.street })),
  });
});

router.put('/customers/:id', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const d = z.object({ role: z.enum(['customer', 'staff', 'admin']).optional(), isActive: z.boolean().optional() }).parse(req.body);
  if (id === req.user.id) throw forbidden('You cannot change your own role or status.');
  const [u] = await query('SELECT role, is_active FROM users WHERE id = ?', [id]);
  if (!u) throw notFound('Customer not found.');
  await query('UPDATE users SET role = COALESCE(?, role), is_active = COALESCE(?, is_active) WHERE id = ?', [
    d.role ?? null,
    d.isActive == null ? null : d.isActive ? 1 : 0,
    id,
  ]);
  await audit(req, 'user.update', 'user', id, { from: { role: u.role, active: Boolean(u.is_active) }, to: d });
  res.json({ ok: true });
});

router.put('/customers/:id/password', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { password } = z
    .object({
      password: z
        .string()
        .min(8, 'Password must be at least 8 characters.')
        .max(128)
        .regex(/[A-Za-z]/, 'Password must contain a letter.')
        .regex(/[0-9]/, 'Password must contain a number.'),
    })
    .parse(req.body);
  const [u] = await query('SELECT id, email FROM users WHERE id = ?', [id]);
  if (!u) throw notFound('User not found.');
  const hash = await bcrypt.hash(password, 12);
  await query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, id]);
  await query('UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [id]).catch(() => {});
  await audit(req, 'user.password.reset', 'user', id, { email: u.email, by: req.user.email });
  res.json({ ok: true });
});

router.delete('/customers/:id', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  if (id === req.user.id) throw forbidden('You cannot delete your own account.');
  const [u] = await query('SELECT id, email, role FROM users WHERE id = ?', [id]);
  if (!u) throw notFound('User not found.');
  try {
    await query('DELETE FROM users WHERE id = ?', [id]);
  } catch (err) {
    if (err?.code === 'ER_ROW_IS_REFERENCED_2' || err?.errno === 1451) {
      throw conflict('This user has related records (such as orders) and cannot be deleted. Deactivate the account instead.');
    }
    throw err;
  }
  await audit(req, 'user.delete', 'user', id, { email: u.email, role: u.role });
  res.json({ ok: true });
});

/* ---------------- Delivery counties ---------------- */

router.get('/delivery/counties', async (req, res) => {
  const rows = await query('SELECT * FROM delivery_counties ORDER BY name');
  res.json({
    counties: rows.map((c) => ({ id: c.id, name: c.name, deliveryFee: Number(c.delivery_fee), estDaysMin: c.est_days_min, estDaysMax: c.est_days_max, isActive: Boolean(c.is_active) })),
  });
});

router.post('/delivery/counties', requireAdmin, async (req, res) => {
  const d = z
    .object({
      name: z.string().trim().min(2).max(80),
      deliveryFee: z.coerce.number().min(0).max(100000),
      estDaysMin: z.coerce.number().int().min(0).max(60),
      estDaysMax: z.coerce.number().int().min(0).max(60),
      isActive: z.boolean().default(true),
    })
    .refine((v) => v.estDaysMax >= v.estDaysMin, { message: 'Max days must be >= min days.', path: ['estDaysMax'] })
    .parse(req.body);
  try {
    const r = await query(
      'INSERT INTO delivery_counties (name, delivery_fee, est_days_min, est_days_max, is_active) VALUES (?, ?, ?, ?, ?)',
      [d.name, d.deliveryFee, d.estDaysMin, d.estDaysMax, d.isActive ? 1 : 0]
    );
    await audit(req, 'delivery.create', 'county', r.insertId, d);
    res.status(201).json({ id: r.insertId });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY') throw conflict('A county with this name already exists.');
    throw err;
  }
});

router.put('/delivery/counties/:id', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const d = z
    .object({
      deliveryFee: z.coerce.number().min(0).max(100000),
      estDaysMin: z.coerce.number().int().min(0).max(60),
      estDaysMax: z.coerce.number().int().min(0).max(60),
      isActive: z.boolean(),
    })
    .refine((v) => v.estDaysMax >= v.estDaysMin, { message: 'Max days must be ≥ min days.', path: ['estDaysMax'] })
    .parse(req.body);
  const r = await query('UPDATE delivery_counties SET delivery_fee = ?, est_days_min = ?, est_days_max = ?, is_active = ? WHERE id = ?', [
    d.deliveryFee,
    d.estDaysMin,
    d.estDaysMax,
    d.isActive ? 1 : 0,
    id,
  ]);
  if (!r.affectedRows) throw notFound('County not found.');
  await audit(req, 'delivery.update', 'county', id, d);
  res.json({ ok: true });
});

/* ---------------- Reports ---------------- */

router.get('/reports', async (req, res) => {
  const f = z
    .object({
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    })
    .parse(req.query);
  const to = f.to || new Date().toISOString().slice(0, 10);
  const from = f.from || new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const range = [`${from} 00:00:00`, `${to} 23:59:59`];

  const [daily, top, byCategory, byMethod, byCounty, [summary]] = await Promise.all([
    query(
      `SELECT DATE(created_at) AS day, COUNT(*) AS orders,
         COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total END), 0) AS revenue
       FROM orders WHERE status <> 'cancelled' AND created_at BETWEEN ? AND ? GROUP BY DATE(created_at) ORDER BY day`,
      range
    ),
    query(
      `SELECT oi.product_id, oi.product_name, SUM(oi.quantity) AS units, SUM(oi.line_total) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status <> 'cancelled' AND o.created_at BETWEEN ? AND ?
       GROUP BY oi.product_id, oi.product_name ORDER BY units DESC LIMIT 10`,
      range
    ),
    query(
      `SELECT COALESCE(c.name, 'Uncategorised') AS category, SUM(oi.line_total) AS revenue, SUM(oi.quantity) AS units
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id
       WHERE o.status <> 'cancelled' AND o.created_at BETWEEN ? AND ? GROUP BY category ORDER BY revenue DESC`,
      range
    ),
    query(
      `SELECT payment_method AS method, COUNT(*) AS orders, SUM(total) AS amount FROM orders
       WHERE status <> 'cancelled' AND created_at BETWEEN ? AND ? GROUP BY payment_method`,
      range
    ),
    query(
      `SELECT ship_county AS county, COUNT(*) AS orders, SUM(total) AS amount FROM orders
       WHERE status <> 'cancelled' AND created_at BETWEEN ? AND ? GROUP BY ship_county ORDER BY orders DESC LIMIT 10`,
      range
    ),
    query(
      `SELECT COUNT(*) AS orders,
         COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total END), 0) AS revenue,
         COALESCE(AVG(total), 0) AS avg_order,
         SUM(status = 'cancelled') AS cancelled
       FROM orders WHERE created_at BETWEEN ? AND ?`,
      range
    ),
  ]);

  // Fill missing days with zeros so charts have a continuous axis.
  const byDay = new Map(daily.map((r) => [new Date(r.day).toISOString().slice(0, 10), r]));
  const series = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d = new Date(d.getTime() + 86400000)) {
    const key = d.toISOString().slice(0, 10);
    const r = byDay.get(key);
    series.push({ day: key, orders: Number(r?.orders ?? 0), revenue: Number(r?.revenue ?? 0) });
  }

  res.json({
    from,
    to,
    summary: {
      orders: Number(summary.orders),
      revenue: Number(summary.revenue),
      averageOrder: Math.round(Number(summary.avg_order) * 100) / 100,
      cancelled: Number(summary.cancelled || 0),
    },
    daily: series,
    topProducts: top.map((t) => ({ productId: t.product_id, name: t.product_name, units: Number(t.units), revenue: Number(t.revenue) })),
    byCategory: byCategory.map((c) => ({ category: c.category, revenue: Number(c.revenue), units: Number(c.units) })),
    byPaymentMethod: byMethod.map((m) => ({ method: m.method, orders: Number(m.orders), amount: Number(m.amount) })),
    byCounty: byCounty.map((c) => ({ county: c.county, orders: Number(c.orders), amount: Number(c.amount) })),
  });
});

/* ---------------- Audit logs (admin only) ---------------- */

router.get('/audit-logs', requireAdmin, async (req, res) => {
  const f = z
    .object({
      entityType: z.string().trim().max(40).optional(),
      action: z.string().trim().max(80).optional(),
      page: z.coerce.number().optional(),
      limit: z.coerce.number().optional(),
    })
    .parse(req.query);
  const { page, limit, offset } = paginate(f, { defaultLimit: 50, maxLimit: 200 });
  const where = ['1=1'];
  const params = [];
  if (f.entityType) (where.push('a.entity_type = ?'), params.push(f.entityType));
  if (f.action) (where.push('a.action LIKE ?'), params.push(`${f.action.replace(/[\\%_]/g, (m) => '\\' + m)}%`));
  const w = where.join(' AND ');
  const rows = await query(
    `SELECT a.*, u.email AS user_email FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     WHERE ${w} ORDER BY a.created_at DESC, a.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params
  );
  const [{ total }] = await query(`SELECT COUNT(*) AS total FROM audit_logs a WHERE ${w}`, params);
  res.json({
    logs: rows.map((l) => ({
      id: Number(l.id),
      user: l.user_email,
      action: l.action,
      entityType: l.entity_type,
      entityId: l.entity_id,
      details: l.details,
      ip: l.ip_address,
      createdAt: l.created_at,
    })),
    pagination: { page, limit, total: Number(total), pages: Math.max(1, Math.ceil(Number(total) / limit)) },
  });
});

export default router;
