import React, { useEffect, useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { storeApi } from '../lib/store';
import { formatDateIST, formatINR } from '../lib/format';
import type { Customer, Invoice, Payment, Prescription } from '../types';
import { Badge, Button, Card, DataTable, LoadingState, inputCls, statusTone } from '../components/ui';

type ReportTab = 'SALES' | 'OUTSTANDING' | 'PAYMENTS' | 'CUSTOMERS' | 'PRESCRIPTIONS';

export function ReportsPage() {
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ReportTab>('SALES');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);

  useEffect(() => {
    Promise.all([
      storeApi.listInvoices(),
      storeApi.listPayments(),
      storeApi.listCustomers(),
      storeApi.listPrescriptions(),
    ]).then(([i, p, c, rx]) => {
      setInvoices(i);
      setPayments(p);
      setCustomers(c);
      setPrescriptions(rx);
      setLoading(false);
    });
  }, []);

  const filteredInvoices = useMemo(
    () =>
      invoices.filter((i) => {
        if (fromDate && i.invoice_date < fromDate) return false;
        if (toDate && i.invoice_date > toDate) return false;
        return true;
      }),
    [invoices, fromDate, toDate]
  );

  const summary = useMemo(() => {
    const active = filteredInvoices.filter((i) => i.status !== 'CANCELLED');
    return {
      grossSales: active.reduce((a, i) => a + parseFloat(i.grand_total), 0),
      taxCollected: active.reduce((a, i) => a + parseFloat(i.tax_total), 0),
      outstanding: active.reduce((a, i) => a + parseFloat(i.balance_due), 0),
      cancelled: filteredInvoices.filter((i) => i.status === 'CANCELLED').length,
    };
  }, [filteredInvoices]);

  const exportCsv = () => {
    let headers: string[] = [];
    let rows: (string | number)[][] = [];
    if (tab === 'SALES' || tab === 'OUTSTANDING') {
      const target = tab === 'OUTSTANDING' ? filteredInvoices.filter((i) => i.status !== 'CANCELLED' && parseFloat(i.balance_due) > 0) : filteredInvoices;
      headers = ['Invoice', 'Date', 'Customer', 'Taxable', 'GST', 'Total', 'Paid', 'Balance', 'Status'];
      rows = target.map((i) => [i.invoice_number, i.invoice_date, i.customer_name, i.subtotal_taxable, i.tax_total, i.grand_total, i.amount_paid, i.balance_due, i.status]);
    } else if (tab === 'PAYMENTS') {
      headers = ['Receipt', 'Date', 'Customer', 'Method', 'Amount', 'Status'];
      rows = payments.map((p) => [p.receipt_number, p.payment_date.slice(0, 10), p.customer_name, p.payment_method, p.amount, p.status]);
    } else if (tab === 'CUSTOMERS') {
      headers = ['Code', 'Name', 'Mobile', 'Email', 'Group', 'Points', 'Tier'];
      rows = customers.map((c) => [c.customer_code, c.full_name, c.mobile, c.email, c.group_tag, c.loyalty_points, c.loyalty_tier]);
    } else {
      headers = ['Rx Code', 'Patient', 'Doctor', 'Exam Date', 'Version'];
      rows = prescriptions.map((r) => [r.prescription_code, r.customer_name, r.prescribing_professional, r.examination_date, r.current_version]);
    }
    const csv = [headers, ...rows].map((r) => r.map((x) => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `optivision-report-${tab.toLowerCase()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (loading) return <LoadingState label="Generating store reports…" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Reports & Exports</h1>
          <p className="text-xs text-slate-500">Live sales, GST tax, outstanding balances, payments & clinical registers</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={exportCsv}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
          <Button size="sm" variant="secondary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card><p className="text-xs text-slate-500">Net Sales (Excl. Cancelled)</p><p className="mt-1 text-xl font-bold">{formatINR(summary.grossSales)}</p></Card>
        <Card><p className="text-xs text-slate-500">GST Collected</p><p className="mt-1 text-xl font-bold">{formatINR(summary.taxCollected)}</p></Card>
        <Card><p className="text-xs text-slate-500">Customer Outstanding</p><p className="mt-1 text-xl font-bold">{formatINR(summary.outstanding)}</p></Card>
        <Card><p className="text-xs text-slate-500">Cancelled Invoices</p><p className="mt-1 text-xl font-bold">{summary.cancelled}</p></Card>
      </div>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(['SALES', 'OUTSTANDING', 'PAYMENTS', 'CUSTOMERS', 'PRESCRIPTIONS'] as ReportTab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === t ? 'bg-blue-700 text-white' : 'border border-slate-200 bg-white text-slate-700'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={inputCls} />
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={inputCls} />
          </div>
        </div>

        {(tab === 'SALES' || tab === 'OUTSTANDING') && (
          <DataTable
            rows={tab === 'OUTSTANDING' ? filteredInvoices.filter((i) => i.status !== 'CANCELLED' && parseFloat(i.balance_due) > 0) : filteredInvoices}
            emptyTitle="No matching invoice rows"
            columns={[
              { key: 'num', header: 'Invoice #', render: (i) => i.invoice_number },
              { key: 'd', header: 'Date', render: (i) => formatDateIST(i.invoice_date) },
              { key: 'c', header: 'Customer', render: (i) => i.customer_name },
              { key: 'gst', header: 'GST', align: 'right', render: (i) => formatINR(i.tax_total) },
              { key: 'tot', header: 'Total', align: 'right', render: (i) => formatINR(i.grand_total) },
              { key: 'bal', header: 'Balance', align: 'right', render: (i) => formatINR(i.balance_due) },
              { key: 's', header: 'Status', render: (i) => <Badge tone={statusTone(i.status === 'CANCELLED' ? 'CANCELLED' : i.payment_status)}>{i.status === 'CANCELLED' ? 'CANCELLED' : i.payment_status}</Badge> },
            ]}
          />
        )}

        {tab === 'PAYMENTS' && (
          <DataTable
            rows={payments}
            emptyTitle="No payment entries"
            columns={[
              { key: 'r', header: 'Receipt #', render: (p) => p.receipt_number },
              { key: 'd', header: 'Date', render: (p) => formatDateIST(p.payment_date) },
              { key: 'c', header: 'Customer', render: (p) => p.customer_name },
              { key: 'm', header: 'Method', render: (p) => p.payment_method },
              { key: 'a', header: 'Amount', align: 'right', render: (p) => formatINR(p.amount) },
            ]}
          />
        )}

        {tab === 'CUSTOMERS' && (
          <DataTable
            rows={customers}
            emptyTitle="No customer records"
            columns={[
              { key: 'id', header: 'Code', render: (c) => c.customer_code },
              { key: 'n', header: 'Customer', render: (c) => c.full_name },
              { key: 'g', header: 'Group', render: (c) => <Badge tone={statusTone(c.group_tag)}>{c.group_tag}</Badge> },
              { key: 'p', header: 'Points', align: 'right', render: (c) => c.loyalty_points },
              { key: 't', header: 'Tier', render: (c) => c.loyalty_tier },
            ]}
          />
        )}

        {tab === 'PRESCRIPTIONS' && (
          <DataTable
            rows={prescriptions}
            emptyTitle="No prescriptions"
            columns={[
              { key: 'r', header: 'Rx #', render: (r) => r.prescription_code },
              { key: 'c', header: 'Patient', render: (r) => r.customer_name },
              { key: 'd', header: 'Optometrist', render: (r) => r.prescribing_professional },
              { key: 'dt', header: 'Exam Date', render: (r) => formatDateIST(r.examination_date) },
              { key: 'v', header: 'Latest Ver', render: (r) => `v${r.current_version}` },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
