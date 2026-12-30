import React, { useEffect, useState } from 'react';
import { Ban, CreditCard, Download, Printer, Search } from 'lucide-react';
import { storeApi } from '../lib/store';
import { formatDateIST, formatDateTimeIST, formatINR } from '../lib/format';
import type { CreditNote, Invoice, Payment } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

export function InvoicesPage() {
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'INVOICES' | 'PAYMENTS' | 'CREDIT_NOTES'>('INVOICES');
  const [q, setQ] = useState('');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [creditNotes, setCreditNotes] = useState<CreditNote[]>([]);
  const [alert, setAlert] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const [payInv, setPayInv] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER'>('UPI');

  const [cancelInv, setCancelInv] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [invs, pays, cns] = await Promise.all([
        storeApi.listInvoices(q),
        storeApi.listPayments(),
        storeApi.listCreditNotes(),
      ]);
      setInvoices(invs);
      setPayments(pays);
      setCreditNotes(cns);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCollectBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInv) return;
    try {
      await storeApi.collectBalance(payInv.id, payInv.customer_id, payInv.customer_name, payMethod, parseFloat(payAmount));
      setPayInv(null);
      setAlert({ tone: 'success', text: `Collected balance for ${payInv.invoice_number}.` });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Payment failed' });
    }
  };

  const handleCancelInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelInv) return;
    try {
      const cn = await storeApi.cancelInvoice(cancelInv.id, cancelReason);
      setCancelInv(null);
      setCancelReason('');
      setAlert({ tone: 'success', text: `Invoice cancelled and Credit Note ${cn.credit_note_number} issued.` });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Cancellation failed' });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Invoices, Payments & Refunds</h1>
          <p className="text-xs text-slate-500">Tax invoices, balance collection, credit notes & thermal/A4 PDF receipts</p>
        </div>
        <div className="flex gap-2">
          {(['INVOICES', 'PAYMENTS', 'CREDIT_NOTES'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                tab === t ? 'bg-blue-700 text-white' : 'border border-slate-200 bg-white text-slate-700'
              }`}
            >
              {t.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {alert && <AlertBanner tone={alert.tone} message={alert.text} onClose={() => setAlert(null)} />}

      <Card>
        {tab === 'INVOICES' && (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                load();
              }}
              className="mb-4 flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search invoice number or customer…"
                  className={`${inputCls} pl-9`}
                />
              </div>
              <Button type="submit" size="sm" variant="secondary">Search</Button>
            </form>

            {loading ? (
              <LoadingState label="Loading invoices…" />
            ) : (
              <DataTable
                rows={invoices}
                emptyTitle="No invoices issued"
                columns={[
                  { key: 'num', header: 'Invoice #', render: (i) => <span className="font-semibold">{i.invoice_number}</span> },
                  { key: 'dt', header: 'Date', render: (i) => formatDateIST(i.invoice_date) },
                  { key: 'c', header: 'Customer', render: (i) => i.customer_name },
                  { key: 'tot', header: 'Total', align: 'right', render: (i) => formatINR(i.grand_total) },
                  { key: 'bal', header: 'Balance', align: 'right', render: (i) => formatINR(i.balance_due) },
                  {
                    key: 'st',
                    header: 'Status',
                    render: (i) => (
                      <Badge tone={statusTone(i.status === 'CANCELLED' ? 'CANCELLED' : i.payment_status)}>
                        {i.status === 'CANCELLED' ? 'CANCELLED' : i.payment_status}
                      </Badge>
                    ),
                  },
                  {
                    key: 'act',
                    header: 'Actions',
                    render: (i) => (
                      <div className="flex flex-wrap gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => storeApi.downloadInvoicePdf(i, false)}>
                          <Download className="h-3.5 w-3.5" /> A4
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => storeApi.downloadInvoicePdf(i, true)}>
                          <Printer className="h-3.5 w-3.5" /> 80mm
                        </Button>
                        {i.status !== 'CANCELLED' && parseFloat(i.balance_due) > 0 && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setPayInv(i);
                              setPayAmount(i.balance_due);
                            }}
                          >
                            <CreditCard className="h-3.5 w-3.5" /> Collect
                          </Button>
                        )}
                        {i.status !== 'CANCELLED' && (
                          <Button size="sm" variant="danger" onClick={() => setCancelInv(i)}>
                            <Ban className="h-3.5 w-3.5" /> Cancel
                          </Button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </>
        )}

        {tab === 'PAYMENTS' && (
          <DataTable
            rows={payments}
            emptyTitle="No payment receipts recorded"
            columns={[
              { key: 'r', header: 'Receipt #', render: (p) => p.receipt_number },
              { key: 'd', header: 'Date & Time', render: (p) => formatDateTimeIST(p.payment_date) },
              { key: 'c', header: 'Customer', render: (p) => p.customer_name },
              { key: 'm', header: 'Method', render: (p) => p.payment_method },
              { key: 'a', header: 'Amount', align: 'right', render: (p) => formatINR(p.amount) },
              { key: 's', header: 'Status', render: (p) => <Badge tone={statusTone(p.status)}>{p.status}</Badge> },
            ]}
          />
        )}

        {tab === 'CREDIT_NOTES' && (
          <DataTable
            rows={creditNotes}
            emptyTitle="No credit notes / refunds issued"
            columns={[
              { key: 'cn', header: 'Credit Note #', render: (c) => c.credit_note_number },
              { key: 'inv', header: 'Invoice #', render: (c) => c.invoice_number },
              { key: 'c', header: 'Customer', render: (c) => c.customer_name },
              { key: 'a', header: 'Amount', align: 'right', render: (c) => formatINR(c.amount) },
              { key: 'r', header: 'Reason', render: (c) => c.reason },
              { key: 'd', header: 'Issued At', render: (c) => formatDateTimeIST(c.issued_at) },
            ]}
          />
        )}
      </Card>

      <Modal open={Boolean(payInv)} onClose={() => setPayInv(null)} title={`Collect Balance — ${payInv?.invoice_number || ''}`}>
        <form onSubmit={handleCollectBalance} className="space-y-3">
          <Field label="Payment Method">
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER')} className={inputCls}>
              <option value="UPI">UPI</option>
              <option value="CASH">Cash</option>
              <option value="CARD">Card</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
            </select>
          </Field>
          <Field label="Amount (INR)" required>
            <input type="number" step="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPayInv(null)}>Cancel</Button>
            <Button type="submit">Record Payment</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(cancelInv)} onClose={() => setCancelInv(null)} title={`Cancel Invoice & Issue Credit Note — ${cancelInv?.invoice_number || ''}`}>
        <form onSubmit={handleCancelInvoice} className="space-y-3">
          <p className="text-xs text-slate-600">Completed invoices are never deleted silently; cancelling generates an immutable Credit Note.</p>
          <Field label="Cancellation / Refund Reason" required>
            <textarea required rows={2} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCancelInv(null)}>Back</Button>
            <Button type="submit" variant="danger">Confirm Cancel & Issue Credit Note</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
