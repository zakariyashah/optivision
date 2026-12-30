import { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateIST, formatINR } from '../lib/format';
import type { Invoice } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

export function InvoicesPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [payInv, setPayInv] = useState<Invoice | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState('UPI');

  const [cancelInv, setCancelInv] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [refundAmt, setRefundAmt] = useState('0');

  const load = async () => {
    setLoading(true);
    try {
      setInvoices(await api.get<Invoice[]>(`/invoices?q=${encodeURIComponent(q)}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load invoices');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const collectBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInv) return;
    try {
      await api.post('/payments', {
        customer_id: payInv.customer_id,
        invoice_id: payInv.id,
        order_id: payInv.order_id,
        payment_method: payMethod,
        payment_kind: 'BALANCE',
        amount: payAmt,
        idempotency_key: `bal-${payInv.id}-${Date.now()}`,
      });
      setPayInv(null);
      setSuccess('Balance payment collected.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment failed');
    }
  };

  const submitCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelInv) return;
    try {
      const res = await api.post<{ credit_note_number: string }>(`/invoices/${cancelInv.id}/cancel`, {
        reason: cancelReason,
        refund_amount: refundAmt,
        refund_method: 'UPI',
      });
      setCancelInv(null);
      setCancelReason('');
      setSuccess(`Invoice cancelled and Credit Note ${res.credit_note_number} issued.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancellation failed');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Invoices, Collections &amp; Credit Notes</h1>
        <p className="text-xs text-slate-500">Immutable GST invoices · Balance payments · Controlled cancellation &amp; refunds</p>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />
      <AlertBanner kind="success" message={success} onClose={() => setSuccess(null)} />

      <Card>
        <div className="mb-4 flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search invoice #, customer…" className={`${inputCls} max-w-md`} />
          <Button variant="secondary" onClick={load}>Search</Button>
        </div>

        {loading ? <LoadingState /> : (
          <DataTable
            rows={invoices}
            columns={[
              { header: 'Invoice #', render: (i) => <div><span className="font-semibold">{i.invoice_number}</span><p className="text-xs text-slate-500">{formatDateIST(i.invoice_date)}</p></div> },
              { header: 'Customer', render: (i) => i.customer_name },
              { header: 'Total / Paid', render: (i) => `${formatINR(i.grand_total)} / ${formatINR(i.amount_paid)}` },
              { header: 'Outstanding', render: (i) => formatINR(i.outstanding_amount) },
              { header: 'Status', render: (i) => <Badge tone={statusTone(i.status === 'CANCELLED' ? 'CANCELLED' : i.payment_status)}>{i.status === 'CANCELLED' ? 'CANCELLED' : i.payment_status}</Badge> },
              {
                header: 'Actions',
                render: (i) => (
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => api.downloadBlob(`/invoices/${i.id}/pdf`, `${i.invoice_number}.pdf`)}>
                      <Download className="h-3.5 w-3.5" /> A4
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => api.downloadBlob(`/invoices/${i.id}/pdf?thermal=true`, `${i.invoice_number}-thermal.pdf`)}>
                      <Printer className="h-3.5 w-3.5" /> 80mm
                    </Button>
                    {i.status === 'ISSUED' && parseFloat(i.outstanding_amount) > 0 && (
                      <Button size="sm" onClick={() => { setPayInv(i); setPayAmt(i.outstanding_amount); }}>Collect</Button>
                    )}
                    {i.status === 'ISSUED' && (
                      <Button size="sm" variant="danger" onClick={() => { setCancelInv(i); setRefundAmt(i.amount_paid); }}>Cancel</Button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Modal open={!!payInv} title={`Collect Balance — ${payInv?.invoice_number || ''}`} onClose={() => setPayInv(null)} maxWidth="max-w-md">
        <form onSubmit={collectBalance} className="space-y-3">
          <Field label="Amount (₹)"><input type="number" step="0.01" required value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className={inputCls} /></Field>
          <Field label="Method">
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className={inputCls}>
              <option value="UPI">UPI</option><option value="CASH">Cash</option><option value="CARD">Card</option><option value="BANK_TRANSFER">Bank Transfer</option>
            </select>
          </Field>
          <Button type="submit" className="w-full">Record Payment</Button>
        </form>
      </Modal>

      <Modal open={!!cancelInv} title={`Cancel Invoice & Issue Credit Note — ${cancelInv?.invoice_number || ''}`} onClose={() => setCancelInv(null)} maxWidth="max-w-md">
        <form onSubmit={submitCancel} className="space-y-3">
          <Field label="Cancellation Reason *"><input required value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} className={inputCls} /></Field>
          <Field label="Refund Amount (₹)"><input type="number" step="0.01" min={0} value={refundAmt} onChange={(e) => setRefundAmt(e.target.value)} className={inputCls} /></Field>
          <Button type="submit" variant="danger" className="w-full">Issue Credit Note &amp; Cancel</Button>
        </form>
      </Modal>
    </div>
  );
}
