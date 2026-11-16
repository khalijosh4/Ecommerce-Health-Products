import { query } from '../db.js';

/** Records an admin/staff action. Never throws (an audit failure must not break the action). */
export async function audit(req, action, entityType, entityId, details = null, conn = null) {
  try {
    const sql =
      'INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, ip_address) VALUES (?, ?, ?, ?, ?, ?)';
    const params = [
      req.user?.id ?? null,
      action,
      entityType,
      entityId == null ? null : String(entityId),
      details ? JSON.stringify(details) : null,
      req.ip ?? null,
    ];
    if (conn) await conn.execute(sql, params);
    else await query(sql, params);
  } catch (err) {
    console.error('Audit log write failed:', err.message);
  }
}
