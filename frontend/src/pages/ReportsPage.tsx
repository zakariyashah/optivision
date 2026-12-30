import { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { api } from '../lib/api';
import { AlertBanner, Button, Card, DataTable, LoadingState } from '../components/ui';

const REPORT_LIST = [
  { id: 'sales', label: 'Sales Report' },
  { id: 'invoices', label: 'Invoice Report' },
  { id: 'orders', label: 'Order Report' },
  { id: 'products', label: 'Product Sales Report' },
  { id: 'brands', label: 'Brand Sales Report' },
  { id: 'inventory', label: 'Inventory Report' },
  { id: 'valuation', label: 'Stock Valuation Report' },
  { id: 'purchases', label: 'Purchase Report' },
  { id: 'suppliers', label: 'Supplier Report' },
  { id: 'customers', label: 'Customer Report' },
  { id: 'payments', label: 'Payment Report' },
  { id: 'outstanding', label: 'Outstanding Balance Report' },
  { id: 'expenses', label: 'Expense Report' },
  { id: 'profitability', label: 'Profitability Report' },
  { id: 'staff', label: 'Staff Performance Report' },
];

export function ReportsPage() {
  const [reportType, setReportType] = useState('sales');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (startDate) qs.set('start_date', startDate);
      if (endDate) qs.set('end_date', endDate);
      const qStr = qs.toString() ? `?${qs.toString()}` : '';
      const res = await api.get<{ rows: Array<Record<string, unknown>> }>(`/reports/${reportType}${qStr}`);
      setRows(res.rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [reportType]);

  const cols = rows[0]
    ? Object.keys(rows[0]).map((k) => ({
        header: k.replace(/_/g, ' '),
        render: (r: Record<string, unknown>) => String(r[k] ?? '—'),
      }))
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Reporting &amp; Analytics Centre</h1>
          <p className="text-xs text-slate-500">Real database aggregations across all 15 operational and financial reports</p>
        </div>
        <div className="flex gap-2 no-print">
          <Button variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print View</Button>
          <Button onClick={() => api.downloadBlob(`/reports/${reportType}?export=csv`, `optivision-${reportType}.csv`)}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        </div>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />

      <Card>
        <div className="mb-4 flex flex-wrap items-end gap-3 no-print">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Report Type</label>
            <select value={reportType} onChange={(e) => setReportType(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {REPORT_LIST.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">From</label>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">To</label>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <Button variant="secondary" onClick={load}>Apply Filters</Button>
        </div>

        {loading ? <LoadingState /> : <DataTable rows={rows} columns={cols} />}
      </Card>
    </div>
  );
}
