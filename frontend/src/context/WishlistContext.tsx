import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import type { Product } from '../api/types';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

interface WishlistApi {
  items: Product[];
  has: (productId: number) => boolean;
  toggle: (productId: number) => Promise<void>;
  loading: boolean;
}

const WishlistContext = createContext<WishlistApi | null>(null);

export function WishlistProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) {
      setItems([]);
      return;
    }
    setLoading(true);
    api
      .get<{ items: Product[] }>('/account/wishlist')
      .then((r) => setItems(r.items))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [user]);

  const ids = useMemo(() => new Set(items.map((i) => i.id)), [items]);

  const toggle = useCallback(
    async (productId: number) => {
      if (!user) {
        toast.info('Sign in to save items to your wishlist.');
        navigate('/login', { state: { from: location.pathname + location.search } });
        return;
      }
      try {
        const r = ids.has(productId)
          ? await api.del<{ items: Product[] }>(`/account/wishlist/${productId}`)
          : await api.post<{ items: Product[] }>(`/account/wishlist/${productId}`);
        const added = !ids.has(productId);
        setItems(r.items);
        toast.success(added ? 'Saved to your wishlist' : 'Removed from your wishlist');
      } catch (e) {
        toast.error(errorMessage(e));
      }
    },
    [user, ids, toast, navigate, location]
  );

  const value = useMemo(() => ({ items, has: (id: number) => ids.has(id), toggle, loading }), [items, ids, toggle, loading]);
  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error('useWishlist must be used inside WishlistProvider');
  return ctx;
}
