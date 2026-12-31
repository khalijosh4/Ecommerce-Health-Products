import { query } from '../db.js';
import { config } from '../config.js';
import { badRequest } from '../middleware/errors.js';
import { toMoney } from '../utils/helpers.js';

export const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];

/** Allowed admin status transitions. */
export const STATUS_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export function computeDeliveryFee(countyFee, subtotal) {
  const threshold = config.store.freeDeliveryThreshold;
  if (threshold > 0 && subtotal >= threshold) return 0;
  return toMoney(countyFee);
}

/**
 * Validates cart lines against the database (current prices + stock).
 * When `conn` is given, rows are locked FOR UPDATE (use inside a transaction).
 */
export async function priceCart(items, conn = null) {
  if (!Array.isArray(items) || items.length === 0) throw badRequest('Your cart is empty.');
  const merged = new Map();
  for (const it of items) merged.set(it.productId, (merged.get(it.productId) || 0) + it.quantity);
  const ids = [...merged.keys()];
  const placeholders = ids.map(() => '?').join(',');
  const sql = `SELECT id, name, sku, price, stock_quantity, is_active FROM products WHERE id IN (${placeholders})${
    conn ? ' FOR UPDATE' : ''
  }`;
  const rows = conn ? (await conn.execute(sql, ids))[0] : await query(sql, ids);
  const byId = new Map(rows.map((r) => [r.id, r]));

  const lines = [];
  const problems = [];
  for (const [productId, quantity] of merged) {
    const p = byId.get(productId);
    if (!p || !p.is_active) {
      problems.push({ productId, message: 'This product is no longer available.' });
      continue;
    }
    if (p.stock_quantity < quantity) {
      problems.push({
        productId,
        message: p.stock_quantity === 0 ? `${p.name} is out of stock.` : `Only ${p.stock_quantity} of ${p.name} left in stock.`,
        available: p.stock_quantity,
      });
    }
    const unitPrice = Number(p.price);
    lines.push({ productId, name: p.name, sku: p.sku, unitPrice, quantity, lineTotal: toMoney(unitPrice * quantity) });
  }
  const subtotal = toMoney(lines.reduce((s, l) => s + l.lineTotal, 0));
  return { lines, subtotal, problems };
}

export function mapOrder(o) {
  return {
    id: o.id,
    orderNumber: o.order_number,
    status: o.status,
    paymentMethod: o.payment_method,
    paymentStatus: o.payment_status,
    subtotal: Number(o.subtotal),
    deliveryFee: Number(o.delivery_fee),
    total: Number(o.total),
    currency: o.currency,
    shipping: {
      recipient: o.ship_recipient,
      phone: o.ship_phone,
      county: o.ship_county,
      town: o.ship_town,
      street: o.ship_street,
      landmark: o.ship_landmark,
    },
    customerNote: o.customer_note,
    trackingNote: o.tracking_note,
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    ...(o.item_count != null ? { itemCount: Number(o.item_count) } : {}),
    ...(o.customer_email
      ? { customer: { id: o.user_id, name: `${o.customer_first} ${o.customer_last}`, email: o.customer_email } }
      : {}),
  };
}

export async function loadOrderDetail(orderId) {
  const [o] = await query(
    `SELECT o.*, u.first_name AS customer_first, u.last_name AS customer_last, u.email AS customer_email
     FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = ?`,
    [orderId]
  );
  if (!o) return null;
  const items = await query(
    `SELECT oi.*, p.slug,
       (SELECT url FROM product_images pi WHERE pi.product_id = oi.product_id ORDER BY pi.sort_order, pi.id LIMIT 1) AS image
     FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? ORDER BY oi.id`,
    [orderId]
  );
  const history = await query(
    'SELECT status, note, created_at FROM order_status_history WHERE order_id = ? ORDER BY created_at, id',
    [orderId]
  );
  const payments = await query(
    `SELECT id, method, status, amount, phone, mpesa_receipt, result_desc, created_at, updated_at
     FROM payments WHERE order_id = ? ORDER BY id DESC`,
    [orderId]
  );
  return {
    ...mapOrder(o),
    userId: o.user_id,
    items: items.map((i) => ({
      id: i.id,
      productId: i.product_id,
      slug: i.slug,
      image: i.image,
      name: i.product_name,
      sku: i.sku,
      unitPrice: Number(i.unit_price),
      quantity: i.quantity,
      lineTotal: Number(i.line_total),
    })),
    history: history.map((h) => ({ status: h.status, note: h.note, at: h.created_at })),
    payments: payments.map((p) => ({
      id: p.id,
      method: p.method,
      status: p.status,
      amount: Number(p.amount),
      phone: p.phone,
      receipt: p.mpesa_receipt,
      description: p.result_desc,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    })),
  };
}

/** Returns stock for every line of an order. Call inside a transaction. */
export async function restockOrder(conn, orderId) {
  const [items] = await conn.execute('SELECT product_id, quantity FROM order_items WHERE order_id = ?', [orderId]);
  for (const it of items) {
    if (it.product_id) {
      await conn.execute('UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?', [it.quantity, it.product_id]);
    }
  }
}
