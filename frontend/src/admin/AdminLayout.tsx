import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BoxIcon, CashIcon, ChartIcon, CloseIcon, GridIcon, LeafIcon, ListIcon, LogoutIcon, MapIcon, MenuIcon, ReceiptIcon, StoreIcon, TagIcon, UsersIcon } from '../components/Icons';
import { useAuth } from '../context/AuthContext';
import { STORE } from '../lib/format';

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const isAdmin = user?.role === 'admin';

  useEffect(() => setOpen(false), [location.pathname]);

  const links: [string, string, JSX.Element, boolean][] = [
    ['/admin', 'Dashboard', <GridIcon size={18} />, true],
    ['/admin/orders', 'Orders', <ReceiptIcon size={18} />, true],
    ['/admin/payments', 'Payments', <CashIcon size={18} />, true],
    ['/admin/products', 'Products', <BoxIcon size={18} />, true],
    ['/admin/categories', 'Categories', <TagIcon size={18} />, true],
    ['/admin/customers', 'Customers', <UsersIcon size={18} />, isAdmin],
    ['/admin/reports', 'Reports', <ChartIcon size={18} />, true],
    ['/admin/delivery', 'Delivery fees', <MapIcon size={18} />, true],
    ['/admin/audit-logs', 'Audit log', <ListIcon size={18} />, isAdmin],
  ];

  return (
    <div className="admin">
      <aside className={`admin-sidebar ${open ? 'open' : ''}`}>
        <div className="admin-brand">
          <Link to="/admin" className="logo logo-light">
            <span className="logo-mark">
              <LeafIcon size={16} />
            </span>
            {STORE.name}
          </Link>
          <button className="icon-btn mobile-only light" onClick={() => setOpen(false)} aria-label="Close menu">
            <CloseIcon />
          </button>
        </div>
        <nav className="admin-nav">
          {links
            .filter(([, , , show]) => show)
            .map(([to, label, icon]) => (
              <NavLink key={to} to={to} end={to === '/admin'}>
                {icon} {label}
              </NavLink>
            ))}
        </nav>
        <div className="admin-sidebar-foot">
          <Link to="/">
            <StoreIcon size={18} /> View store
          </Link>
          <button
            onClick={async () => {
              await logout();
              navigate('/');
            }}
          >
            <LogoutIcon size={18} /> Sign out
          </button>
        </div>
      </aside>
      <div className={`drawer-backdrop ${open ? 'open' : ''} mobile-only`} onClick={() => setOpen(false)} />
      <div className="admin-main">
        <header className="admin-topbar">
          <button className="icon-btn mobile-only" onClick={() => setOpen(true)} aria-label="Open menu">
            <MenuIcon />
          </button>
          <span className="muted small">
            Signed in as <strong>{user?.firstName}</strong> <span className="tag tag-muted">{user?.role}</span>
          </span>
        </header>
        <div className="admin-content">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
