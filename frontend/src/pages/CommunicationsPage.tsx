import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, ExternalLink, Mail, MessageSquare, Send, Sparkles, Users } from 'lucide-react';
import { CUSTOMER_GROUPS, storeApi } from '../lib/store';
import { formatDateTimeIST } from '../lib/format';
import type { Campaign, CommunicationLog, Customer } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

const PUSH_TEMPLATES = [
  {
    id: 'all_update',
    label: 'General Store Offer (All)',
    subject: 'Special Offer & Eyewear Arrivals at OPTIVISION Opticals',
    body: 'Hello {{customer_name}}, visit OPTIVISION Opticals this week for our latest frames, UV sunglasses & complimentary vision checkup!',
  },
  {
    id: 'checkup',
    label: 'Annual Eye Checkup Reminder',
    subject: 'Your Routine Eye Checkup Reminder — OPTIVISION Opticals',
    body: 'Hello {{customer_name}}, it has been a while since your last vision checkup at OPTIVISION Opticals. Reply YES or call us to book a complimentary digital eye test this week!',
  },
  {
    id: 'vip_offer',
    label: 'VIP Loyalty Exclusive',
    subject: 'VIP Members Exclusive: 15% Off New Arrivals at OPTIVISION',
    body: 'Hello {{customer_name}}, as a valued VIP member of OPTIVISION Opticals, enjoy priority styling and 15% off our latest titanium & blue-cut frames this weekend.',
  },
  {
    id: 'balance',
    label: 'Pending Balance Reminder',
    subject: 'Payment Reminder — OPTIVISION Opticals',
    body: 'Hello {{customer_name}}, a quick reminder regarding your open invoice balance at OPTIVISION Opticals. Please pay at your convenience via UPI or in-store.',
  },
];

function formatWaLink(mobile: string, text: string): string {
  const digits = mobile.replace(/\D/g, '');
  const e164 = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${e164}?text=${encodeURIComponent(text)}`;
}

export function CommunicationsPage() {
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [logs, setLogs] = useState<CommunicationLog[]>([]);

  const [targetGroup, setTargetGroup] = useState<string>(searchParams.get('group') || 'ALL');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [channel, setChannel] = useState<'WHATSAPP' | 'EMAIL' | 'BOTH'>('BOTH');
  const [campaignName, setCampaignName] = useState('');
  const [subject, setSubject] = useState(PUSH_TEMPLATES[0].subject);
  const [message, setMessage] = useState(PUSH_TEMPLATES[0].body);
  const [sending, setSending] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [alert, setAlert] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);

  // WhatsApp Push-to-All Interactive Batch Queue
  const [waQueueOpen, setWaQueueOpen] = useState(false);
  const [waDispatchedIds, setWaDispatchedIds] = useState<string[]>([]);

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
      const matched = targetGroup === 'ALL' ? c : c.filter((cust) => cust.group_tag === targetGroup);
      setSelectedIds(matched.map((cust) => cust.id));
    } finally {
      setLoading(false);
    }
  };

  const refreshHistory = async () => {
    const [camps, commLogs] = await Promise.all([storeApi.listCampaigns(), storeApi.listCommLogs()]);
    setCampaigns(camps);
    setLogs(commLogs);
  };

  useEffect(() => {
    load();
  }, []);

  const groupMembers = useMemo(() => {
    return targetGroup === 'ALL' ? customers : customers.filter((c) => c.group_tag === targetGroup);
  }, [customers, targetGroup]);

  useEffect(() => {
    setSelectedIds(groupMembers.map((c) => c.id));
  }, [targetGroup, customers]);

  const selectedCustomers = useMemo(
    () => groupMembers.filter((c) => selectedIds.includes(c.id)),
    [groupMembers, selectedIds]
  );

  const eligibleWhatsApp = useMemo(
    () => selectedCustomers.filter((c) => c.whatsapp_opt_in && c.mobile.trim().length >= 8),
    [selectedCustomers]
  );

  const eligibleEmail = useMemo(
    () => selectedCustomers.filter((c) => c.email_opt_in && c.email.includes('@')),
    [selectedCustomers]
  );

  const toggleMember = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleAiDraft = async () => {
    setAiBusy(true);
    try {
      const res = await storeApi.generateAiDraft(
        '{{customer_name}}',
        `Target Group: ${targetGroup} (${selectedCustomers.length} customers), Channel: ${channel}`,
        `Write a crisp optical store outreach campaign for ${targetGroup} customers. Subject focus: ${subject}`
      );
      setMessage(res.draft);
      setAlert({
        tone: 'info',
        text: res.configured
          ? `AI campaign copy drafted via ${res.provider}.`
          : 'Campaign template drafted. Connect an AI API key on the server for custom copy generation.',
      });
    } finally {
      setAiBusy(false);
    }
  };

  const handleEmailAllDirect = async () => {
    if (eligibleEmail.length === 0) {
      setAlert({ tone: 'error', text: 'None of the selected customers have an email address opted in.' });
      return;
    }
    const bccList = eligibleEmail.map((c) => c.email.trim()).join(',');
    const bodyText =
      eligibleEmail.length === 1
        ? message.replace(/\{\{customer_name\}\}/gi, eligibleEmail[0].full_name)
        : message.replace(/\{\{customer_name\}\}/gi, 'Valued Customer');

    const mailtoUrl = `mailto:?bcc=${encodeURIComponent(bccList)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyText)}`;
    const a = document.createElement('a');
    a.href = mailtoUrl;
    document.body.appendChild(a);
    a.click();
    a.remove();

    await storeApi.recordManualPushLogs({
      campaignName: campaignName || `${targetGroup} Email All (${eligibleEmail.length})`,
      targetGroup,
      channel: 'EMAIL',
      subject,
      message,
      entries: eligibleEmail.map((c) => ({ customer: c, recipient: c.email, status: 'SENT' })),
    });
    setAlert({
      tone: 'success',
      text: `Opened batch email draft to ${eligibleEmail.length} recipient(s) via BCC and logged campaign.`,
    });
    await refreshHistory();
  };

  const openWaQueue = () => {
    if (eligibleWhatsApp.length === 0) {
      setAlert({ tone: 'error', text: 'None of the selected customers have a WhatsApp-eligible mobile number.' });
      return;
    }
    setWaDispatchedIds([]);
    setWaQueueOpen(true);
  };

  const sendWaCustomer = async (cust: Customer) => {
    const personalized = message.replace(/\{\{customer_name\}\}/gi, cust.full_name);
    window.open(formatWaLink(cust.mobile, personalized), '_blank', 'noopener,noreferrer');
    if (!waDispatchedIds.includes(cust.id)) {
      setWaDispatchedIds((prev) => [...prev, cust.id]);
      await storeApi.recordManualPushLogs({
        campaignName: campaignName || `${targetGroup} WhatsApp Push`,
        targetGroup,
        channel: 'WHATSAPP',
        subject: '',
        message,
        entries: [{ customer: cust, recipient: cust.mobile, status: 'SENT' }],
      });
      await refreshHistory();
    }
  };

  const sendNextWa = async () => {
    const next = eligibleWhatsApp.find((c) => !waDispatchedIds.includes(c.id));
    if (next) await sendWaCustomer(next);
  };

  const handleServerAutoPush = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedCustomers.length === 0) {
      setAlert({ tone: 'error', text: 'Select at least one customer recipient.' });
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
        text: `Automated dispatch: ${res.sentCount} sent, ${res.failedCount} pending/manual. ${res.note}`,
      });
      await refreshHistory();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Push dispatch error' });
    } finally {
      setSending(false);
    }
  };

  if (loading) return <LoadingState label="Loading WhatsApp & Email Push Centre…" />;

  const pendingWaCount = eligibleWhatsApp.filter((c) => !waDispatchedIds.includes(c.id)).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">WhatsApp & Email Push (All & Groups)</h1>
          <p className="text-xs text-slate-500">
            Send announcements, eye-checkup reminders & offers to ALL customers or specific CRM groups via Email BCC, WhatsApp Batch Queue, or automated API
          </p>
        </div>
        <Button
          size="sm"
          variant={targetGroup === 'ALL' ? 'primary' : 'secondary'}
          onClick={() => setTargetGroup('ALL')}
        >
          <Users className="h-4 w-4" /> Select ALL Customers ({customers.length})
        </Button>
      </div>

      {alert && <AlertBanner tone={alert.tone} message={alert.text} onClose={() => setAlert(null)} />}

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setTargetGroup('ALL')}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
            targetGroup === 'ALL' ? 'bg-blue-700 text-white' : 'border border-slate-200 bg-white text-slate-700'
          }`}
        >
          ALL ({customers.length})
        </button>
        {CUSTOMER_GROUPS.map((g) => {
          const count = customers.filter((c) => c.group_tag === g).length;
          return (
            <button
              key={g}
              type="button"
              onClick={() => setTargetGroup(g)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                targetGroup === g ? 'bg-blue-700 text-white' : 'border border-slate-200 bg-white text-slate-700'
              }`}
            >
              {g} ({count})
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card
          title="1. Target Recipients"
          subtitle={`${selectedCustomers.length} selected • ${eligibleWhatsApp.length} WhatsApp • ${eligibleEmail.length} Email`}
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">Group: {targetGroup}</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setSelectedIds(groupMembers.map((c) => c.id))} className="text-blue-700 hover:underline">
                  Select All
                </button>
                <button type="button" onClick={() => setSelectedIds([])} className="text-slate-500 hover:underline">
                  Clear
                </button>
              </div>
            </div>

            <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
              {groupMembers.length === 0 ? (
                <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                  No customers currently assigned to "{targetGroup}".
                </p>
              ) : (
                groupMembers.map((c) => {
                  const personalized = message.replace(/\{\{customer_name\}\}/gi, c.full_name);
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
                          <a
                            href={formatWaLink(c.mobile, personalized)}
                            target="_blank"
                            rel="noreferrer"
                            title="Open WhatsApp"
                            className="rounded p-1 text-emerald-700 hover:bg-emerald-50"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {c.email && c.email_opt_in && (
                          <a
                            href={`mailto:${c.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(personalized)}`}
                            title="Open Email"
                            className="rounded p-1 text-blue-700 hover:bg-blue-50"
                          >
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

        <Card title="2. Compose & Push to All / Group" className="lg:col-span-2">
          <form onSubmit={handleServerAutoPush} className="space-y-4">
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
              <Field label="Auto-Push Channel">
                <select value={channel} onChange={(e) => setChannel(e.target.value as 'WHATSAPP' | 'EMAIL' | 'BOTH')} className={inputCls}>
                  <option value="BOTH">Both WhatsApp + Email</option>
                  <option value="WHATSAPP">WhatsApp Business Only</option>
                  <option value="EMAIL">Email Only</option>
                </select>
              </Field>
            </div>

            <Field label="Email Subject" required>
              <input required value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls} />
            </Field>

            <Field label="Message Body (supports {{customer_name}})" required>
              <textarea required rows={5} value={message} onChange={(e) => setMessage(e.target.value)} className={inputCls} />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <Button type="button" variant="secondary" onClick={handleAiDraft} disabled={aiBusy}>
                <Sparkles className="h-4 w-4" /> {aiBusy ? 'Drafting…' : 'AI Draft Copy'}
              </Button>

              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={handleEmailAllDirect} disabled={eligibleEmail.length === 0}>
                  <Mail className="h-4 w-4 text-blue-700" /> Email All ({eligibleEmail.length})
                </Button>
                <Button type="button" variant="secondary" onClick={openWaQueue} disabled={eligibleWhatsApp.length === 0}>
                  <MessageSquare className="h-4 w-4 text-emerald-700" /> WhatsApp Push All ({eligibleWhatsApp.length})
                </Button>
                <Button type="submit" disabled={sending || selectedCustomers.length === 0}>
                  <Send className="h-4 w-4" />
                  {sending ? 'Dispatching…' : `Auto-Push Server (${selectedCustomers.length})`}
                </Button>
              </div>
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

      <Modal open={waQueueOpen} onClose={() => setWaQueueOpen(false)} title={`WhatsApp Push-to-All Queue (${eligibleWhatsApp.length} Customers)`} size="lg">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-xs">
            <span>
              Sent: <strong>{waDispatchedIds.length}</strong> / {eligibleWhatsApp.length} ({pendingWaCount} remaining)
            </span>
            <Button size="sm" onClick={sendNextWa} disabled={pendingWaCount === 0}>
              <ExternalLink className="h-3.5 w-3.5" />
              {pendingWaCount > 0 ? `Send Next in WhatsApp (${pendingWaCount} left)` : 'All Customers Opened'}
            </Button>
          </div>

          <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
            {eligibleWhatsApp.map((c) => {
              const done = waDispatchedIds.includes(c.id);
              const personalized = message.replace(/\{\{customer_name\}\}/gi, c.full_name);
              return (
                <div key={c.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-900">{c.full_name} ({c.mobile})</p>
                    <p className="mt-0.5 line-clamp-2 text-slate-500">{personalized}</p>
                  </div>
                  {done ? (
                    <Badge tone="emerald">
                      <CheckCircle2 className="mr-1 h-3 w-3" /> SENT
                    </Badge>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => sendWaCustomer(c)}>
                      <ExternalLink className="h-3.5 w-3.5" /> Send
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </Modal>
    </div>
  );
}
