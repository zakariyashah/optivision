import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Download, Trash2, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateIST, formatDateTimeIST, formatINR } from '../lib/format';
import { AlertBanner, Badge, Button, Card, ConfirmDialog, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

interface CustomerProfile {
  id: string;
  customer_code: string;
  full_name: string;
  mobile: string;
  email?: string | null;
  city?: string | null;
  category: string;
  referral_code: string;
  loyalty_points: string;
  loyalty_tier: string;
  whatsapp_opt_in: boolean;
  family_members: Array<{ id: string; full_name: string; relationship_type: string; mobile?: string }>;
  orders: Array<{ id: string; order_number: string; order_type: string; status: string; total_amount: string; balance_due: string; order_date: string }>;
  invoices: Array<{ id: string; invoice_number: string; grand_total: string; outstanding_amount: string; payment_status: string; invoice_date: string }>;
  payments: Array<{ id: string; receipt_number: string; amount: string; payment_method: string; paid_at: string }>;
  prescriptions: Array<{ id: string; prescription_code: string; current_version: number; prescribing_professional: string; prescription_date: string }>;
  followups: Array<{ id: string; followup_type: string; due_date: string; status: string; notes?: string }>;
  communications: Array<{ id: string; channel: string; delivery_status: string; rendered_message: string; created_at: string }>;
}

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [famOpen, setFamOpen] = useState(false);
  const [famName, setFamName] = useState('');
  const [famRel, setFamRel] = useState('Spouse');
  const [confirmDel, setConfirmDel] = useState(false);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    try {
      setProfile(await api.get<CustomerProfile>(`/customers/${id}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load profile');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [id]);

  const addFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    await api.post(`/customers/${id}/family`, { full_name: famName, relationship_type: famRel });
    setFamName('');
    setFamOpen(false);
    load();
  };

  const exportDpdp = async () => {
    if (!id || !profile) return;
    const data = await api.get(`/customers/${id}/dpdp-export`);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${profile.customer_code}-dpdp-export.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const archiveCustomer = async () => {
    if (!id) return;
    await api.del(`/customers/${id}`);
    navigate('/customers');
  };

  if (loading) return <LoadingState />;
  if (!profile) return <AlertBanner kind="error" message={error || 'Customer not found'} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">{profile.full_name}</h1>
            <Badge tone="info">{profile.customer_code}</Badge>
            <Badge tone="success">{profile.loyalty_tier} · {profile.loyalty_points} pts</Badge>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Mobile: {profile.mobile} · Email: {profile.email || '—'} · Referral Code: {profile.referral_code}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setFamOpen(true)}>
            <UserPlus className="h-3.5 w-3.5" /> Add Family Member
          </Button>
          <Button variant="secondary" size="sm" onClick={exportDpdp}>
            <Download className="h-3.5 w-3.5" /> DPDP Data Export
          </Button>
          <Button variant="danger" size="sm" onClick={() => setConfirmDel(true)}>
            <Trash2 className="h-3.5 w-3.5" /> Archive / Erase
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="Prescriptions History">
          {profile.prescriptions.length === 0 ? (
            <p className="text-xs text-slate-500">No eye prescriptions recorded yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {profile.prescriptions.map((rx) => (
                <li key={rx.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-semibold text-slate-800">{rx.prescription_code} (v{rx.current_version})</span>
                    <p className="text-xs text-slate-500">{rx.prescribing_professional} · {formatDateIST(rx.prescription_date)}</p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => api.downloadBlob(`/prescriptions/${rx.id}/pdf`, `${rx.prescription_code}.pdf`)}>
                    PDF
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Optical Orders & Invoices">
          <div className="space-y-3 text-sm">
            {profile.orders.map((o) => (
              <div key={o.id} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                <div>
                  <span className="font-semibold">{o.order_number}</span> ({o.order_type})
                  <p className="text-xs text-slate-500">{formatDateIST(o.order_date)} · Bal {formatINR(o.balance_due)}</p>
                </div>
                <Badge tone={statusTone(o.status)}>{o.status}</Badge>
              </div>
            ))}
            {profile.invoices.map((i) => (
              <div key={i.id} className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2">
                <div>
                  <span className="font-semibold">{i.invoice_number}</span> · {formatINR(i.grand_total)}
                  <p className="text-xs text-slate-500">{formatDateIST(i.invoice_date)} · Due {formatINR(i.outstanding_amount)}</p>
                </div>
                <Badge tone={statusTone(i.payment_status)}>{i.payment_status}</Badge>
              </div>
            ))}
            {profile.orders.length === 0 && profile.invoices.length === 0 && (
              <p className="text-xs text-slate-500">No orders or invoices yet.</p>
            )}
          </div>
        </Card>

        <Card title="Family Profiles & Follow-Ups">
          <div className="space-y-3 text-sm">
            <div>
              <p className="text-xs font-semibold uppercase text-slate-500">Family Members</p>
              {profile.family_members.length === 0 ? (
                <p className="mt-1 text-xs text-slate-400">None linked</p>
              ) : (
                profile.family_members.map((f) => (
                  <p key={f.id} className="mt-1 text-slate-700">{f.full_name} ({f.relationship_type})</p>
                ))
              )}
            </div>
            <div className="border-t border-slate-100 pt-2">
              <p className="text-xs font-semibold uppercase text-slate-500">Follow-ups</p>
              {profile.followups.map((fu) => (
                <div key={fu.id} className="mt-1 flex justify-between text-xs">
                  <span>{fu.followup_type}: {fu.notes}</span>
                  <Badge tone={statusTone(fu.status)}>{fu.status}</Badge>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card title="Communication & Payment Timeline">
          <div className="space-y-2 text-xs">
            {profile.payments.map((p) => (
              <div key={p.id} className="flex justify-between rounded bg-emerald-50/70 px-3 py-2">
                <span>Payment {p.receipt_number} ({p.payment_method})</span>
                <span className="font-bold text-emerald-800">{formatINR(p.amount)} · {formatDateTimeIST(p.paid_at)}</span>
              </div>
            ))}
            {profile.communications.map((c) => (
              <div key={c.id} className="rounded border border-slate-100 p-2">
                <div className="flex justify-between">
                  <span className="font-semibold">{c.channel}</span>
                  <Badge tone={statusTone(c.delivery_status)}>{c.delivery_status}</Badge>
                </div>
                <p className="mt-1 text-slate-600">{c.rendered_message}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Modal open={famOpen} title="Add Family Member" onClose={() => setFamOpen(false)} maxWidth="max-w-md">
        <form onSubmit={addFamily} className="space-y-3">
          <Field label="Full Name"><input required value={famName} onChange={(e) => setFamName(e.target.value)} className={inputCls} /></Field>
          <Field label="Relationship"><input required value={famRel} onChange={(e) => setFamRel(e.target.value)} className={inputCls} /></Field>
          <Button type="submit">Save Family Member</Button>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmDel}
        title="Archive & Disable Communications"
        message="This will archive the customer profile and disable all automated communications under DPDP retention controls."
        confirmLabel="Confirm Archive"
        onConfirm={archiveCustomer}
        onCancel={() => setConfirmDel(false)}
      />
    </div>
  );
}
