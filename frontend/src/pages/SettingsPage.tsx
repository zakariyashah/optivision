import React, { useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Plus, ShieldCheck, SlidersHorizontal, Trash2, Wifi } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { clearSupabaseConfig, getSupabaseConfig, saveSupabaseConfig } from '../lib/supabase';
import { storeApi } from '../lib/store';
import type { AuthorizedUser, StoreSettings, UserRole } from '../types';
import { AlertBanner, Badge, Button, Card, ConfirmDialog, DataTable, Field, LoadingState, inputCls, statusTone } from '../components/ui';

export function SettingsPage() {
  const { hasPermission, refreshAuth } = useAuth();
  const canManageUsers = hasPermission('users:manage');
  const cfg = getSupabaseConfig();

  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [users, setUsers] = useState<AuthorizedUser[]>([]);
  const [alert, setAlert] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [sbUrl, setSbUrl] = useState(cfg.url);
  const [sbKey, setSbKey] = useState(cfg.anonKey);
  const [srvUrl, setSrvUrl] = useState(cfg.serverUrl);
  const [serverHealth, setServerHealth] = useState<{
    reachable: boolean;
    whatsappConfigured?: boolean;
    emailConfigured?: boolean;
    aiConfigured?: boolean;
  } | null>(null);

  const [newEmail, setNewEmail] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('CASHIER');
  const [confirmClear, setConfirmClear] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [s, u] = await Promise.all([storeApi.getSettings(), storeApi.listAuthorizedUsers()]);
      setSettings(s);
      setUsers(u);
    } finally {
      setLoading(false);
    }
  };

  const checkServerHealth = async (url = srvUrl) => {
    try {
      const resp = await fetch(`${url.replace(/\/+$/, '')}/api/health`);
      if (!resp.ok) throw new Error('bad status');
      const data = await resp.json();
      setServerHealth({
        reachable: true,
        whatsappConfigured: data?.integrations?.whatsappConfigured,
        emailConfigured: data?.integrations?.emailConfigured,
        aiConfigured: data?.integrations?.aiConfigured,
      });
    } catch {
      setServerHealth({ reachable: false });
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    try {
      const updated = await storeApi.updateSettings(settings);
      setSettings(updated);
      setAlert({ tone: 'success', text: 'Store settings saved.' });
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Unable to save settings' });
    }
  };

  const handleSaveConnections = async (e: React.FormEvent) => {
    e.preventDefault();
    saveSupabaseConfig(sbUrl, sbKey, srvUrl);
    await refreshAuth();
    await checkServerHealth(srvUrl);
    setAlert({ tone: 'success', text: 'Integration endpoints updated.' });
  };

  const handleResetDefaults = async () => {
    clearSupabaseConfig();
    const nextCfg = getSupabaseConfig();
    setSbUrl(nextCfg.url);
    setSbKey(nextCfg.anonKey);
    setSrvUrl(nextCfg.serverUrl);
    await refreshAuth();
    setAlert({ tone: 'info', text: 'Restored built-in store project settings.' });
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await storeApi.upsertAuthorizedUser({
        email: newEmail,
        full_name: newFullName,
        role: newRole,
        is_active: true,
      });
      setNewEmail('');
      setNewFullName('');
      setAlert({ tone: 'success', text: 'Authorized Gmail staff account saved.' });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to save user' });
    }
  };

  const handleClearData = async () => {
    await storeApi.clearLocalSampleData();
    setConfirmClear(false);
    setAlert({ tone: 'info', text: 'Cleared browser records cleanly.' });
  };

  if (loading || !settings) return <LoadingState label="Loading store settings…" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Settings & Staff Roles</h1>
        <p className="text-xs text-slate-500">Store tax profile and authorized Gmail access for Admin, Owner & Cashier</p>
      </div>

      {alert && <AlertBanner tone={alert.tone} message={alert.text} onClose={() => setAlert(null)} />}

      <Card title="Store Details & GST Configuration">
        <form onSubmit={handleSaveStore} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Store Name" required>
              <input required value={settings.store_name} onChange={(e) => setSettings({ ...settings, store_name: e.target.value })} className={inputCls} />
            </Field>
            <Field label="GSTIN">
              <input value={settings.gstin} onChange={(e) => setSettings({ ...settings, gstin: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Store Phone">
              <input value={settings.phone} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Store Email">
              <input value={settings.email} onChange={(e) => setSettings({ ...settings, email: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Invoice Prefix">
              <input value={settings.invoice_prefix} onChange={(e) => setSettings({ ...settings, invoice_prefix: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Loyalty Earn Rate (% of paid)">
              <input
                type="number"
                step="0.5"
                value={settings.loyalty_earn_rate}
                onChange={(e) => setSettings({ ...settings, loyalty_earn_rate: parseFloat(e.target.value) || 0 })}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Store Address">
            <input value={settings.address} onChange={(e) => setSettings({ ...settings, address: e.target.value })} className={inputCls} />
          </Field>
          <div className="pt-2">
            <Button type="submit" size="sm">Save Store Settings</Button>
          </div>
        </form>
      </Card>

      <Card
        title="Staff Gmail Access (Admin, Owner & Cashier)"
        subtitle="Only Gmail accounts authorized below can access OPTIVISION via Google Sign-In"
        action={<ShieldCheck className="h-4 w-4 text-blue-700" />}
      >
        {canManageUsers && (
          <form onSubmit={handleAddUser} className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-4">
            <input required type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="staff@gmail.com" className={inputCls} />
            <input required value={newFullName} onChange={(e) => setNewFullName(e.target.value)} placeholder="Full Name" className={inputCls} />
            <select value={newRole} onChange={(e) => setNewRole(e.target.value as UserRole)} className={inputCls}>
              <option value="CASHIER">CASHIER</option>
              <option value="OWNER">OWNER</option>
              <option value="ADMIN">ADMIN</option>
            </select>
            <Button type="submit" size="sm">
              <Plus className="h-4 w-4" /> Authorize Gmail
            </Button>
          </form>
        )}

        <DataTable
          rows={users}
          emptyTitle="No staff Gmail accounts configured"
          columns={[
            { key: 'n', header: 'Name', render: (u) => <span className="font-semibold text-slate-900">{u.full_name}</span> },
            { key: 'e', header: 'Gmail Address', render: (u) => u.email },
            { key: 'r', header: 'Role', render: (u) => <Badge tone={statusTone(u.role)}>{u.role}</Badge> },
            {
              key: 'st',
              header: 'Status',
              render: (u) => (
                <Badge tone={u.is_active ? 'emerald' : 'red'}>
                  <CheckCircle2 className="mr-1 h-3 w-3" /> {u.is_active ? 'ACTIVE' : 'DISABLED'}
                </Badge>
              ),
            },
            {
              key: 'act',
              header: 'Manage',
              render: (u) =>
                canManageUsers && u.role !== 'ADMIN' ? (
                  <button
                    onClick={() => storeApi.removeAuthorizedUser(u.id).then(load)}
                    className="rounded p-1 text-red-600 hover:bg-red-50"
                    title="Revoke access"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : (
                  <span className="text-xs text-slate-400">Protected</span>
                ),
            },
          ]}
        />
      </Card>

      {canManageUsers && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => {
              const next = !showAdvanced;
              setShowAdvanced(next);
              if (next && !serverHealth) checkServerHealth();
            }}
            className="flex w-full items-center justify-between px-5 py-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-blue-700" />
              Admin Integrations & Service Endpoints
            </span>
            {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showAdvanced && (
            <div className="space-y-4 border-t border-slate-100 p-5">
              <form onSubmit={handleSaveConnections} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Messaging Server URL">
                  <input value={srvUrl} onChange={(e) => setSrvUrl(e.target.value)} className={inputCls} />
                </Field>
                <Field label="Database Project URL">
                  <input value={sbUrl} onChange={(e) => setSbUrl(e.target.value)} className={inputCls} />
                </Field>
                <Field label="Client Publishable Key">
                  <input value={sbKey} onChange={(e) => setSbKey(e.target.value)} className={inputCls} />
                </Field>
                <div className="flex flex-wrap gap-2 sm:col-span-3">
                  <Button type="submit" size="sm">Update Endpoints</Button>
                  <Button type="button" size="sm" variant="secondary" onClick={() => checkServerHealth()}>
                    <Wifi className="h-3.5 w-3.5" /> Test Push Server
                  </Button>
                  <Button type="button" size="sm" variant="secondary" onClick={handleResetDefaults}>
                    Reset Defaults
                  </Button>
                  <Button type="button" size="sm" variant="danger" onClick={() => setConfirmClear(true)}>
                    Reset Local Cache
                  </Button>
                </div>
              </form>

              {serverHealth && (
                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                    <span>Push Server</span>
                    <Badge tone={serverHealth.reachable ? 'emerald' : 'slate'}>{serverHealth.reachable ? 'ONLINE' : 'NOT RUNNING'}</Badge>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                    <span>WhatsApp API</span>
                    <Badge tone={serverHealth.whatsappConfigured ? 'emerald' : 'slate'}>{serverHealth.whatsappConfigured ? 'CONNECTED' : 'NOT SET'}</Badge>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                    <span>Email SMTP</span>
                    <Badge tone={serverHealth.emailConfigured ? 'emerald' : 'slate'}>{serverHealth.emailConfigured ? 'CONNECTED' : 'NOT SET'}</Badge>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                    <span>AI Engine</span>
                    <Badge tone={serverHealth.aiConfigured ? 'emerald' : 'slate'}>{serverHealth.aiConfigured ? 'CONNECTED' : 'READY'}</Badge>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        title="Reset Browser Cache?"
        message="Clears cached browser records while keeping your authorized staff Gmail allowlist and store settings intact."
        confirmLabel="Reset Cache"
        onCancel={() => setConfirmClear(false)}
        onConfirm={handleClearData}
      />
    </div>
  );
}
