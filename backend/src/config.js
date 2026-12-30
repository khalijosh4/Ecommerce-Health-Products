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
  // Fixed on purpose: a PORT variable in the environment is ignored.
  port: 3000,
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
  backblaze: {
    endpoint: (process.env.B2_ENDPOINT || '').trim(),
    bucket: (process.env.B2_BUCKET || '').trim(),
    keyId: (process.env.B2_KEY_ID || '').trim(),
    applicationKey: (process.env.B2_APPLICATION_KEY || '').trim(),
  },
  store: {
    name: process.env.STORE_NAME || 'Mzima Wellness',
    email: process.env.STORE_EMAIL || '',
    phone: process.env.STORE_PHONE || '',
    freeDeliveryThreshold: Number(process.env.FREE_DELIVERY_THRESHOLD || 0),
  },
  mpesa: {
    // Dev-only: lets you complete an M-Pesa checkout locally without a Tranzit token.
    // Hard-disabled when NODE_ENV=production.
    simulate: !isProduction && bool('MPESA_SIMULATE', false),
  },
  tranzit: {
    apiToken: process.env.TRANZIT_API_TOKEN || '',
    baseUrl: (process.env.TRANZIT_BASE_URL || 'https://api.tranzitke.app').replace(/\/+$/, ''),
    webhookSecret: process.env.TRANZIT_WEBHOOK_SECRET || '',
    receiverId: process.env.TRANZIT_RECEIVER_ID || '',
    receiverType: process.env.TRANZIT_RECEIVER_TYPE || '',
    receiverNumber: process.env.TRANZIT_RECEIVER_NUMBER || '',
    receiverAccountNumber: process.env.TRANZIT_RECEIVER_ACCOUNT_NUMBER || '',
    receiverBank: process.env.TRANZIT_RECEIVER_BANK || '',
    receiverName: process.env.TRANZIT_RECEIVER_NAME || '',
    accountReference: process.env.TRANZIT_ACCOUNT_REFERENCE || '',
  },
};

/** True when images should go to Backblaze. Half-filled settings are a mistake, so say which are missing. */
export function backblazeConfigured() {
  const names = { endpoint: 'B2_ENDPOINT', bucket: 'B2_BUCKET', keyId: 'B2_KEY_ID', applicationKey: 'B2_APPLICATION_KEY' };
  const missing = Object.keys(names).filter((k) => !config.backblaze[k]);
  if (missing.length && missing.length < 4) {
    console.error(`Images: Backblaze is OFF, missing ${missing.map((k) => names[k]).join(', ')}`);
  }
  return missing.length === 0;
}

/** True when there is a token and a complete receiver to send the money to. */
export function tranzitConfigured() {
  const t = config.tranzit;
  if (!t.apiToken) return false;
  if (t.receiverId) return true;
  if (t.receiverType === 'till') return Boolean(t.receiverNumber);
  if (t.receiverType === 'paybill') return Boolean(t.receiverNumber);
  if (t.receiverType === 'bank') return Boolean((t.receiverBank || t.receiverNumber) && t.receiverAccountNumber);
  return false;
}

/** Test tokens never charge anybody: most prompts are simply reported as paid. */
export function tranzitTestMode() {
  return config.tranzit.apiToken.startsWith('tzs_test_');
}
