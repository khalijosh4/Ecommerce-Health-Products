import { useEffect } from 'react';

const kes = new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function formatKES(n: number): string {
  return kes.format(n).replace(/\s/g, ' ');
}

export function formatDate(iso: string, withTime = false): string {
  const d = new Date(iso);
  return d.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    timeZone: 'Africa/Nairobi',
  });
}

export function formatPhone(p: string | null | undefined): string {
  if (!p) return '';
  return p.startsWith('254') ? `0${p.slice(3)}` : p;
}

/** Route stored /uploads/products/... image URLs through /api/media/... (always proxied with /api). */
export function mediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const pathname = /^https?:\/\//i.test(url) ? new URL(url).pathname : url;
  const match = /^\/uploads\/products\/([A-Za-z0-9._-]+)$/.exec(pathname);
  return match ? `/api/media/${match[1]}` : url;
}

export const STORE = {
  name: import.meta.env.VITE_STORE_NAME || 'Mzima Wellness',
  tagline: import.meta.env.VITE_STORE_TAGLINE || 'Everyday wellness, delivered across Kenya',
  phone: import.meta.env.VITE_STORE_PHONE || '',
  email: import.meta.env.VITE_STORE_EMAIL || '',
};

export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  shipped: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  unpaid: 'Unpaid',
  pending: 'Awaiting payment',
  paid: 'Paid',
  failed: 'Payment failed',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
};

export function useDocumentTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${STORE.name}` : `${STORE.name} — ${STORE.tagline}`;
  }, [title]);
}
