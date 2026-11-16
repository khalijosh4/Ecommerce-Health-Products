export type Role = 'customer' | 'staff' | 'admin';

export interface User {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  role: Role;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  productCount?: number;
  sortOrder?: number;
  isActive?: boolean;
}

export interface ProductImage {
  id: number;
  url: string;
  altText: string | null;
}

export interface Product {
  id: number;
  name: string;
  slug: string;
  sku: string;
  shortDescription: string | null;
  description?: string | null;
  ingredients?: string | null;
  usageInfo?: string | null;
  warnings?: string | null;
  brand: string | null;
  sizeLabel: string | null;
  price: number;
  compareAtPrice: number | null;
  stockQuantity: number;
  inStock: boolean;
  isFeatured: boolean;
  isActive: boolean;
  lowStockThreshold: number;
  category: { id: number; name: string; slug: string } | null;
  image: string | null;
  images: ProductImage[];
  createdAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export interface County {
  id: number;
  name: string;
  deliveryFee: number;
  estDaysMin: number;
  estDaysMax: number;
  isActive?: boolean;
}

export interface Address {
  id: number;
  label: string | null;
  recipientName: string;
  phone: string;
  countyId: number;
  county: string;
  deliveryFee: number | null;
  town: string;
  street: string;
  landmark: string | null;
  isDefault: boolean;
}

export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';

export interface OrderSummary {
  id: number;
  orderNumber: string;
  status: OrderStatus;
  paymentMethod: 'mpesa' | 'cod';
  paymentStatus: PaymentStatus;
  subtotal: number;
  deliveryFee: number;
  total: number;
  currency: string;
  shipping: {
    recipient: string;
    phone: string;
    county: string;
    town: string;
    street: string;
    landmark: string | null;
  };
  customerNote: string | null;
  trackingNote: string | null;
  createdAt: string;
  updatedAt: string;
  itemCount?: number;
  customer?: { id: number; name: string; email: string };
}

export interface OrderItem {
  id: number;
  productId: number | null;
  slug: string | null;
  image: string | null;
  name: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface PaymentRecord {
  id: number;
  method: 'mpesa' | 'cod';
  status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
  amount: number;
  phone: string | null;
  receipt: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderDetail extends OrderSummary {
  userId: number;
  items: OrderItem[];
  history: { status: string; note: string | null; at: string }[];
  payments: PaymentRecord[];
}

export interface CartLine {
  productId: number;
  quantity: number;
  // Snapshot for display; prices are always re-validated by the server.
  name: string;
  slug: string;
  price: number;
  image: string | null;
  sizeLabel: string | null;
  stockQuantity: number;
}

export interface QuoteProblem {
  productId: number;
  message: string;
  available?: number;
}
