import { useEffect, useState } from 'react';
import { RefreshCw, Send } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTimeIST } from '../lib/format';
import type { Customer } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, inputCls, statusTone } from '../components/ui';

export function CommunicationsPage() {
  const [templates, setTemplates] = useState<Array<{ id: string; code: string; name: string; channel: string; body: string }>>([]);
  const [logs, setLogs] = useState<Array<{ id: string; channel: string; recipient: string; delivery_status: string; rendered_message: string; error_message?: string; retry_count: number; created_at: string }>>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [waConfigured, setWaConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [sendCustId, setSendCustId] = useState('');
  const [sendTpl, setSendTpl] = useState('ORDER_READY');
  const [varsJson, setVarsJson] = useState('{"order_id":"ORD-202612-0001","balance":"0.00"}');

  const load = async () => {
    setLoading(true);
    try {
      const [t, l, c, integ] = await Promise.all([
        api.get<typeof templates>('/communications/templates'),
        api.get<typeof logs>('/communications/logs'),
        api.get<{ items: Customer[] }>('/customers?page_size=200'),
        api.get<{ whatsapp_cloud_api: { configured: boolean } }>('/settings/integrations'),
      ]);
      setTemplates(t); setLogs(l); setCustomers(c.items);
      setWaConfigured(integ.whatsapp_cloud_api.configured);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load communications');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const sendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    let variables: Record<string, string> = {};
    try {
      variables = JSON.parse(varsJson);
    } catch {
      return setError('Template variables must be valid JSON.');
    }
    const res = await api.post<{ delivery_status: string; error_message?: string }>('/communications/send', {
      customer_id: sendCustId,
      channel: 'WHATSAPP',
      template_code: sendTpl,
      variables,
    });
    setSuccess(`Message status: ${res.delivery_status}${res.error_message ? ` — ${res.error_message}` : ''}`);
    load();
  };

  const retryLog = async (id: string) => {
    const res = await api.post<{ delivery_status: string }>(`/communications/logs/${id}/retry`);
    setSuccess(`Retry result: ${res.delivery_status}`);
    load();
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">WhatsApp &amp; Communication Centre</h1>
          <p className="text-xs text-slate-500">Official WhatsApp Business Cloud API · Consent-gated delivery · Honest status reporting</p>
        </div>
        <Badge tone={waConfigured ? 'success' : 'warning'}>
          WhatsApp Cloud API: {waConfigured ? 'Connected' : 'Not Configured (Manual Workflow Mode)'}
        </Badge>
      </div>

      {!waConfigured && (
        <AlertBanner
          kind="info"
          message="WhatsApp Cloud API credentials (WHATSAPP_PHONE_NUMBER_ID & WHATSAPP_ACCESS_TOKEN) are not configured in backend environment. Outbound logs record honest NOT_CONFIGURED status for manual dispatch."
        />
      )}
      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />
      <AlertBanner kind="success" message={success} onClose={() => setSuccess(null)} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card title="Send / Preview Template Message">
          <form onSubmit={sendTest} className="space-y-3">
            <Field label="Customer *">
              <select required value={sendCustId} onChange={(e) => setSendCustId(e.target.value)} className={inputCls}>
                <option value="">Select customer…</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>)}
              </select>
            </Field>
            <Field label="Template">
              <select value={sendTpl} onChange={(e) => setSendTpl(e.target.value)} className={inputCls}>
                {templates.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Variables (JSON)">
              <textarea rows={2} value={varsJson} onChange={(e) => setVarsJson(e.target.value)} className={inputCls} />
            </Field>
            <Button type="submit" className="w-full"><Send className="h-4 w-4" /> Dispatch Message</Button>
          </form>
        </Card>

        <Card title="Approved Message Templates (12)" className="lg:col-span-2">
          <div className="max-h-80 space-y-2 overflow-y-auto text-xs">
            {templates.map((t) => (
              <div key={t.id} className="rounded-lg border border-slate-200 p-3">
                <div className="flex justify-between font-semibold text-slate-900">
                  <span>{t.name}</span>
                  <Badge tone="info">{t.code}</Badge>
                </div>
                <p className="mt-1 whitespace-pre-line text-slate-600">{t.body}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card title="Delivery & Audit Logs">
        <DataTable
          rows={logs}
          columns={[
            { header: 'Time', render: (l) => formatDateTimeIST(l.created_at) },
            { header: 'Recipient', render: (l) => `${l.recipient} (${l.channel})` },
            { header: 'Message', render: (l) => <span className="line-clamp-2 text-xs">{l.rendered_message}</span> },
            { header: 'Status', render: (l) => <Badge tone={statusTone(l.delivery_status)}>{l.delivery_status}</Badge> },
            {
              header: 'Retry',
              render: (l) =>
                l.delivery_status !== 'SENT' && l.delivery_status !== 'OPTED_OUT' ? (
                  <Button size="sm" variant="secondary" onClick={() => retryLog(l.id)}>
                    <RefreshCw className="h-3.5 w-3.5" /> Retry ({l.retry_count})
                  </Button>
                ) : null,
            },
          ]}
        />
      </Card>
    </div>
  );
}
