import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backblazeConfigured, config } from '../config.js';
import { query } from '../db.js';
import { HttpError } from '../middleware/errors.js';
import { createBackblaze } from './backblaze.js';

/*
 * Product images. With Backblaze configured, the bucket is the permanent home and the
 * local folder is only a cache, so losing it in a redeploy is fine. Without Backblaze,
 * images are kept in the local folder with a copy in MySQL (media_files).
 * The address saved with a product is /uploads/products/<name> either way.
 */

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const uploadRoot = path.isAbsolute(config.uploadDir) ? config.uploadDir : path.resolve(backendRoot, config.uploadDir);
const productDir = path.join(uploadRoot, 'products');
fs.mkdirSync(productDir, { recursive: true });

// Include the legacy CWD-relative path so images uploaded by older versions are still found.
const searchDirs = [...new Set([productDir, path.resolve(process.cwd(), config.uploadDir, 'products')])];

export const IMAGE_MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const URL_PREFIX = '/uploads/products/';

const bucket = backblazeConfigured() ? createBackblaze(config.backblaze) : null;
const bucketKey = (name) => `products/${name}`;
const mimeOf = (name) => IMAGE_MIME[path.extname(name).toLowerCase()];

/** Writes to a temporary name first, so a half-written image is never served. */
async function writeLocal(name, data) {
  const tmp = path.join(productDir, `.${name}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, path.join(productDir, name));
}

const cacheLocal = (name, data) => writeLocal(name, data).catch((err) => console.warn('Image cache write failed:', err.message));

/** Saves a checked image (ext is .jpg, .png or .webp) and returns the address to store. */
export async function storeImage(data, ext) {
  const name = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
  if (bucket) {
    try {
      await bucket.put(bucketKey(name), data, mimeOf(name));
    } catch (err) {
      console.error('Image upload to Backblaze failed:', err.message);
      throw new HttpError(502, 'The image could not be saved to storage. Please try again.');
    }
    await cacheLocal(name, data);
  } else {
    await writeLocal(name, data);
    await query('INSERT INTO media_files (filename, mime_type, data, size_bytes) VALUES (?, ?, ?, ?)', [
      name,
      mimeOf(name),
      data,
      data.length,
    ]).catch((err) => console.warn('Image DB backup skipped:', err.message));
  }
  return URL_PREFIX + name;
}

/** Returns the image as a Buffer, or null when it is nowhere. `name` must already be checked. */
export async function loadImage(name) {
  for (const dir of searchDirs) {
    const data = await fsp.readFile(path.join(dir, name)).catch(() => null);
    if (data) return data;
  }
  if (bucket) {
    const data = await bucket.get(bucketKey(name)).catch((err) => {
      console.error('Image download from Backblaze failed:', err.message);
      return null;
    });
    if (data) {
      await cacheLocal(name, data);
      return data;
    }
  }
  // Images uploaded before Backblaze was turned on. (The table may not exist yet.)
  const [row] = await query('SELECT data FROM media_files WHERE filename = ?', [name]).catch(() => []);
  if (!row) return null;
  await cacheLocal(name, row.data);
  return row.data;
}

/** Deletes an image everywhere. Never throws: the product change has already been made. */
export async function deleteImage(url) {
  if (!url?.startsWith(URL_PREFIX)) return;
  const name = path.basename(url);
  await Promise.all([
    ...searchDirs.map((dir) => fsp.unlink(path.join(dir, name)).catch(() => {})),
    query('DELETE FROM media_files WHERE filename = ?', [name]).catch(() => {}),
    bucket?.remove(bucketKey(name)).catch((err) => console.error(`Could not delete ${name} from Backblaze:`, err.message)),
  ]);
}

/**
 * Run at startup. Checks the bucket, then copies in older images that exist only in
 * MySQL. The MySQL copies are kept.
 */
export async function prepareImageStore() {
  if (!bucket) {
    console.log('Images: stored on this server, with a copy in MySQL');
    return;
  }
  try {
    await bucket.check();
  } catch (err) {
    console.error(`Images: Backblaze is NOT working, uploads will fail. Check the B2_ settings. (${err.message})`);
    return;
  }
  console.log(`Images: Backblaze bucket ${config.backblaze.bucket}`);
  const rows = await query('SELECT filename FROM media_files').catch(() => []);
  let copied = 0;
  for (const { filename } of rows) {
    try {
      if (await bucket.exists(bucketKey(filename))) continue;
      const [row] = await query('SELECT data FROM media_files WHERE filename = ?', [filename]);
      if (!row) continue;
      await bucket.put(bucketKey(filename), row.data, mimeOf(filename) || 'application/octet-stream');
      copied++;
    } catch (err) {
      console.error(`Could not copy ${filename} to Backblaze:`, err.message);
    }
  }
  if (copied) console.log(`Images: copied ${copied} older image(s) to Backblaze.`);
}
