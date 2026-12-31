import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { badRequest, conflict, HttpError, notFound } from '../middleware/errors.js';
import { generateOrderNumber, kenyanPhone, toMoney } from '../utils/helpers.js';
import { computeDeliveryFee, loadOrderDetail, mapOrder, priceCart, restockOrder } from '../services/orders.js';

const router = Router();

const cartItems = z
  .array(
    z.object({
      productId: z.coerce.number().int().positive(),
      quantity: z.coerce.number().int().min(1).max(99),
    })
  )
  .min(1, 'Your cart is empty.')
  .max(50);

/** Public: re-prices a cart against live prices/stock and (optionally) a delivery county. */
router.post('/cart/quote', async (req, res) => {
  const body = z
    .object({ items: cartItems, countyId: z.coerce.number().int().positive().optional() })
    .parse(req.body);
  const { lines, subtotal, problems } = await priceCart(body.items);
  let deliveryFee = null;
  if (body.countyId) {
    const [c] = await query('SELECT delivery_fee FROM delivery_counties WHERE id = ? AND is_active = 1', [body.countyId]);
    if (c) deliveryFee = computeDeliveryFee(c.delivery_fee, subtotal);
  }
  res.json({
    lines,
    subtotal,
    deliveryFee,
    total: deliveryFee == null ? null : toMoney(subtotal + deliveryFee),
    problems,
  });
});

const guestSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: kenyanPhone,
  email: z.string().trim().email().max(190).optional().or(z.literal('')),
  countyId: z.coerce.number().int().positive('Choose a county.'),
  town: z.string().trim().min(2).max(120),
  street: z.string().trim().min(3).max(255),
  landmark: z.string().trim().max(255).optional().or(z.literal('')),
});

const checkoutSchema = z.object({
  items: cartItems,
  // Guest checkout (no account)
  guest: guestSchema.optional(),
  // Legacy logged-in checkout
  addressId: z.coerce.number().int().positive().optional(),
  paymentMethod: z.enum(['mpesa', 'cod']),
  note: z.string().trim().max(500).optional().nullable(),
});

router.post('/orders', optionalAuth, async (req, res) => {
  const d = checkoutSchema.parse(req.body);
  const userId = req.user?.id ?? null;

  let guestToken = null;
  const orderId = await withTransaction(async (conn) => {
    let ship;
    if (d.guest) {
      const g = d.guest;
      const [[county]] = await conn.execute('SELECT id, name, delivery_fee, is_active FROM delivery_counties WHERE id = ?', [g.countyId]);
      if (!county) throw badRequest('Choose a valid county.');
      if (!county.is_active) throw badRequest(`We are not delivering to ${county.name} at the moment.`);
      ship = {
        recipient: `${g.firstName} ${g.lastName}`.trim(),
        phone: g.phone,
        countyName: county.name,
        town: g.town,
        street: g.street,
        landmark: g.landmark || null,
        deliveryFee: county.delivery_fee,
      };
      guestToken = crypto.randomBytes(24).toString('hex');
    } else if (d.addressId && userId) {
      const [[addr]] = await conn.execute(
        `SELECT a.*, dc.name AS county_name, dc.delivery_fee, dc.is_active AS county_active
         FROM addresses a JOIN delivery_counties dc ON dc.id = a.county_id WHERE a.id = ? AND a.user_id = ?`,
        [d.addressId, userId]
      );
      if (!addr) throw badRequest('Choose a valid delivery address.');
      if (!addr.county_active) throw badRequest(`We are not delivering to ${addr.county_name} at the moment.`);
      ship = {
        recipient: addr.recipient_name,
        phone: addr.phone,
        countyName: addr.county_name,
        town: addr.town,
        street: addr.street,
        landmark: addr.landmark,
        deliveryFee: addr.delivery_fee,
      };
    } else {
      throw badRequest('Please provide your delivery details.');
    }

    const { lines, subtotal, problems } = await priceCart(d.items, conn);
    if (problems.length) throw new HttpError(409, 'Some items in your cart need attention.', problems);

    const deliveryFee = computeDeliveryFee(ship.deliveryFee, subtotal);
    const total = toMoney(subtotal + deliveryFee);
    const orderNumber = generateOrderNumber();

    const [ins] = await conn.execute(
      `INSERT INTO orders (order_number, user_id, guest_token, status, payment_method, payment_status, subtotal, delivery_fee, total,
         ship_recipient, ship_phone, ship_county, ship_town, ship_street, ship_landmark, customer_note)
       VALUES (?, ?, ?, 'pending', ?, 'unpaid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderNumber,
        userId,
        guestToken,
        d.paymentMethod,
        subtotal,
        deliveryFee,
        total,
        ship.recipient,
        ship.phone,
        ship.countyName,
        ship.town,
        ship.street,
        ship.landmark,
        d.note || null,
      ]
    );
    const id = ins.insertId;
    for (const l of lines) {
      await conn.execute(
        'INSERT INTO order_items (order_id, product_id, product_name, sku, unit_price, quantity, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, l.productId, l.name, l.sku, l.unitPrice, l.quantity, l.lineTotal]
      );
      const [upd] = await conn.execute(
        'UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?',
        [l.quantity, l.productId, l.quantity]
      );
      if (upd.affectedRows !== 1) throw conflict(`${l.name} just went out of stock.`);
    }
    await conn.execute('INSERT INTO order_status_history (order_id, status, note) VALUES (?, ?, ?)', [
      id,
      'pending',
      d.paymentMethod === 'cod' ? 'Order placed - pay cash on delivery' : 'Order placed - awaiting M-Pesa payment',
    ]);
    if (d.paymentMethod === 'cod') {
      await conn.execute("INSERT INTO payments (order_id, method, status, amount) VALUES (?, 'cod', 'pending', ?)", [id, total]);
    }
    return id;
  });

  const order = await loadOrderDetail(orderId);
  res.status(201).json({ order, guestToken });
});

router.get('/orders', requireAuth, async (req, res) => {
  const rows = await query(
    `SELECT o.*, (SELECT COALESCE(SUM(quantity),0) FROM order_items WHERE order_id = o.id) AS item_count
     FROM orders o WHERE o.user_id = ? ORDER BY o.created_at DESC, o.id DESC LIMIT 100`,
    [req.user.id]
  );
  res.json({ orders: rows.map(mapOrder) });
});

async function findOwnOrder(orderNumber, userId) {
  const num = z.string().max(24).parse(orderNumber);
  const [o] = await query('SELECT id FROM orders WHERE order_number = ? AND user_id = ?', [num, userId]);
  if (!o) throw notFound('Order not found.');
  return o.id;
}

router.get('/orders/:orderNumber', optionalAuth, async (req, res) => {
  const num = z.string().max(24).parse(req.params.orderNumber);
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  // Logged-in owner
  if (req.user?.id) {
    const [o] = await query('SELECT id FROM orders WHERE order_number = ? AND user_id = ?', [num, req.user.id]);
    if (o) return res.json({ order: await loadOrderDetail(o.id) });
  }
  // Guest with token
  if (token) {
    const [o] = await query('SELECT id, guest_token FROM orders WHERE order_number = ?', [num]);
    if (o && o.guest_token && token.length === o.guest_token.length && crypto.timingSafeEqual(Buffer.from(o.guest_token), Buffer.from(token))) {
      return res.json({ order: await loadOrderDetail(o.id) });
    }
  }
  throw notFound('Order not found.');
});

router.post('/orders/:orderNumber/cancel', requireAuth, async (req, res) => {
  const id = await findOwnOrder(req.params.orderNumber, req.user.id);
  await withTransaction(async (conn) => {
    const [[o]] = await conn.execute('SELECT status, payment_status FROM orders WHERE id = ? FOR UPDATE', [id]);
    if (o.status !== 'pending') throw badRequest('This order can no longer be cancelled online. Please contact us.');
    if (o.payment_status === 'paid') throw badRequest('This order has been paid. Please contact us to cancel it.');
    if (o.payment_status === 'pending') throw badRequest('A payment is in progress for this order. Please wait a moment.');
    await conn.execute("UPDATE orders SET status = 'cancelled' WHERE id = ?", [id]);
    await conn.execute("UPDATE payments SET status = 'cancelled' WHERE order_id = ? AND status = 'pending'", [id]);
    await conn.execute('INSERT INTO order_status_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)', [
      id,
      'cancelled',
      'Cancelled by customer',
      req.user.id,
    ]);
    await restockOrder(conn, id);
  });
  res.json({ order: await loadOrderDetail(id) });
});

export default router;
