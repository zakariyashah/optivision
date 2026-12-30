import React from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { AppShell } from './components/layout/AppShell';
import { LoadingState } from './components/ui';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { PosPage } from './pages/PosPage';
import { ProductsPage } from './pages/ProductsPage';
import { CustomersPage } from './pages/CustomersPage';
import { CustomerDetailPage } from './pages/CustomerDetailPage';
import { PrescriptionsPage } from './pages/PrescriptionsPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { LoyaltyPage } from './pages/LoyaltyPage';
import { CommunicationsPage } from './pages/CommunicationsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';

function GuardedRoute({ perm, children }: { perm?: string; children: React.ReactNode }) {
  const { user, loading, hasPermission } = useAuth();
  if (loading) return <LoadingState label="Checking session…" />;
  if (!user) return <Navigate to="/login" replace />;
  if (perm && !hasPermission(perm)) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        Access denied. Your role does not include permission <code>{perm}</code>.
      </div>
    );
  }
  return <>{children}</>;
}

export function AppRoutes() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingState label="Starting OPTIVISION…" />;

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route
        path="/"
        element={
          <GuardedRoute>
            <AppShell />
          </GuardedRoute>
        }
      >
        <Route index element={<GuardedRoute perm="dashboard:view"><DashboardPage /></GuardedRoute>} />
        <Route path="pos" element={<GuardedRoute perm="pos:operate"><PosPage /></GuardedRoute>} />
        <Route path="products" element={<GuardedRoute perm="products:view"><ProductsPage /></GuardedRoute>} />
        <Route path="customers" element={<GuardedRoute perm="customers:view"><CustomersPage /></GuardedRoute>} />
        <Route path="customers/:id" element={<GuardedRoute perm="customers:view"><CustomerDetailPage /></GuardedRoute>} />
        <Route path="prescriptions" element={<GuardedRoute perm="prescriptions:view"><PrescriptionsPage /></GuardedRoute>} />
        <Route path="invoices" element={<GuardedRoute perm="pos:operate"><InvoicesPage /></GuardedRoute>} />
        <Route path="loyalty" element={<GuardedRoute perm="customers:view"><LoyaltyPage /></GuardedRoute>} />
        <Route path="communications" element={<GuardedRoute perm="communications:manage"><CommunicationsPage /></GuardedRoute>} />
        <Route path="reports" element={<GuardedRoute perm="reports:view"><ReportsPage /></GuardedRoute>} />
        <Route path="settings" element={<GuardedRoute perm="settings:manage"><SettingsPage /></GuardedRoute>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <HashRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </HashRouter>
  );
}
