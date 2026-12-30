import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  Boxes,
  ClipboardList,
  CreditCard,
  Eye,
  FileText,
  Glasses,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Settings,
  ShoppingBag,
  Truck,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { getApiMode } from '../../lib/api';
import { formatDateTimeIST } from '../../lib/format';
import { Badge, statusTone } from '../ui';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, perm: 'dashboard:view' },
  { to: '/pos', label: 'POS & Billing', icon: CreditCard, perm: 'pos:operate' },
  { to: '/orders', label: 'Optical Orders', icon: Glasses, perm: 'orders:view' },
  { to: '/customers', label: 'Customers (CRM)', icon: Users, perm: 'customers:view' },
  { to: '/prescriptions', label: 'Prescriptions', icon: Eye, perm: 'prescriptions:view' },
  { to: '/inventory', label: 'Products & Stock', icon: Boxes, perm: 'inventory:view' },
  { to: '/purchases', label: 'Purchases & Suppliers', icon: Truck, perm: 'purchases:manage' },
  { to: '/invoices', label: 'Invoices & Refunds', icon: FileText, perm: 'pos:operate' },
  { to: '/finance', label: 'Finance & Cashbook', icon: Wallet, perm: 'finance:view' },
  { to: '/staff', label: 'Staff & Attendance', icon: UserCheck, perm: 'staff:manage' },
  { to: '/loyalty', label: 'Loyalty & Campaigns', icon: Award, perm: 'customers:view' },
  { to: '/communications', label: 'WhatsApp & Comms', icon: MessageSquare, perm: 'communications:manage' },
  { to: '/automations', label: 'Automations & Backups', icon: Activity, perm: 'automations:manage' },
  { to: '/reports', label: 'Reports', icon: BarChart3, perm: 'reports:view' },
  { to: '/settings', label: 'Settings & Audit', icon: Settings, perm: 'settings:manage' },
];

export function AppShell() {
  const {
    user,
    stores,
    activeStoreId,
    switchStore,
    logout,
    hasPermission,
    notifications,
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
  } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();

  const visibleNav = NAV_ITEMS.filter((item) => hasPermission(item.perm));

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    navigate(`/customers?q=${encodeURIComponent(searchQuery.trim())}`);
    setSearchQuery('');
  };

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {sidebarOpen && (
        <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Glasses className="h-5 w-5" />
            </div>
            <div>
              <span className="block text-sm font-bold tracking-tight text-slate-900">OPTIVISION</span>
              <span className="block text-[11px] text-slate-500">Optical Retail ERP</span>
            </div>
          </div>
          <button type="button" className="rounded p-1 lg:hidden" onClick={() => setSidebarOpen(false)}>
            <X className="h-5 w-5 text-slate-500" />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3" aria-label="Sidebar Navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-50 text-blue-800'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3 text-xs text-slate-500">
          <div className="flex items-center justify-between">
            <span>Market: India (INR ₹)</span>
            <span>IST</span>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label="Toggle Menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <form onSubmit={handleGlobalSearch} className="relative hidden sm:block">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customer by name, mobile, ID…"
                className="w-72 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </form>
          </div>

          <div className="flex items-center gap-3">
            <Badge tone={getApiMode() === 'browser' ? 'info' : 'success'}>
              {getApiMode() === 'browser' ? 'Browser Store' : 'FastAPI Live'}
            </Badge>
            {stores.length > 0 && (
              <select
                aria-label="Store Selector"
                value={activeStoreId}
                onChange={(e) => switchStore(e.target.value)}
                className="hidden rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 md:block"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen(!notifOpen)}
                className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-700 px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-lg">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-900">Notification Centre</span>
                    <button
                      type="button"
                      onClick={markAllNotificationsRead}
                      className="text-xs font-medium text-blue-700 hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-center text-xs text-slate-500">No notifications yet.</p>
                    ) : (
                      notifications.slice(0, 15).map((n) => (
                        <div
                          key={n.id}
                          onClick={() => markNotificationRead(n.id)}
                          className={`cursor-pointer px-4 py-3 text-xs hover:bg-slate-50 ${
                            n.is_read ? 'opacity-65' : 'bg-blue-50/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">{n.title}</span>
                            <Badge tone={statusTone(n.severity)}>{n.severity}</Badge>
                          </div>
                          <p className="mt-1 text-slate-600">{n.message}</p>
                          <p className="mt-1 text-[10px] text-slate-400">{formatDateTimeIST(n.created_at)}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 border-l border-slate-200 pl-3">
              <div className="hidden text-right sm:block">
                <p className="text-xs font-semibold text-slate-900">{user?.full_name}</p>
                <p className="text-[11px] text-slate-500">{user?.roles.join(', ')}</p>
              </div>
              <button
                type="button"
                onClick={logout}
                className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 hover:text-red-600"
                title="Logout"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
