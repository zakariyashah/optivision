import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Plus, ShieldCheck, Trash2, Wifi } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { getSupabaseConfig, saveSupabaseConfig } from '../lib/supabase';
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

  // Supabase & Node Server connection state
  const [sbUrl, setSbUrl] = useState(cfg.url);
  const [sbKey, setSbKey] = useState(cfg.anonKey);
  const [srvUrl, setSrvUrl] = useState(cfg.serverUrl);
  const [serverHealth, setServerHealth] = useState<{
    reachable: boolean;
    whatsappConfigured?: boolean;
    emailConfigured?: boolean;
    aiConfigured?: boolean;
  } | null>(null);

  // Add Gmail Role form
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
    checkServerHealth();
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
    setAlert({ tone: 'success', text: 'Supabase & Node server endpoints saved.' });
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
    setAlert({ tone: 'info', text: 'Local sample business transactions cleared.' });
  };

  if (loading || !settings) return <LoadingState label="Loading store settings…" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Settings, Integrations & Gmail Roles</h1>
        <p className="text-xs text-slate-500">Store tax profile, Google Auth Gmail allowlist (Admin / Owner / Cashier) & backend status</p>
      </div>

      {alert && <AlertBanner tone={alert.tone} message={alert.text} onClose={() => setAlert(null)} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Store Details & GST Settings">
          <form onSubmit={handleSaveStore} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
            <Field label="Address">
              <input value={settings.address} onChange={(e) => setSettings({ ...settings, address: e.target.value })} className={inputCls} />
            </Field>
            <div className="flex flex-wrap justify-between gap-2 pt-2">
              <Button type="submit" size="sm">Save Store Settings</Button>
              <Button type="button" size="sm" variant="secondary" onClick={() => setConfirmClear(true)}>
                Clear Local Sample Data
              </Button>
            </div>
          </form>
        </Card>

        <Card title="Supabase, Node Push Server & AI Status" action={<KeyRound className="h-4 w-4 text-blue-700" />}>
          <form onSubmit={handleSaveConnections} className="space-y-3">
            <Field label="Supabase Project URL">
              <input value={sbUrl} onChange={(e) => setSbUrl(e.target.value)} placeholder="https://xxxxx.supabase.co" className={inputCls} />
            </Field>
            <Field label="Supabase Publishable / Anon Key">
              <input value={sbKey} onChange={(e) => setSbKey(e.target.value)} placeholder="sb_publishable_... or eyJ..." className={inputCls} />
            </Field>
            <Field label="Node Express Backend URL">
              <input value={srvUrl} onChange={(e) => setSrvUrl(e.target.value)} placeholder="http://localhost:4000" className={inputCls} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm">Save & Test Connections</Button>
              <Button type="button" size="sm" variant="secondary" onClick={() => checkServerHealth()}>
                <Wifi className="h-3.5 w-3.5" /> Ping Server
              </Button>
            </div>
          </form>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs">
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
              <span>Supabase Auth/DB</span>
              <Badge tone={cfg.configured ? 'emerald' : 'amber'}>{cfg.configured ? 'CONFIGURED' : 'LOCAL MODE'}</Badge>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
              <span>Node Backend</span>
              <Badge tone={serverHealth?.reachable ? 'emerald' : 'red'}>{serverHealth?.reachable ? 'ONLINE' : 'OFFLINE'}</Badge>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
              <span>WhatsApp Cloud API</span>
              <Badge tone={serverHealth?.whatsappConfigured ? 'emerald' : 'amber'}>{serverHealth?.whatsappConfigured ? 'READY' : 'NOT CONFIGURED'}</Badge>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
              <span>SMTP & AI Hook</span>
              <Badge tone={serverHealth?.emailConfigured || serverHealth?.aiConfigured ? 'emerald' : 'amber'}>
                {serverHealth?.emailConfigured || serverHealth?.aiConfigured ? 'CONFIGURED' : 'READY FOR KEYS'}
              </Badge>
            </div>
          </div>
        </Card>
      </div>

      <Card
        title="Google Authentication Gmail Allowlist (Admin, Owner & Cashier)"
        subtitle="Only Gmail accounts listed below can sign in via Google OAuth"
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
            { key: 'e', header: 'Google / Gmail Address', render: (u) => u.email },
            { key: 'r', header: 'Role', render: (u) => <Badge tone={statusTone(u.role)}>{u.role}</Badge> },
            {
              key: 'st',
              header: 'Access',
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

      <ConfirmDialog
        open={confirmClear}
        title="Clear Local Sample Records?"
        message="Removes pre-loaded sample customers, prescriptions, invoices, and logs from this browser while keeping your authorized staff Gmail allowlist and store settings intact."
        confirmLabel="Clear Sample Data"
        onCancel={() => setConfirmClear(false)}
        onConfirm={handleClearData}
      />
    </div>
  );
}
