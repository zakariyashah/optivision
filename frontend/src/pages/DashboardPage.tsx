import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { formatINR } from '../lib/format';
import { AlertBanner, Button, Card, LoadingState } from '../components/ui';

interface DashboardResponse {
  period: string;
  start_date: string;
  end_date: string;
  metrics: {
    todays_revenue: string;
    total_sales: string;
    total_collections: string;
    invoice_count: number;
    total_orders: number;
    pending_orders: number;
    ready_for_pickup_orders: number;
    overdue_orders: number;
    outstanding_payments: string;
    total_customers: number;
    new_customers: number;
    low_stock_products: number;
    out_of_stock_products: number;
    estimated_gross_profit: string | null;
    expenses: string | null;
    estimated_net_operating_result: string | null;
  };
  charts: {
    daily_sales: Array<{ label: string; sales: number }>;
    weekly_sales: Array<{ label: string; sales: number }>;
    monthly_sales: Array<{ label: string; sales: number }>;
    payment_methods: Array<{ method: string; amount: number }>;
    order_status_distribution: Array<{ status: string; count: number }>;
    best_selling_products: Array<{ name: string; qty: number; revenue: number }>;
    top_brands: Array<{ brand: string; revenue: number }>;
    staff_performance: Array<{ staff_name: string; invoices: number; sales: number }>;
  };
}

const PERIODS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'month', label: 'This Month' },
  { id: 'custom', label: 'Custom Range' },
];

const PIE_COLORS = ['#1d4ed8', '#0f766e', '#b45309', '#6d28d9', '#dc2626'];

export function DashboardPage() {
  const [period, setPeriod] = useState('30d');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [chartScale, setChartScale] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ period });
      if (period === 'custom' && startDate && endDate) {
        qs.set('start_date', startDate);
        qs.set('end_date', endDate);
      }
      const res = await api.get<DashboardResponse>(`/dashboard?${qs.toString()}`);
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (period !== 'custom' || (startDate && endDate)) {
      load();
    }
  }, [period, startDate, endDate]);

  if (loading && !data) return <LoadingState label="Calculating live store metrics…" />;

  const m = data?.metrics;
  const salesSeries =
    chartScale === 'daily'
      ? data?.charts.daily_sales || []
      : chartScale === 'weekly'
      ? data?.charts.weekly_sales || []
      : data?.charts.monthly_sales || [];

  const kpis = m
    ? [
        { label: "Today's Revenue", val: formatINR(m.todays_revenue), sub: 'Issued invoices today' },
        { label: 'Total Sales (Period)', val: formatINR(m.total_sales), sub: `${m.invoice_count} invoices (excl. cancelled)` },
        { label: 'Collections Received', val: formatINR(m.total_collections), sub: 'Actual payments received' },
        { label: 'Outstanding Receivables', val: formatINR(m.outstanding_payments), sub: 'Open invoice balances' },
        { label: 'Orders (Period)', val: String(m.total_orders), sub: `${m.pending_orders} pending · ${m.ready_for_pickup_orders} ready` },
        { label: 'Customers', val: String(m.total_customers), sub: `${m.new_customers} new in period` },
        { label: 'Stock Alerts', val: `${m.low_stock_products} Low / ${m.out_of_stock_products} Out`, sub: `${m.overdue_orders} overdue orders` },
        ...(m.estimated_gross_profit !== null
          ? [
              {
                label: 'Est. Gross Profit / Net',
                val: `${formatINR(m.estimated_gross_profit)} / ${formatINR(m.estimated_net_operating_result)}`,
                sub: `Expenses: ${formatINR(m.expenses)}`,
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Store Overview</h1>
          <p className="text-xs text-slate-500">
            Live database metrics · Range: {data?.start_date} – {data?.end_date}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {PERIODS.map((p) => (
            <Button
              key={p.id}
              size="sm"
              variant={period === p.id ? 'primary' : 'secondary'}
              onClick={() => setPeriod(p.id)}
            >
              {p.label}
            </Button>
          ))}
          {period === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1 text-xs" />
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1 text-xs" />
            </div>
          )}
        </div>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium text-slate-500">{k.label}</p>
            <p className="mt-1.5 text-lg font-bold text-slate-900">{k.val}</p>
            <p className="mt-1 text-xs text-slate-500">{k.sub}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card
          title="Revenue & Sales Trend"
          subtitle="Calculated from issued tax invoices"
          className="lg:col-span-2"
          action={
            <div className="flex gap-1">
              {(['daily', 'weekly', 'monthly'] as const).map((s) => (
                <Button key={s} size="sm" variant={chartScale === s ? 'primary' : 'ghost'} onClick={() => setChartScale(s)}>
                  {s.charAt(0).toUpperCase() + s.slice(1)}
                </Button>
              ))}
            </div>
          }
        >
          <div className="h-64 w-full">
            {salesSeries.length === 0 ? (
              <p className="flex h-full items-center justify-center text-xs text-slate-400">No sales recorded in selected range.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={salesSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatINR(v)} />
                  <Bar dataKey="sales" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card title="Payment Method Breakdown" subtitle="Actual collections by mode">
          <div className="h-64 w-full">
            {(data?.charts.payment_methods.length || 0) === 0 ? (
              <p className="flex h-full items-center justify-center text-xs text-slate-400">No payment collections in range.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data?.charts.payment_methods}
                    dataKey="amount"
                    nameKey="method"
                    innerRadius={45}
                    outerRadius={80}
                    label={({ method }) => method}
                  >
                    {data?.charts.payment_methods.map((_, i) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number) => formatINR(v)} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card title="Best-Selling Products">
          <ul className="divide-y divide-slate-100 text-sm">
            {(data?.charts.best_selling_products || []).length === 0 && (
              <li className="py-4 text-xs text-slate-400">No product sales yet.</li>
            )}
            {data?.charts.best_selling_products.map((p) => (
              <li key={p.name} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-medium text-slate-800">{p.name}</p>
                  <p className="text-xs text-slate-500">{p.qty} unit(s)</p>
                </div>
                <span className="font-semibold text-slate-900">{formatINR(p.revenue)}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Top Brands & Staff Sales">
          <div className="space-y-4">
            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Top Brands</p>
              <ul className="space-y-1 text-sm">
                {(data?.charts.top_brands || []).map((b) => (
                  <li key={b.brand} className="flex justify-between">
                    <span className="text-slate-700">{b.brand}</span>
                    <span className="font-semibold">{formatINR(b.revenue)}</span>
                  </li>
                ))}
                {(data?.charts.top_brands || []).length === 0 && <li className="text-xs text-slate-400">No brand sales yet.</li>}
              </ul>
            </div>
            <div className="border-t border-slate-100 pt-3">
              <p className="mb-1.5 text-xs font-semibold uppercase text-slate-500">Staff Performance</p>
              <ul className="space-y-1 text-sm">
                {(data?.charts.staff_performance || []).map((s) => (
                  <li key={s.staff_name} className="flex justify-between">
                    <span className="text-slate-700">{s.staff_name} ({s.invoices})</span>
                    <span className="font-semibold">{formatINR(s.sales)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>

        <Card title="Order Status Distribution">
          <ul className="space-y-2 text-sm">
            {(data?.charts.order_status_distribution || []).map((o) => (
              <li key={o.status} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                <span className="text-xs font-medium text-slate-700">{o.status.replace(/_/g, ' ')}</span>
                <span className="font-bold text-slate-900">{o.count}</span>
              </li>
            ))}
            {(data?.charts.order_status_distribution || []).length === 0 && (
              <li className="text-xs text-slate-400">No optical orders recorded yet.</li>
            )}
          </ul>
        </Card>
      </div>
    </div>
  );
}
