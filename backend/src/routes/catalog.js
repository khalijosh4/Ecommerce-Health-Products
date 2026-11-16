import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { notFound } from '../middleware/errors.js';
import { paginate } from '../utils/helpers.js';
import { config } from '../config.js';

const router = Router();

const SORTS = {
  newest: 'p.created_at DESC, p.id DESC',
  price_asc: 'p.price ASC, p.id ASC',
  price_desc: 'p.price DESC, p.id DESC',
  name_asc: 'p.name ASC, p.id ASC',
  popular: 'sold DESC, p.id DESC',
};

export function mapProduct(p, images = []) {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    sku: p.sku,
    shortDescription: p.short_description,
    description: p.description,
    ingredients: p.ingredients,
    usageInfo: p.usage_info,
    warnings: p.warnings,
    brand: p.brand,
    sizeLabel: p.size_label,
    price: Number(p.price),
    compareAtPrice: p.compare_at_price == null ? null : Number(p.compare_at_price),
    stockQuantity: p.stock_quantity,
    inStock: p.stock_quantity > 0,
    isFeatured: Boolean(p.is_featured),
    isActive: Boolean(p.is_active),
    lowStockThreshold: p.low_stock_threshold,
    category: p.category_id
      ? { id: p.category_id, name: p.category_name, slug: p.category_slug }
      : null,
    image: images[0]?.url ?? p.primary_image ?? null,
    images: images.map((i) => ({ id: i.id, url: i.url, altText: i.alt_text })),
    createdAt: p.created_at,
  };
}

const PRODUCT_SELECT = `
  SELECT p.*, c.name AS category_name, c.slug AS category_slug,
    (SELECT url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.id LIMIT 1) AS primary_image,
    (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE oi.product_id = p.id AND o.status <> 'cancelled') AS sold
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id`;

router.get('/settings', async (req, res) => {
  res.json({
    storeName: config.store.name,
    currency: 'KES',
    freeDeliveryThreshold: config.store.freeDeliveryThreshold || null,
    paymentMethods: ['mpesa', 'cod'],
  });
});

router.get('/categories', async (req, res) => {
  const rows = await query(
    `SELECT c.id, c.name, c.slug, c.description, c.image_url,
       (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) AS product_count
     FROM categories c WHERE c.is_active = 1 ORDER BY c.sort_order, c.name`
  );
  res.json({
    categories: rows.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      imageUrl: c.image_url,
      productCount: Number(c.product_count),
    })),
  });
});

const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(140).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  inStock: z.enum(['true', 'false']).optional(),
  featured: z.enum(['true', 'false']).optional(),
  onSale: z.enum(['true', 'false']).optional(),
  brand: z.string().trim().max(120).optional(),
  sort: z.enum(Object.keys(SORTS)).optional(),
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
});

router.get('/products', async (req, res) => {
  const f = listSchema.parse(req.query);
  const { page, limit, offset } = paginate(f, { defaultLimit: 12, maxLimit: 48 });
  const where = ['p.is_active = 1', '(c.id IS NULL OR c.is_active = 1)'];
  const params = [];

  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
    where.push('(p.name LIKE ? OR p.short_description LIKE ? OR p.brand LIKE ? OR c.name LIKE ?)');
    params.push(like, like, like, like);
  }
  if (f.category) {
    where.push('c.slug = ?');
    params.push(f.category);
  }
  if (f.minPrice != null) {
    where.push('p.price >= ?');
    params.push(f.minPrice);
  }
  if (f.maxPrice != null) {
    where.push('p.price <= ?');
    params.push(f.maxPrice);
  }
  if (f.inStock === 'true') where.push('p.stock_quantity > 0');
  if (f.featured === 'true') where.push('p.is_featured = 1');
  if (f.onSale === 'true') where.push('p.compare_at_price IS NOT NULL AND p.compare_at_price > p.price');
  if (f.brand) {
    where.push('p.brand = ?');
    params.push(f.brand);
  }

  const whereSql = where.join(' AND ');
  const order = SORTS[f.sort || 'newest'];
  // LIMIT/OFFSET are validated integers, safe to inline (mysql2 execute() rejects them as params).
  const rows = await query(`${PRODUCT_SELECT} WHERE ${whereSql} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, params);
  const [{ total }] = await query(
    `SELECT COUNT(*) AS total FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE ${whereSql}`,
    params
  );
  const [range] = await query('SELECT MIN(price) AS minPrice, MAX(price) AS maxPrice FROM products WHERE is_active = 1');
  const brands = await query(
    'SELECT DISTINCT brand FROM products WHERE is_active = 1 AND brand IS NOT NULL AND brand <> "" ORDER BY brand'
  );

  res.json({
    products: rows.map((p) => {
      const m = mapProduct(p);
      delete m.description;
      delete m.ingredients;
      delete m.usageInfo;
      delete m.warnings;
      return m;
    }),
    pagination: { page, limit, total: Number(total), pages: Math.max(1, Math.ceil(Number(total) / limit)) },
    facets: {
      priceRange: { min: Number(range?.minPrice ?? 0), max: Number(range?.maxPrice ?? 0) },
      brands: brands.map((b) => b.brand),
    },
  });
});

router.get('/products/:slug', async (req, res) => {
  const slug = z.string().max(220).parse(req.params.slug);
  const [p] = await query(`${PRODUCT_SELECT} WHERE p.slug = ? AND p.is_active = 1`, [slug]);
  if (!p) throw notFound('Product not found.');
  const images = await query('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order, id', [p.id]);
  const related = p.category_id
    ? await query(`${PRODUCT_SELECT} WHERE p.category_id = ? AND p.id <> ? AND p.is_active = 1 ORDER BY sold DESC LIMIT 4`, [
        p.category_id,
        p.id,
      ])
    : [];
  res.json({ product: mapProduct(p, images), related: related.map((r) => mapProduct(r)) });
});

router.get('/delivery/counties', async (req, res) => {
  const rows = await query(
    'SELECT id, name, delivery_fee, est_days_min, est_days_max FROM delivery_counties WHERE is_active = 1 ORDER BY name'
  );
  res.json({
    counties: rows.map((c) => ({
      id: c.id,
      name: c.name,
      deliveryFee: Number(c.delivery_fee),
      estDaysMin: c.est_days_min,
      estDaysMax: c.est_days_max,
    })),
  });
});

export default router;
