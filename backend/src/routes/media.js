// Serves uploaded product images through /api so they work on any host where /api is proxied,
// even if the web server does not forward /uploads.
import path from 'node:path';
import { Router } from 'express';
import { IMAGE_MIME, loadImage } from '../services/imageStore.js';

const router = Router();

router.get('/:filename', async (req, res) => {
  const name = String(req.params.filename || '');
  if (!/^[A-Za-z0-9._-]+$/.test(name) || name.startsWith('.') || name.includes('..')) return res.status(400).end();
  const mime = IMAGE_MIME[path.extname(name).toLowerCase()];
  const data = mime && (await loadImage(name));
  // Not cacheable: a missing image may only be a short storage problem.
  if (!data) return res.status(404).set('Cache-Control', 'no-store').end();

  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.type(mime).send(data);
});

export default router;
