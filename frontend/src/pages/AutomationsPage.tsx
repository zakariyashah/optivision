import { useEffect, useState } from 'react';
import { Database, Play, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTimeIST } from '../lib/format';
import { AlertBanner, Badge, Button, Card, DataTable, LoadingState, statusTone } from '../components/ui';

export function AutomationsPage() {
  const [data, setData] = useState<{
    n8n_configured: boolean;
    workflows: Array<{ code: string; name: string; description: string }>;
    executions: Array<{ id: string; workflow_code: string; status: string; attempts: number; result_summary?: string; error_message?: string; started_at: string }>;
  } | null>(null);
  const [backups, setBackups] = useState<Array<{ id: string; status: string; mechanism: string; verified: boolean; checksum_sha256?: string; size_bytes?: number; created_at: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [wf, bk] = await Promise.all([
        api.get<NonNullable<typeof data>>('/automations/workflows'),
        api.get<typeof backups>('/automations/backups'),
      ]);
      setData(wf); setBackups(bk);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load automations');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const runJob = async (endpoint: string, label: string) => {
    setErr(null);
    try {
      const res = await api.post<Record<string, unknown>>(`/automations/jobs/${endpoint}`);
      setMsg(`${label} executed: ${JSON.stringify(res)}`);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Job failed');
    }
  };

  const retryExec = async (id: string) => {
    await api.post(`/automations/executions/${id}/retry`);
    load();
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Automation Engine &amp; Backups</h1>
          <p className="text-xs text-slate-500">10 event-driven workflows · Idempotent execution logs · n8n webhooks · Verified backups</p>
        </div>
        <Badge tone={data?.n8n_configured ? 'success' : 'warning'}>
          n8n Webhook: {data?.n8n_configured ? 'Configured' : 'Local Engine Only (n8n URL Unset)'}
        </Badge>
      </div>

      <AlertBanner kind="error" message={err} onClose={() => setErr(null)} />
      <AlertBanner kind="success" message={msg} onClose={() => setMsg(null)} />

      <Card title="Run Scheduled Jobs & Verified Backup">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => runJob('run-overdue', 'Order Delay Check')}><Play className="h-3.5 w-3.5" /> Check Overdue Orders</Button>
          <Button size="sm" variant="secondary" onClick={() => runJob('run-reminders', 'Payment Reminders')}><Play className="h-3.5 w-3.5" /> Payment Reminders</Button>
          <Button size="sm" variant="secondary" onClick={() => runJob('run-retention', 'Eye Checkup Retention')}><Play className="h-3.5 w-3.5" /> Retention Follow-ups</Button>
          <Button size="sm" variant="secondary" onClick={() => runJob('run-daily-report', 'Daily Report')}><Play className="h-3.5 w-3.5" /> Generate Daily Report</Button>
          <Button size="sm" onClick={() => runJob('run-backup', 'Verified DB Backup')}><Database className="h-3.5 w-3.5" /> Run Verified Backup</Button>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="Registered Automation Workflows (10)">
          <ul className="divide-y divide-slate-100 text-xs">
            {data?.workflows.map((w) => (
              <li key={w.code} className="py-2">
                <p className="font-semibold text-slate-900">{w.name}</p>
                <p className="text-slate-500">{w.description}</p>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Database Backup Verification Log">
          <DataTable
            rows={backups}
            columns={[
              { header: 'Time', render: (b) => formatDateTimeIST(b.created_at) },
              { header: 'Mechanism', render: (b) => b.mechanism },
              { header: 'Checksum (SHA-256)', render: (b) => <span className="font-mono text-[11px]">{b.checksum_sha256?.slice(0, 14) || '—'}</span> },
              { header: 'Status', render: (b) => <Badge tone={statusTone(b.status)}>{b.status}</Badge> },
            ]}
          />
        </Card>
      </div>

      <Card title="Execution History">
        <DataTable
          rows={data?.executions || []}
          columns={[
            { header: 'Time', render: (ex) => formatDateTimeIST(ex.started_at) },
            { header: 'Workflow', render: (ex) => <span className="font-semibold">{ex.workflow_code}</span> },
            { header: 'Summary', render: (ex) => ex.result_summary || ex.error_message || '—' },
            { header: 'Status', render: (ex) => <Badge tone={statusTone(ex.status)}>{ex.status}</Badge> },
            { header: 'Action', render: (ex) => <Button size="sm" variant="ghost" onClick={() => retryExec(ex.id)}><RefreshCw className="h-3.5 w-3.5" /></Button> },
          ]}
        />
      </Card>
    </div>
  );
}
