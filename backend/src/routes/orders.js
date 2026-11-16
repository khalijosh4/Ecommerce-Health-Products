import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { badRequest, conflict, HttpError, notFound } from '../middleware/errors.js';
import { generateOrderNumber, toMoney } from '../utils/helpers.js';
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

const checkoutSchema = z.object({
  items: cartItems,
  addressId: z.coerce.number().int().positive('Choose a delivery address.'),
  paymentMethod: z.enum(['mpesa', 'cod']),
  note: z.string().trim().max(500).optional().nullable(),
});

router.post('/orders', requireAuth, async (req, res) => {
  const d = checkoutSchema.parse(req.body);
  const orderId = await withTransaction(async (conn) => {
    const [[addr]] = await conn.execute(
      `SELECT a.*, dc.name AS county_name, dc.delivery_fee, dc.is_active AS county_active
       FROM addresses a JOIN delivery_counties dc ON dc.id = a.county_id WHERE a.id = ? AND a.user_id = ?`,
      [d.addressId, req.user.id]
    );
    if (!addr) throw badRequest('Choose a valid delivery address.');
    if (!addr.county_active) throw badRequest(`We are not delivering to ${addr.county_name} at the moment.`);

    const { lines, subtotal, problems } = await priceCart(d.items, conn);
    if (problems.length) throw new HttpError(409, 'Some items in your cart need attention.', problems);

    const deliveryFee = computeDeliveryFee(addr.delivery_fee, subtotal);
    const total = toMoney(subtotal + deliveryFee);
    const orderNumber = generateOrderNumber();

    const [ins] = await conn.execute(
      `INSERT INTO orders (order_number, user_id, status, payment_method, payment_status, subtotal, delivery_fee, total,
         ship_recipient, ship_phone, ship_county, ship_town, ship_street, ship_landmark, customer_note)
       VALUES (?, ?, 'pending', ?, 'unpaid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderNumber,
        req.user.id,
        d.paymentMethod,
        subtotal,
        deliveryFee,
        total,
        addr.recipient_name,
        addr.phone,
        addr.county_name,
        addr.town,
        addr.street,
        addr.landmark,
        d.note || null,
      ]
    );
    const id = ins.insertId;
    for (const l of lines) {
      await conn.execute(
        'INSERT INTO order_items (order_id, product_id, product_name, sku, unit_price, quantity, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, l.productId, l.name, l.sku, l.unitPrice, l.quantity, l.lineTotal]
      );
      // Guarded decrement: the WHERE clause prevents negative stock even under concurrency.
      const [upd] = await conn.execute(
        'UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?',
        [l.quantity, l.productId, l.quantity]
      );
      if (upd.affectedRows !== 1) throw conflict(`${l.name} just went out of stock.`);
    }
    await conn.execute('INSERT INTO order_status_history (order_id, status, note) VALUES (?, ?, ?)', [
      id,
      'pending',
      d.paymentMethod === 'cod' ? 'Order placed – pay cash on delivery' : 'Order placed – awaiting M-Pesa payment',
    ]);
    if (d.paymentMethod === 'cod') {
      await conn.execute("INSERT INTO payments (order_id, method, status, amount) VALUES (?, 'cod', 'pending', ?)", [id, total]);
    }
    return id;
  });
  res.status(201).json({ order: await loadOrderDetail(orderId) });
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

router.get('/orders/:orderNumber', requireAuth, async (req, res) => {
  const id = await findOwnOrder(req.params.orderNumber, req.user.id);
  res.json({ order: await loadOrderDetail(id) });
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
