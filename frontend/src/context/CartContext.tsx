import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { CartLine, Product } from '../api/types';

const STORAGE_KEY = 'hs_cart_v1';
const MAX_QTY = 99;

interface CartApi {
  lines: CartLine[];
  count: number;
  subtotal: number;
  isOpen: boolean;
  open: () => void;
  close: () => void;
  add: (p: Product, qty?: number) => void;
  setQuantity: (productId: number, qty: number) => void;
  remove: (productId: number) => void;
  clear: () => void;
  /** Replace snapshot fields (price/stock) after the server re-prices the cart. */
  sync: (updates: { productId: number; price?: number; stockQuantity?: number }[]) => void;
}

const CartContext = createContext<CartApi | null>(null);

function load(): CartLine[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((l) => l && typeof l.productId === 'number' && l.quantity > 0) : [];
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>(load);
  const [isOpen, setOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    } catch {
      /* storage unavailable (private mode) – cart still works for this session */
    }
  }, [lines]);

  // Keep multiple tabs in sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setLines(load());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const add = useCallback((p: Product, qty = 1) => {
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === p.id);
      const limit = Math.min(MAX_QTY, p.stockQuantity);
      if (existing) {
        return prev.map((l) =>
          l.productId === p.id ? { ...l, quantity: Math.min(limit, l.quantity + qty), price: p.price, stockQuantity: p.stockQuantity } : l
        );
      }
      return [
        ...prev,
        {
          productId: p.id,
          quantity: Math.min(limit, qty),
          name: p.name,
          slug: p.slug,
          price: p.price,
          image: p.image,
          sizeLabel: p.sizeLabel,
          stockQuantity: p.stockQuantity,
        },
      ];
    });
  }, []);

  const setQuantity = useCallback((productId: number, qty: number) => {
    setLines((prev) =>
      prev
        .map((l) => (l.productId === productId ? { ...l, quantity: Math.max(0, Math.min(MAX_QTY, l.stockQuantity || MAX_QTY, qty)) } : l))
        .filter((l) => l.quantity > 0)
    );
  }, []);

  const remove = useCallback((productId: number) => setLines((prev) => prev.filter((l) => l.productId !== productId)), []);
  const clear = useCallback(() => setLines([]), []);

  const sync = useCallback<CartApi['sync']>((updates) => {
    setLines((prev) =>
      prev.map((l) => {
        const u = updates.find((x) => x.productId === l.productId);
        return u ? { ...l, price: u.price ?? l.price, stockQuantity: u.stockQuantity ?? l.stockQuantity } : l;
      })
    );
  }, []);

  const value = useMemo<CartApi>(
    () => ({
      lines,
      count: lines.reduce((s, l) => s + l.quantity, 0),
      subtotal: Math.round(lines.reduce((s, l) => s + l.price * l.quantity, 0) * 100) / 100,
      isOpen,
      open: () => setOpen(true),
      close: () => setOpen(false),
      add,
      setQuantity,
      remove,
      clear,
      sync,
    }),
    [lines, isOpen, add, setQuantity, remove, clear, sync]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
