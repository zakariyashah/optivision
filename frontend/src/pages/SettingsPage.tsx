import { useEffect, useState } from 'react';
import { api, getApiMode, getRemoteApiUrl, setServerConfig, testRemoteHealth, type ApiMode } from '../lib/api';
import { formatDateTimeIST } from '../lib/format';
import { AlertBanner, Badge, Button, Card, ConfirmDialog, DataTable, Field, LoadingState, inputCls } from '../components/ui';

export function SettingsPage() {
  const [store, setStore] = useState<Record<string, string>>({});
  const [op, setOp] = useState<Record<string, unknown>>({});
  const [taxes, setTaxes] = useState<Array<{ id: string; code: string; name: string; hsn_sac?: string; gst_rate: string; is_default: boolean }>>([]);
  const [integ, setInteg] = useState<Record<string, { configured?: boolean; connected?: boolean; engine?: string; note?: string }>>({});
  const [audits, setAudits] = useState<Array<{ id: string; action: string; entity_type: string; user_name: string; details: string; created_at: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [connMode, setConnMode] = useState<ApiMode>(getApiMode());
  const [connUrl, setConnUrl] = useState(getRemoteApiUrl());

  const load = async () => {
    setLoading(true);
    try {
      const [s, i, a] = await Promise.all([
        api.get<{ store: Record<string, string>; operational: Record<string, unknown>; tax_categories: typeof taxes }>('/settings'),
        api.get<typeof integ>('/settings/integrations'),
        api.get<typeof audits>('/settings/audit-logs'),
      ]);
      setStore(s.store); setOp(s.operational); setTaxes(s.tax_categories); setInteg(i); setAudits(a);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const saveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.put('/settings', {
        store_name: store.name,
        address: store.address,
        city: store.city,
        state: store.state,
        phone: store.phone,
        email: store.email,
        gstin: store.gstin,
        require_qc_before_delivery: op.require_qc_before_delivery,
        require_full_payment_before_delivery: op.require_full_payment_before_delivery,
      });
      setMsg('Store & operational settings updated.');
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Save failed');
    }
  };

  const loadDemo = async () => {
    await api.post('/settings/demo/load');
    setMsg('Labelled [DEMO] records loaded.');
  };

  const clearDemo = async () => {
    await api.post('/settings/demo/clear');
    setConfirmClear(false);
    setMsg('All [DEMO] records removed cleanly.');
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Settings, Integrations &amp; Security Audit</h1>
        <p className="text-xs text-slate-500">Store GSTIN &amp; tax slabs · Integration status · Labelled demo data controls · Audit logs</p>
      </div>

      <AlertBanner kind="error" message={err} onClose={() => setErr(null)} />
      <AlertBanner kind="success" message={msg} onClose={() => setMsg(null)} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="Store Profile & Operational Guardrails">
          <form onSubmit={saveStore} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Store Name"><input value={store.name || ''} onChange={(e) => setStore({ ...store, name: e.target.value })} className={inputCls} /></Field>
            <Field label="GSTIN"><input value={store.gstin || ''} onChange={(e) => setStore({ ...store, gstin: e.target.value })} className={inputCls} /></Field>
            <Field label="Phone"><input value={store.phone || ''} onChange={(e) => setStore({ ...store, phone: e.target.value })} className={inputCls} /></Field>
            <Field label="City"><input value={store.city || ''} onChange={(e) => setStore({ ...store, city: e.target.value })} className={inputCls} /></Field>
            <div className="sm:col-span-2 space-y-2 pt-1 text-xs">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={!!op.require_qc_before_delivery} onChange={(e) => setOp({ ...op, require_qc_before_delivery: e.target.checked })} />
                Require Quality Check before Order Delivery
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={!!op.require_full_payment_before_delivery} onChange={(e) => setOp({ ...op, require_full_payment_before_delivery: e.target.checked })} />
                Require Full Balance Payment before Order Delivery
              </label>
            </div>
            <div className="sm:col-span-2"><Button type="submit">Save Configuration</Button></div>
          </form>
        </Card>

        <Card title="Backend API Server & External Integrations">
          <div className="space-y-2.5 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">Active Mode: {connMode === 'remote' ? 'FastAPI Backend' : 'Browser Local Store'}</span>
                <div className="flex gap-1">
                  <Button size="sm" variant={connMode === 'browser' ? 'primary' : 'secondary'} onClick={() => { setConnMode('browser'); setServerConfig('browser'); window.location.reload(); }}>Browser</Button>
                  <Button size="sm" variant={connMode === 'remote' ? 'primary' : 'secondary'} onClick={() => { setConnMode('remote'); setServerConfig('remote', connUrl); }}>FastAPI</Button>
                </div>
              </div>
              {connMode === 'remote' && (
                <div className="flex gap-1.5">
                  <input value={connUrl} onChange={(e) => setConnUrl(e.target.value)} placeholder="https://optivision-api.onrender.com/api" className={`${inputCls} flex-1 py-1 text-xs`} />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      setErr(null);
                      try {
                        setServerConfig('remote', connUrl);
                        const h = await testRemoteHealth(connUrl);
                        setMsg(`FastAPI connected (${h.service}: ${h.status}). Re-login if switching servers.`);
                        load();
                      } catch (e) {
                        setErr(e instanceof Error ? e.message : 'FastAPI connection failed');
                      }
                    }}
                  >
                    Connect &amp; Test
                  </Button>
                </div>
              )}
            </div>
            {Object.entries(integ).map(([key, val]) => {
              const ok = Boolean(val.connected ?? val.configured);
              return (
                <div key={key} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2">
                  <div>
                    <span className="font-semibold uppercase text-slate-800">{key.replace(/_/g, ' ')}</span>
                    {val.note && <p className="text-slate-500">{val.note}</p>}
                  </div>
                  <Badge tone={ok ? 'success' : 'warning'}>{ok ? (val.engine || 'Configured') : 'Not Configured'}</Badge>
                </div>
              );
            })}
            <div className="flex gap-2 border-t border-slate-100 pt-3">
              <Button size="sm" variant="secondary" onClick={loadDemo}>Load Labelled Demo Data</Button>
              <Button size="sm" variant="danger" onClick={() => setConfirmClear(true)}>Remove Demo Data</Button>
            </div>
          </div>
        </Card>
      </div>

      <Card title="Configured GST Tax Categories">
        <DataTable
          rows={taxes}
          columns={[
            { header: 'Code', render: (t) => t.code },
            { header: 'Name', render: (t) => t.name },
            { header: 'HSN/SAC', render: (t) => t.hsn_sac || '—' },
            { header: 'GST %', render: (t) => `${t.gst_rate}%` },
            { header: 'Default', render: (t) => (t.is_default ? <Badge tone="info">DEFAULT</Badge> : '—') },
          ]}
        />
      </Card>

      <Card title="Security Audit Logs">
        <DataTable
          rows={audits}
          columns={[
            { header: 'Time', render: (a) => formatDateTimeIST(a.created_at) },
            { header: 'Action', render: (a) => <Badge tone="info">{a.action}</Badge> },
            { header: 'Actor', render: (a) => a.user_name },
            { header: 'Entity', render: (a) => a.entity_type },
            { header: 'Details', render: (a) => <span className="font-mono text-xs">{a.details}</span> },
          ]}
        />
      </Card>

      <ConfirmDialog
        open={confirmClear}
        title="Remove All Demo Data"
        message="This removes only clearly labelled [DEMO] records and keeps all real store transactions intact."
        confirmLabel="Clear Demo Data"
        onConfirm={clearDemo}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
}
