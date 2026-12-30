// Serves uploaded product images through /api so they work on any host where /api is proxied,
// even if the web server does not forward /uploads. Falls back to the DB copy if the file is missing.
import { Router } from 'express';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { query } from '../db.js';
import { productUploadDir } from './admin.js';

const router = Router();
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

// Include the legacy CWD-relative path so images uploaded before this fix are still found.
const searchDirs = [...new Set([productUploadDir, path.resolve(process.cwd(), config.uploadDir, 'products')])];

router.get('/:filename', async (req, res) => {
  const name = String(req.params.filename || '');
  if (!/^[A-Za-z0-9._-]+$/.test(name) || name.includes('..')) return res.status(400).end();
  const ext = path.extname(name).toLowerCase();
  const mime = MIME[ext];
  if (!mime) return res.status(404).end();

  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

  for (const dir of searchDirs) {
    try {
      const buf = await fsp.readFile(path.join(dir, name));
      return res.type(mime).send(buf);
    } catch {
      // Try next location, then the DB backup.
    }
  }
  try {
    const [rows] = await query('SELECT mime_type, data FROM media_files WHERE filename = ?', [name]);
    if (rows.length && rows[0].data) return res.type(rows[0].mime_type || mime).send(rows[0].data);
  } catch {
    // media_files table may not exist yet if migrations have not been run.
  }
  return res.status(404).end();
});

export default router;
