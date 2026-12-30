import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, Mail, MessageSquare, Send, Sparkles, Users } from 'lucide-react';
import { CUSTOMER_GROUPS, storeApi } from '../lib/store';
import { formatDateTimeIST } from '../lib/format';
import type { Campaign, CommunicationLog, Customer } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, inputCls, statusTone } from '../components/ui';

const PUSH_TEMPLATES = [
  {
    id: 'checkup',
    label: 'Annual Eye Checkup Reminder',
    subject: 'Your Routine Eye Checkup Reminder — OPTIVISION Opticals',
    body: 'Hello {{customer_name}}, it has been a while since your last vision checkup at OPTIVISION Opticals. Reply YES or call us to book a complimentary digital eye test this week!',
  },
  {
    id: 'vip_offer',
    label: 'VIP Loyalty Exclusive Offer',
    subject: 'VIP Members Exclusive: 15% Off New Arrivals at OPTIVISION',
    body: 'Hello {{customer_name}}, as a valued VIP member of OPTIVISION Opticals, enjoy priority styling and 15% off our latest titanium & blue-cut frames this weekend.',
  },
  {
    id: 'balance',
    label: 'Pending Balance Reminder',
    subject: 'Payment Reminder — OPTIVISION Opticals',
    body: 'Hello {{customer_name}}, a quick reminder regarding your open invoice balance at OPTIVISION Opticals. Please pay at your convenience via UPI or in-store.',
  },
  {
    id: 'sunglasses',
    label: 'Sunglass Seasonal Collection',
    subject: 'Polarized UV400 Sunglasses — Fresh Arrivals at OPTIVISION',
    body: 'Hello {{customer_name}}, beat the glare with our newly arrived UV400 polarized driving & prescription sunglasses. Visit OPTIVISION Opticals for a personalized fitting!',
  },
];

export function CommunicationsPage() {
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [logs, setLogs] = useState<CommunicationLog[]>([]);

  const [targetGroup, setTargetGroup] = useState<string>(searchParams.get('group') || 'VIP');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [channel, setChannel] = useState<'WHATSAPP' | 'EMAIL' | 'BOTH'>('BOTH');
  const [campaignName, setCampaignName] = useState('');
  const [subject, setSubject] = useState(PUSH_TEMPLATES[1].subject);
  const [message, setMessage] = useState(PUSH_TEMPLATES[1].body);
  const [sending, setSending] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [alert, setAlert] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [c, camps, commLogs] = await Promise.all([
        storeApi.listCustomers(),
        storeApi.listCampaigns(),
        storeApi.listCommLogs(),
      ]);
      setCustomers(c);
      setCampaigns(camps);
      setLogs(commLogs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const groupMembers = useMemo(() => {
    return targetGroup === 'ALL' ? customers : customers.filter((c) => c.group_tag === targetGroup);
  }, [customers, targetGroup]);

  useEffect(() => {
    setSelectedIds(groupMembers.map((c) => c.id));
  }, [targetGroup, customers.length]);

  const selectedCustomers = useMemo(
    () => groupMembers.filter((c) => selectedIds.includes(c.id)),
    [groupMembers, selectedIds]
  );

  const toggleMember = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleAiDraft = async () => {
    setAiBusy(true);
    try {
      const res = await storeApi.generateAiDraft(
        '{{customer_name}}',
        `Target Customer Group: ${targetGroup} (${selectedCustomers.length} recipients), Channel: ${channel}`,
        `Write a crisp optical store outreach campaign for ${targetGroup} customers. Subject focus: ${subject}`
      );
      setMessage(res.draft);
      setAlert({
        tone: 'info',
        text: res.configured
          ? `AI campaign copy drafted via ${res.provider}.`
          : 'AI template hook generated draft (add GEMINI_API_KEY in server/.env for custom Gemini copy).',
      });
    } finally {
      setAiBusy(false);
    }
  };

  const handlePush = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCustomers.length === 0) {
      setAlert({ tone: 'error', text: 'Select at least one customer recipient in the target group.' });
      return;
    }
    setSending(true);
    setAlert(null);
    try {
      const res = await storeApi.pushGroupMessages({
        campaignName: campaignName || `${targetGroup} ${channel} Push`,
        targetGroup,
        recipients: selectedCustomers,
        channel,
        subject,
        message,
      });
      setAlert({
        tone: res.sentCount > 0 ? 'success' : 'info',
        text: `Batch processed: ${res.sentCount} sent, ${res.failedCount} pending/not configured. ${res.note}`,
      });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Push dispatch error' });
    } finally {
      setSending(false);
    }
  };

  if (loading) return <LoadingState label="Loading WhatsApp & Email Push Centre…" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">WhatsApp & Email Group Push</h1>
        <p className="text-xs text-slate-500">
          Target specific customer CRM groups or individuals for automated WhatsApp Cloud API & SMTP Email campaigns
        </p>
      </div>

      {alert && <AlertBanner tone={alert.tone} message={alert.text} onClose={() => setAlert(null)} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="1. Target Customer Group" subtitle={`${selectedCustomers.length} of ${groupMembers.length} opted-in selected`}>
          <div className="space-y-3">
            <Field label="Filter by CRM Group">
              <select value={targetGroup} onChange={(e) => setTargetGroup(e.target.value)} className={inputCls}>
                <option value="ALL">ALL Customers ({customers.length})</option>
                {CUSTOMER_GROUPS.map((g) => {
                  const count = customers.filter((c) => c.group_tag === g).length;
                  return (
                    <option key={g} value={g}>
                      {g} ({count})
                    </option>
                  );
                })}
              </select>
            </Field>

            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1 font-medium text-slate-700">
                <Users className="h-3.5 w-3.5" /> Group Members
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setSelectedIds(groupMembers.map((c) => c.id))} className="text-blue-700 hover:underline">
                  Select All
                </button>
                <button type="button" onClick={() => setSelectedIds([])} className="text-slate-500 hover:underline">
                  Clear
                </button>
              </div>
            </div>

            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {groupMembers.length === 0 ? (
                <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                  No customers currently assigned to "{targetGroup}". Assign groups in Customers (CRM).
                </p>
              ) : (
                groupMembers.map((c) => {
                  const waHref = `https://wa.me/${c.mobile.replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}?text=${encodeURIComponent(
                    message.replace(/\{\{customer_name\}\}/gi, c.full_name)
                  )}`;
                  const mailHref = `mailto:${c.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(
                    message.replace(/\{\{customer_name\}\}/gi, c.full_name)
                  )}`;
                  return (
                    <div key={c.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2 text-xs">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(c.id)}
                          onChange={() => toggleMember(c.id)}
                        />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-800">{c.full_name}</p>
                          <p className="truncate text-[11px] text-slate-500">{c.mobile} • {c.email || 'no email'}</p>
                        </div>
                      </label>
                      <div className="flex gap-1">
                        {c.whatsapp_opt_in && (
                          <a href={waHref} target="_blank" rel="noreferrer" title="Manual WhatsApp launch" className="rounded p-1 text-emerald-700 hover:bg-emerald-50">
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {c.email && c.email_opt_in && (
                          <a href={mailHref} title="Manual Email launch" className="rounded p-1 text-blue-700 hover:bg-blue-50">
                            <Mail className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </Card>

        <Card title="2. Compose & Auto-Push Campaign" className="lg:col-span-2">
          <form onSubmit={handlePush} className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {PUSH_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setSubject(tpl.subject);
                    setMessage(tpl.body);
                  }}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-800"
                >
                  {tpl.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Campaign Title">
                <input
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder={`${targetGroup} Outreach`}
                  className={inputCls}
                />
              </Field>
              <Field label="Push Channel">
                <select value={channel} onChange={(e) => setChannel(e.target.value as 'WHATSAPP' | 'EMAIL' | 'BOTH')} className={inputCls}>
                  <option value="BOTH">Both WhatsApp + Email</option>
                  <option value="WHATSAPP">WhatsApp Business Only</option>
                  <option value="EMAIL">Email Only (SMTP)</option>
                </select>
              </Field>
            </div>

            {(channel === 'EMAIL' || channel === 'BOTH') && (
              <Field label="Email Subject" required>
                <input required value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls} />
              </Field>
            )}

            <Field label="Message Body (supports {{customer_name}})" required>
              <textarea required rows={5} value={message} onChange={(e) => setMessage(e.target.value)} className={inputCls} />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button type="button" variant="secondary" onClick={handleAiDraft} disabled={aiBusy}>
                <Sparkles className="h-4 w-4" /> {aiBusy ? 'Drafting…' : 'AI Draft Copy'}
              </Button>
              <Button type="submit" disabled={sending || selectedCustomers.length === 0}>
                <Send className="h-4 w-4" />
                {sending ? 'Dispatching Batch…' : `Auto-Push to ${selectedCustomers.length} Customer(s)`}
              </Button>
            </div>
          </form>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Recent Push Campaigns">
          <DataTable
            rows={campaigns.slice(0, 10)}
            emptyTitle="No push campaigns run yet"
            columns={[
              { key: 'n', header: 'Campaign', render: (c) => <div><p className="font-semibold">{c.name}</p><p className="text-xs text-slate-500">Group: {c.target_group}</p></div> },
              { key: 'ch', header: 'Channel', render: (c) => <Badge tone={statusTone(c.channel)}>{c.channel}</Badge> },
              { key: 'cnt', header: 'Sent / Total', render: (c) => `${c.sent_count} / ${c.recipient_count}` },
              { key: 'st', header: 'Status', render: (c) => <Badge tone={statusTone(c.status)}>{c.status}</Badge> },
            ]}
          />
        </Card>

        <Card title="Message Delivery Logs" action={<MessageSquare className="h-4 w-4 text-blue-700" />}>
          <DataTable
            rows={logs.slice(0, 15)}
            emptyTitle="No communication logs yet"
            columns={[
              { key: 'd', header: 'Time', render: (l) => <span className="text-xs">{formatDateTimeIST(l.sent_at)}</span> },
              { key: 'c', header: 'Recipient', render: (l) => <div><p className="font-medium text-xs">{l.customer_name}</p><p className="text-[11px] text-slate-500">{l.recipient}</p></div> },
              { key: 'ch', header: 'Channel', render: (l) => <Badge tone={statusTone(l.channel)}>{l.channel}</Badge> },
              {
                key: 'st',
                header: 'Result',
                render: (l) => (
                  <div>
                    <Badge tone={statusTone(l.status)}>{l.status}</Badge>
                    {l.error_message && <p className="mt-0.5 max-w-[180px] truncate text-[10px] text-red-600" title={l.error_message}>{l.error_message}</p>}
                  </div>
                ),
              },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
