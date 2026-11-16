// Seeds reference data (counties, categories) and SAMPLE products.
// Sample products are placeholders: replace names, descriptions and images with
// your real, verified product information before going live. No ingredients,
// usage directions, warnings or health claims are seeded on purpose.
import fs from 'node:fs/promises';
import path from 'node:path';
import 'dotenv/config';
import { pool } from '../src/db.js';
import { slugify } from '../src/utils/helpers.js';

const uploadDir = path.resolve(process.env.UPLOAD_DIR || 'uploads', 'seed');

// Delivery fees (KES) and lead times are PLACEHOLDERS — adjust them in Admin → Delivery.
const NEAR = ['Nairobi'];
const METRO = ['Kiambu', 'Machakos', 'Kajiado', "Murang'a"];
const COUNTIES = [
  'Baringo', 'Bomet', 'Bungoma', 'Busia', 'Elgeyo-Marakwet', 'Embu', 'Garissa', 'Homa Bay', 'Isiolo', 'Kajiado',
  'Kakamega', 'Kericho', 'Kiambu', 'Kilifi', 'Kirinyaga', 'Kisii', 'Kisumu', 'Kitui', 'Kwale', 'Laikipia', 'Lamu',
  'Machakos', 'Makueni', 'Mandera', 'Marsabit', 'Meru', 'Migori', 'Mombasa', "Murang'a", 'Nairobi', 'Nakuru', 'Nandi',
  'Narok', 'Nyamira', 'Nyandarua', 'Nyeri', 'Samburu', 'Siaya', 'Taita-Taveta', 'Tana River', 'Tharaka-Nithi',
  'Trans Nzoia', 'Turkana', 'Uasin Gishu', 'Vihiga', 'Wajir', 'West Pokot',
];
const REMOTE = ['Mandera', 'Wajir', 'Marsabit', 'Turkana', 'Garissa', 'Tana River', 'Lamu', 'Isiolo', 'Samburu', 'West Pokot'];

function countyFee(name) {
  if (NEAR.includes(name)) return [250, 1, 2];
  if (METRO.includes(name)) return [350, 1, 3];
  if (REMOTE.includes(name)) return [800, 4, 7];
  return [500, 2, 4];
}

const CATEGORIES = [
  { name: 'Supplements & Vitamins', description: 'Vitamins, minerals and daily supplements.', color: '#F2B84B' },
  { name: 'Skincare & Beauty', description: 'Cleansers, moisturisers, body care and beauty essentials.', color: '#E8A0A8' },
  { name: 'Herbal & Natural', description: 'Herbal teas, natural oils and plant-based products.', color: '#7FB685' },
  { name: 'General Wellness', description: 'Everyday wellness, fitness and self-care products.', color: '#7BA7D9' },
];

const NOTE = 'Sample listing — replace with the manufacturer’s verified product information before selling.';

// [category index, name, brand, size, price, compareAt, stock, featured, shape]
const PRODUCTS = [
  [0, 'Vitamin C Chewable Tablets', 'Sample Brand', '60 tablets', 1450, 1700, 40, 1, 'bottle'],
  [0, 'Vitamin D3 Softgels', 'Sample Brand', '90 softgels', 1800, null, 35, 1, 'bottle'],
  [0, 'Daily Multivitamin for Adults', 'Sample Brand', '30 tablets', 2200, 2500, 25, 0, 'bottle'],
  [0, 'Omega-3 Fish Oil Capsules', 'Sample Brand', '60 capsules', 2650, null, 18, 0, 'bottle'],
  [0, 'Zinc Tablets', 'Sample Brand', '100 tablets', 950, null, 4, 0, 'bottle'],
  [1, 'Gentle Foaming Face Cleanser', 'Sample Beauty', '150 ml', 1350, null, 30, 1, 'tube'],
  [1, 'Daily Moisturising Cream', 'Sample Beauty', '50 ml', 1900, 2200, 22, 1, 'jar'],
  [1, 'Shea Butter Body Lotion', 'Sample Beauty', '400 ml', 1200, null, 50, 0, 'pump'],
  [1, 'Lip Balm Twin Pack', 'Sample Beauty', '2 × 4.5 g', 450, null, 80, 0, 'tube'],
  [2, 'Ginger & Lemon Herbal Tea', 'Sample Naturals', '20 tea bags', 650, null, 60, 1, 'box'],
  [2, 'Cold-Pressed Coconut Oil', 'Sample Naturals', '500 ml', 1100, 1300, 28, 0, 'jar'],
  [2, 'Moringa Leaf Powder', 'Sample Naturals', '200 g', 850, null, 0, 0, 'pouch'],
  [2, 'Raw Natural Honey', 'Sample Naturals', '500 g', 980, null, 45, 1, 'jar'],
  [3, 'Digital Thermometer', 'Sample Wellness', '1 unit', 750, null, 20, 0, 'box'],
  [3, 'Reusable Water Bottle', 'Sample Wellness', '1 litre', 1250, 1500, 33, 0, 'bottle'],
  [3, 'Resistance Bands Set', 'Sample Wellness', '5 bands', 1600, null, 15, 1, 'box'],
];

function svgFor(name, color, shape) {
  const shapes = {
    bottle: `<rect x="150" y="70" width="100" height="40" rx="8" fill="#2d2d2d" opacity=".85"/><rect x="115" y="105" width="170" height="230" rx="38" fill="${color}"/>`,
    jar: `<rect x="110" y="120" width="180" height="40" rx="10" fill="#2d2d2d" opacity=".85"/><rect x="100" y="155" width="200" height="170" rx="30" fill="${color}"/>`,
    tube: `<path d="M140 80 h120 l-15 250 h-90z" fill="${color}"/><rect x="165" y="320" width="70" height="30" rx="6" fill="#2d2d2d" opacity=".85"/>`,
    pump: `<rect x="185" y="55" width="30" height="40" fill="#2d2d2d" opacity=".85"/><rect x="185" y="55" width="70" height="14" rx="6" fill="#2d2d2d" opacity=".85"/><rect x="165" y="90" width="70" height="30" rx="6" fill="#2d2d2d" opacity=".85"/><rect x="120" y="118" width="160" height="220" rx="30" fill="${color}"/>`,
    box: `<rect x="105" y="90" width="190" height="240" rx="14" fill="${color}"/>`,
    pouch: `<path d="M120 100 h160 l10 230 q-90 20 -180 0z" fill="${color}"/><rect x="120" y="95" width="160" height="16" rx="4" fill="#2d2d2d" opacity=".5"/>`,
  };
  const words = name.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > 14) {
      lines.push(cur.trim());
      cur = w;
    } else cur += ' ' + w;
  }
  lines.push(cur.trim());
  const text = lines
    .slice(0, 3)
    .map((l, i) => `<text x="200" y="${232 + i * 20 - (lines.length - 1) * 10}" text-anchor="middle" font-family="Arial, sans-serif" font-size="15" font-weight="700" fill="#2d2d2d">${l.replace(/&/g, '&amp;')}</text>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="#f6f3ee"/><circle cx="200" cy="215" r="150" fill="${color}" opacity=".18"/>${shapes[shape]}<rect x="128" y="190" width="144" height="${lines.length * 20 + 24}" rx="8" fill="#fff" opacity=".9"/>${text}</svg>`;
}

async function main() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    for (const name of COUNTIES) {
      const [fee, min, max] = countyFee(name);
      await conn.execute(
        'INSERT INTO delivery_counties (name, delivery_fee, est_days_min, est_days_max) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE name = name',
        [name, fee, min, max]
      );
    }
    console.log(`Counties: ${COUNTIES.length}`);

    const [[{ n: existingProducts }]] = await conn.execute('SELECT COUNT(*) AS n FROM products');
    const catIds = [];
    for (const [i, c] of CATEGORIES.entries()) {
      await conn.execute(
        'INSERT INTO categories (name, slug, description, sort_order) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)',
        [c.name, slugify(c.name), c.description, i]
      );
      const [[row]] = await conn.execute('SELECT id FROM categories WHERE slug = ?', [slugify(c.name)]);
      catIds.push(row.id);
    }
    console.log(`Categories: ${CATEGORIES.length}`);

    if (existingProducts > 0 && !process.argv.includes('--force-products')) {
      console.log(`Products table already has ${existingProducts} row(s); skipping sample products.`);
    } else {
      await fs.mkdir(uploadDir, { recursive: true });
      let n = 0;
      for (const [ci, name, brand, size, price, compareAt, stock, featured, shape] of PRODUCTS) {
        const slug = slugify(name);
        const sku = `SAMPLE-${String(++n).padStart(3, '0')}`;
        const [res] = await conn.execute(
          `INSERT INTO products (category_id, name, slug, sku, short_description, description, brand, size_label, price,
             compare_at_price, stock_quantity, is_featured)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
          [catIds[ci], name, slug, sku, `${size}. ${NOTE}`, NOTE, brand, size, price, compareAt, stock, featured]
        );
        const file = `${slug}.svg`;
        await fs.writeFile(path.join(uploadDir, file), svgFor(name, CATEGORIES[ci].color, shape));
        await conn.execute('DELETE FROM product_images WHERE product_id = ?', [res.insertId]);
        await conn.execute('INSERT INTO product_images (product_id, url, alt_text, sort_order) VALUES (?, ?, ?, 0)', [
          res.insertId,
          `/uploads/seed/${file}`,
          name,
        ]);
      }
      console.log(`Sample products: ${PRODUCTS.length}`);
    }

    await conn.commit();
    console.log('Seed complete.');
  } catch (err) {
    await conn.rollback();
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  } finally {
    conn.release();
    await pool.end();
  }
}

main();
