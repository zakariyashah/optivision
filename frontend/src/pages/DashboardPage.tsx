import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CreditCard, Eye, FileText, IndianRupee, MessageSquare, Users } from 'lucide-react';
import { storeApi } from '../lib/store';
import { formatDateIST, formatINR } from '../lib/format';
import type { Customer, Invoice, Payment, Prescription } from '../types';
import { Badge, Button, Card, DataTable, LoadingState, inputCls, statusTone } from '../components/ui';

type PresetRange = 'TODAY' | 'YESTERDAY' | '7D' | '30D' | 'THIS_MONTH' | 'ALL' | 'CUSTOM';

const PIE_COLORS = ['#1d4ed8', '#059669', '#d97706', '#6366f1'];

export function DashboardPage() {
  const [loading, setLoading] = useState(true);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);

  const [range, setRange] = useState<PresetRange>('30D');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  useEffect(() => {
    Promise.all([
      storeApi.listInvoices(),
      storeApi.listPayments(),
      storeApi.listCustomers(),
      storeApi.listPrescriptions(),
    ]).then(([invs, pays, custs, rxs]) => {
      setInvoices(invs);
      setPayments(pays);
      setCustomers(custs);
      setPrescriptions(rxs);
      setLoading(false);
    });
  }, []);

  const dateBounds = useMemo(() => {
    const now = new Date();
    const ymd = (d: Date) => d.toISOString().slice(0, 10);
    if (range === 'ALL') return { start: '1970-01-01', end: '2999-12-31' };
    if (range === 'TODAY') return { start: ymd(now), end: ymd(now) };
    if (range === 'YESTERDAY') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return { start: ymd(y), end: ymd(y) };
    }
    if (range === '7D') {
      const s = new Date(now);
      s.setDate(s.getDate() - 6);
      return { start: ymd(s), end: ymd(now) };
    }
    if (range === 'THIS_MONTH') {
      return { start: `${ymd(now).slice(0, 7)}-01`, end: ymd(now) };
    }
    if (range === 'CUSTOM') {
      return { start: fromDate || '1970-01-01', end: toDate || '2999-12-31' };
    }
    const s = new Date(now);
    s.setDate(s.getDate() - 29);
    return { start: ymd(s), end: ymd(now) };
  }, [range, fromDate, toDate]);

  const metrics = useMemo(() => {
    const activeInvoices = invoices.filter(
      (i) => i.status !== 'CANCELLED' && i.invoice_date >= dateBounds.start && i.invoice_date <= dateBounds.end
    );
    const totalSales = activeInvoices.reduce((a, i) => a + parseFloat(i.grand_total || '0'), 0);
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayRevenue = invoices
      .filter((i) => i.status !== 'CANCELLED' && i.invoice_date === todayStr)
      .reduce((a, i) => a + parseFloat(i.grand_total || '0'), 0);
    const outstanding = invoices
      .filter((i) => i.status !== 'CANCELLED')
      .reduce((a, i) => a + parseFloat(i.balance_due || '0'), 0);

    const periodPayments = payments.filter((p) => {
      const d = p.payment_date.slice(0, 10);
      return p.status === 'COMPLETED' && d >= dateBounds.start && d <= dateBounds.end;
    });
    const collections = periodPayments.reduce((a, p) => a + parseFloat(p.amount || '0'), 0);

    const newCustomers = customers.filter((c) => {
      const d = c.registered_at.slice(0, 10);
      return d >= dateBounds.start && d <= dateBounds.end;
    }).length;

    const dailyMap = new Map<string, number>();
    activeInvoices.forEach((i) => {
      dailyMap.set(i.invoice_date, (dailyMap.get(i.invoice_date) || 0) + parseFloat(i.grand_total || '0'));
    });
    const dailyChart = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, amount]) => ({ date: formatDateIST(date), amount: Math.round(amount) }));

    const methodMap = new Map<string, number>();
    periodPayments.forEach((p) => {
      methodMap.set(p.payment_method, (methodMap.get(p.payment_method) || 0) + parseFloat(p.amount || '0'));
    });
    const methodChart = Array.from(methodMap.entries()).map(([name, value]) => ({
      name,
      value: Math.round(value),
    }));

    return {
      todayRevenue,
      totalSales,
      collections,
      outstanding,
      invoiceCount: activeInvoices.length,
      totalCustomers: customers.length,
      newCustomers,
      prescriptionCount: prescriptions.length,
      dailyChart,
      methodChart,
      recentInvoices: invoices.slice(0, 6),
    };
  }, [invoices, payments, customers, prescriptions, dateBounds]);

  if (loading) return <LoadingState label="Loading store dashboard…" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Store Dashboard</h1>
          <p className="text-xs text-slate-500">Live sales, collections, prescriptions & CRM metrics</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['TODAY', 'YESTERDAY', '7D', '30D', 'THIS_MONTH', 'ALL', 'CUSTOM'] as PresetRange[]).map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                range === r
                  ? 'bg-blue-700 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {r === '7D' ? 'Last 7d' : r === '30D' ? 'Last 30d' : r.replace('_', ' ')}
            </button>
          ))}
          {range === 'CUSTOM' && (
            <div className="flex items-center gap-2">
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={inputCls} />
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={inputCls} />
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <KpiCard icon={IndianRupee} label="Today's Billed Revenue" value={formatINR(metrics.todayRevenue)} hint="Excludes cancelled invoices" />
        <KpiCard icon={FileText} label="Period Sales & Invoices" value={formatINR(metrics.totalSales)} hint={`${metrics.invoiceCount} issued invoices`} />
        <KpiCard icon={CreditCard} label="Collected vs Outstanding" value={formatINR(metrics.collections)} hint={`Pending due: ${formatINR(metrics.outstanding)}`} />
        <KpiCard icon={Users} label="CRM Customers" value={String(metrics.totalCustomers)} hint={`+${metrics.newCustomers} in selected period`} />
        <KpiCard icon={Eye} label="Eye Prescriptions" value={String(metrics.prescriptionCount)} hint="Versioned clinical records" />
        <Card className="flex flex-col justify-between">
          <p className="text-xs font-medium text-slate-500">Quick Store Actions</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/pos"><Button size="sm">New POS Bill</Button></Link>
            <Link to="/customers"><Button size="sm" variant="secondary">Add Customer</Button></Link>
            <Link to="/communications">
              <Button size="sm" variant="secondary">
                <MessageSquare className="h-3.5 w-3.5" /> Group Push
              </Button>
            </Link>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card title="Daily Sales Trend (INR)" className="lg:col-span-2">
          {metrics.dailyChart.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-500">No sales in the selected period.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.dailyChart}>
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val) => formatINR(Number(val ?? 0))} />
                  <Bar dataKey="amount" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="Payment Method Split">
          {metrics.methodChart.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-500">No collections in selected period.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={metrics.methodChart} dataKey="value" nameKey="name" outerRadius={78} label>
                    {metrics.methodChart.map((_e, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val) => formatINR(Number(val ?? 0))} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      <Card
        title="Recent Invoices"
        action={<Link to="/invoices" className="text-xs font-medium text-blue-700 hover:underline">View all invoices</Link>}
      >
        <DataTable
          rows={metrics.recentInvoices}
          emptyTitle="No invoices created yet"
          columns={[
            { key: 'num', header: 'Invoice #', render: (r) => <span className="font-semibold text-slate-900">{r.invoice_number}</span> },
            { key: 'date', header: 'Date', render: (r) => formatDateIST(r.invoice_date) },
            { key: 'cust', header: 'Customer', render: (r) => r.customer_name },
            { key: 'total', header: 'Total', align: 'right', render: (r) => formatINR(r.grand_total) },
            { key: 'bal', header: 'Balance', align: 'right', render: (r) => formatINR(r.balance_due) },
            {
              key: 'status',
              header: 'Status',
              render: (r) => (
                <Badge tone={statusTone(r.status === 'CANCELLED' ? 'CANCELLED' : r.payment_status)}>
                  {r.status === 'CANCELLED' ? 'CANCELLED' : r.payment_status}
                </Badge>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <Card>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
          <p className="mt-1 text-xs text-slate-500">{hint}</p>
        </div>
        <div className="rounded-lg bg-blue-50 p-2 text-blue-700">
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </Card>
  );
}
