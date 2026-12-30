import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Mail, MessageSquare, Sparkles } from 'lucide-react';
import { CUSTOMER_GROUPS, storeApi } from '../lib/store';
import { formatDateIST, formatDateTimeIST, formatINR } from '../lib/format';
import type {
  CommunicationLog,
  Customer,
  CustomerFamilyMember,
  CustomerFollowup,
  Invoice,
  Payment,
  Prescription,
} from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, inputCls, statusTone } from '../components/ui';

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<{
    customer: Customer;
    familyMembers: CustomerFamilyMember[];
    followups: CustomerFollowup[];
    prescriptions: Prescription[];
    invoices: Invoice[];
    payments: Payment[];
    communications: CommunicationLog[];
  } | null>(null);
  const [alert, setAlert] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);

  const [famName, setFamName] = useState('');
  const [famRel, setFamRel] = useState('Spouse');
  const [fuType, setFuType] = useState('Annual Eye Checkup');
  const [fuDate, setFuDate] = useState(new Date().toISOString().slice(0, 10));
  const [fuNotes, setFuNotes] = useState('');

  const [aiPrompt, setAiPrompt] = useState('Invite for annual eye checkup and 10% loyalty frame upgrade');
  const [aiDraft, setAiDraft] = useState('');
  const [aiInfo, setAiInfo] = useState('');

  const load = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const data = await storeApi.getCustomerProfile(id);
      setProfile(data);
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Customer not found' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [id]);

  if (loading) return <LoadingState label="Loading customer 360° profile…" />;
  if (!profile) return <AlertBanner tone="error" message="Customer record not found." />;

  const { customer } = profile;

  const handleGroupChange = async (newGroup: string) => {
    await storeApi.updateCustomer(customer.id, { group_tag: newGroup });
    setAlert({ tone: 'success', text: `Moved ${customer.full_name} to group "${newGroup}".` });
    await load();
  };

  const handleAddFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!famName.trim()) return;
    await storeApi.addFamilyMember(customer.id, famName, famRel);
    setFamName('');
    await load();
  };

  const handleAddFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    await storeApi.addFollowup(customer.id, fuType, fuDate, fuNotes);
    setFuNotes('');
    await load();
  };

  const handleGenerateAi = async () => {
    const context = `Group: ${customer.group_tag}, Loyalty: ${customer.loyalty_points} pts, Notes: ${customer.notes}`;
    const res = await storeApi.generateAiDraft(customer.full_name, context, aiPrompt);
    setAiDraft(res.draft);
    setAiInfo(
      res.configured
        ? `Generated via ${res.provider}`
        : 'Template draft prepared. Connect your AI key on the messaging server for full AI personalization.'
    );
  };

  const waUrl = `https://wa.me/${customer.mobile.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}?text=${encodeURIComponent(
    aiDraft || `Hello ${customer.full_name}, greetings from OPTIVISION Opticals.`
  )}`;
  const mailtoUrl = `mailto:${customer.email}?subject=${encodeURIComponent('OPTIVISION Opticals Update')}&body=${encodeURIComponent(
    aiDraft || `Hello ${customer.full_name},\n\nThank you for visiting OPTIVISION Opticals.`
  )}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/customers" className="rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-xl font-bold text-slate-900">{customer.full_name}</h1>
            <p className="text-xs text-slate-500">
              {customer.customer_code} • {customer.mobile} • {customer.email || 'No email'} • {customer.city || '—'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={customer.group_tag}
            onChange={(e) => handleGroupChange(e.target.value)}
            className={`${inputCls} w-auto`}
          >
            {CUSTOMER_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
          <a href={waUrl} target="_blank" rel="noreferrer">
            <Button size="sm" variant="secondary">
              <MessageSquare className="h-3.5 w-3.5" /> WhatsApp
            </Button>
          </a>
          {customer.email && (
            <a href={mailtoUrl}>
              <Button size="sm" variant="secondary">
                <Mail className="h-3.5 w-3.5" /> Email
              </Button>
            </a>
          )}
        </div>
      </div>

      {alert && <AlertBanner tone={alert.tone} message={alert.text} onClose={() => setAlert(null)} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="CRM Snapshot">
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Segment Group</span>
              <Badge tone={statusTone(customer.group_tag)}>{customer.group_tag}</Badge>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Loyalty Points</span>
              <span className="font-semibold">{customer.loyalty_points} pts ({customer.loyalty_tier})</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Referral Code</span>
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{customer.referral_code}</code>
            </div>
            <div className="pt-2 text-xs text-slate-600">
              <p className="font-semibold text-slate-800">Notes</p>
              <p>{customer.notes || 'No CRM notes recorded.'}</p>
            </div>
          </div>
        </Card>

        <Card title="AI CRM Assistant Hook" subtitle="Draft personalized checkup or balance messages" className="lg:col-span-2">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <input
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Instruction for AI draft…"
                className={`${inputCls} flex-1`}
              />
              <Button type="button" size="sm" onClick={handleGenerateAi}>
                <Sparkles className="h-3.5 w-3.5" /> Draft Message
              </Button>
            </div>
            {aiInfo && <p className="text-xs text-blue-700">{aiInfo}</p>}
            {aiDraft && (
              <textarea
                rows={4}
                value={aiDraft}
                onChange={(e) => setAiDraft(e.target.value)}
                className={inputCls}
              />
            )}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Family Members">
          <form onSubmit={handleAddFamily} className="mb-3 flex gap-2">
            <input value={famName} onChange={(e) => setFamName(e.target.value)} placeholder="Member name" className={inputCls} />
            <input value={famRel} onChange={(e) => setFamRel(e.target.value)} placeholder="Relation" className={`${inputCls} w-32`} />
            <Button type="submit" size="sm">Add</Button>
          </form>
          <DataTable
            rows={profile.familyMembers}
            emptyTitle="No linked family members"
            columns={[
              { key: 'n', header: 'Name', render: (f) => f.full_name },
              { key: 'r', header: 'Relationship', render: (f) => f.relationship_type },
            ]}
          />
        </Card>

        <Card title="Follow-Up Reminders">
          <form onSubmit={handleAddFollowup} className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input value={fuType} onChange={(e) => setFuType(e.target.value)} placeholder="Follow-up type" className={inputCls} />
            <input type="date" value={fuDate} onChange={(e) => setFuDate(e.target.value)} className={inputCls} />
            <Button type="submit" size="sm">Schedule</Button>
          </form>
          <DataTable
            rows={profile.followups}
            emptyTitle="No follow-ups scheduled"
            columns={[
              { key: 't', header: 'Type', render: (f) => f.followup_type },
              { key: 'd', header: 'Due', render: (f) => formatDateIST(f.due_date) },
              {
                key: 's',
                header: 'Status',
                render: (f) => (
                  <button
                    onClick={() => storeApi.toggleFollowupDone(f.id, f.status === 'OPEN' ? 'DONE' : 'OPEN').then(load)}
                    className="cursor-pointer"
                  >
                    <Badge tone={statusTone(f.status)}>{f.status}</Badge>
                  </button>
                ),
              },
            ]}
          />
        </Card>
      </div>

      <Card title="Invoices & Payments">
        <DataTable
          rows={profile.invoices}
          emptyTitle="No invoices for this customer"
          columns={[
            { key: 'inv', header: 'Invoice #', render: (i) => i.invoice_number },
            { key: 'dt', header: 'Date', render: (i) => formatDateIST(i.invoice_date) },
            { key: 'tot', header: 'Total', align: 'right', render: (i) => formatINR(i.grand_total) },
            { key: 'bal', header: 'Balance', align: 'right', render: (i) => formatINR(i.balance_due) },
            { key: 'st', header: 'Status', render: (i) => <Badge tone={statusTone(i.payment_status)}>{i.payment_status}</Badge> },
          ]}
        />
      </Card>

      <Card title="Communication History">
        <DataTable
          rows={profile.communications}
          emptyTitle="No push messages sent yet"
          columns={[
            { key: 'dt', header: 'Timestamp', render: (l) => formatDateTimeIST(l.sent_at) },
            { key: 'ch', header: 'Channel', render: (l) => <Badge tone={statusTone(l.channel)}>{l.channel}</Badge> },
            { key: 'msg', header: 'Message', render: (l) => <span className="line-clamp-2 text-xs">{l.message_body}</span> },
            { key: 'st', header: 'Status', render: (l) => <Badge tone={statusTone(l.status)}>{l.status}</Badge> },
          ]}
        />
      </Card>
    </div>
  );
}
