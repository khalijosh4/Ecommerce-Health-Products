import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { RequireAuth, RequireStaff, StoreLayout } from './components/Layout';
import { PageLoader } from './components/ui';
import { AccountLayout, Addresses, OrderDetail, Orders, Profile, Receipt } from './pages/Account';
import { FirstAdminSetup, ForgotPassword, Login, Register, ResetPassword } from './pages/Auth';
import Cart from './pages/Cart';
import Checkout from './pages/Checkout';
import Home from './pages/Home';
import ProductDetail from './pages/ProductDetail';
import Shop from './pages/Shop';
import { DeliveryInfo, NotFound } from './pages/Static';
import TalkToDoc from './pages/TalkToDoc';
import Wishlist from './pages/Wishlist';

// Admin code is split into its own bundle so shoppers never download it.
const AdminLayout = lazy(() => import('./admin/AdminLayout'));
const Dashboard = lazy(() => import('./admin/Dashboard'));
const Reports = lazy(() => import('./admin/Reports'));
const ProductList = lazy(() => import('./admin/Products').then((m) => ({ default: m.ProductList })));
const ProductForm = lazy(() => import('./admin/Products').then((m) => ({ default: m.ProductForm })));
const OrderList = lazy(() => import('./admin/Orders').then((m) => ({ default: m.OrderList })));
const AdminOrderDetail = lazy(() => import('./admin/Orders').then((m) => ({ default: m.AdminOrderDetail })));
const Payments = lazy(() => import('./admin/Orders').then((m) => ({ default: m.Payments })));
const Categories = lazy(() => import('./admin/Manage').then((m) => ({ default: m.Categories })));
const Customers = lazy(() => import('./admin/Manage').then((m) => ({ default: m.Customers })));
const CustomerDetail = lazy(() => import('./admin/Manage').then((m) => ({ default: m.CustomerDetail })));
const Delivery = lazy(() => import('./admin/Manage').then((m) => ({ default: m.Delivery })));
const AuditLogs = lazy(() => import('./admin/Manage').then((m) => ({ default: m.AuditLogs })));

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route element={<StoreLayout />}>
          <Route index element={<Home />} />
          <Route path="shop" element={<Shop />} />
          <Route path="shop/:category" element={<Shop />} />
          <Route path="product/:slug" element={<ProductDetail />} />
          <Route path="cart" element={<Cart />} />
          <Route path="wishlist" element={<Wishlist />} />
          <Route path="login" element={<Login />} />
          <Route path="register" element={<Register />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="reset-password" element={<ResetPassword />} />
          <Route path="setup" element={<FirstAdminSetup />} />
          <Route path="delivery" element={<DeliveryInfo />} />
          <Route path="talk-to-doc" element={<TalkToDoc />} />
          <Route element={<RequireAuth />}>
            <Route path="checkout" element={<Checkout />} />
            <Route path="account/orders/:orderNumber/receipt" element={<Receipt />} />
            <Route path="account" element={<AccountLayout />}>
              <Route index element={<Profile />} />
              <Route path="orders" element={<Orders />} />
              <Route path="orders/:orderNumber" element={<OrderDetail />} />
              <Route path="addresses" element={<Addresses />} />
            </Route>
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>

        <Route path="admin" element={<RequireStaff />}>
          <Route element={<AdminLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="orders" element={<OrderList />} />
            <Route path="orders/:id" element={<AdminOrderDetail />} />
            <Route path="payments" element={<Payments />} />
            <Route path="products" element={<ProductList />} />
            <Route path="products/new" element={<ProductForm />} />
            <Route path="products/:id" element={<ProductForm />} />
            <Route path="categories" element={<Categories />} />
            <Route path="customers" element={<Customers />} />
            <Route path="customers/:id" element={<CustomerDetail />} />
            <Route path="reports" element={<Reports />} />
            <Route path="delivery" element={<Delivery />} />
            <Route path="audit-logs" element={<AuditLogs />} />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
