import 'dotenv/config';

function required(name) {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new Error(`Missing required environment variable ${name}. See backend/.env.example`);
  }
  return v.trim();
}

function bool(name, fallback = false) {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters long.');
}

export const config = {
  nodeEnv,
  isProduction,
  port: Number(process.env.PORT || 4010),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:6060')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  trustProxy: bool('TRUST_PROXY', false),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: required('DB_USER'),
    password: process.env.DB_PASSWORD || '',
    database: required('DB_NAME'),
  },
  jwt: {
    secret: jwtSecret,
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },
  cookieSecure: bool('COOKIE_SECURE', isProduction),
  uploadDir: process.env.UPLOAD_DIR || 'uploads',
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 5),
  store: {
    name: process.env.STORE_NAME || 'Mzima Wellness',
    email: process.env.STORE_EMAIL || '',
    phone: process.env.STORE_PHONE || '',
    freeDeliveryThreshold: Number(process.env.FREE_DELIVERY_THRESHOLD || 0),
  },
  mpesa: {
    env: (process.env.MPESA_ENV || 'sandbox').toLowerCase(),
    consumerKey: process.env.MPESA_CONSUMER_KEY || '',
    consumerSecret: process.env.MPESA_CONSUMER_SECRET || '',
    shortcode: process.env.MPESA_SHORTCODE || '',
    passkey: process.env.MPESA_PASSKEY || '',
    transactionType: process.env.MPESA_TRANSACTION_TYPE || 'CustomerPayBillOnline',
    callbackBaseUrl: (process.env.MPESA_CALLBACK_BASE_URL || '').replace(/\/+$/, ''),
    callbackToken: process.env.MPESA_CALLBACK_TOKEN || '',
    // Dev-only: lets you complete an M-Pesa checkout locally without Daraja credentials.
    // Hard-disabled when NODE_ENV=production.
    simulate: !isProduction && bool('MPESA_SIMULATE', false),
  },
};

export function mpesaConfigured() {
  const m = config.mpesa;
  return Boolean(m.consumerKey && m.consumerSecret && m.shortcode && m.passkey && m.callbackBaseUrl && m.callbackToken);
}
