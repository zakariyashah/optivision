import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateIST, formatINR } from '../lib/format';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

export function FinancePage() {
  const [pnl, setPnl] = useState<Record<string, string> | null>(null);
  const [expenses, setExpenses] = useState<Array<{ id: string; entry_type: string; category_name: string; title: string; amount: string; payment_method: string; expense_date: string }>>([]);
  const [cashbook, setCashbook] = useState<Array<{ date: string; type: string; source: string; method: string; amount: string }>>([]);
  const [closings, setClosings] = useState<Array<{ id: string; closing_date: string; expected_closing_cash: string; actual_counted_cash: string; variance: string }>>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [expOpen, setExpOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [expForm, setExpForm] = useState({
    category_name: 'Rent', entry_type: 'EXPENSE', title: '', amount: '', payment_method: 'CASH', expense_date: new Date().toISOString().slice(0, 10),
  });
  const [closeForm, setCloseForm] = useState({ closing_date: new Date().toISOString().slice(0, 10), opening_cash: '0', actual_counted_cash: '0', notes: '' });

  const load = async () => {
    setLoading(true);
    try {
      const [p, ex, cb, cl, cats] = await Promise.all([
        api.get<Record<string, string>>('/expenses/pnl'),
        api.get<typeof expenses>('/expenses'),
        api.get<typeof cashbook>('/expenses/cashbook'),
        api.get<typeof closings>('/expenses/closings'),
        api.get<typeof categories>('/expenses/categories'),
      ]);
      setPnl(p); setExpenses(ex); setCashbook(cb); setClosings(cl); setCategories(cats);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load finance data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const submitExp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/expenses', expForm);
      setExpOpen(false);
      setExpForm({ ...expForm, title: '', amount: '' });
      setSuccess('Entry recorded.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  };

  const submitClosing = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/expenses/closings', closeForm);
      setCloseOpen(false);
      setSuccess('Daily cash closing reconciled.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Finance, Expenses &amp; Cashbook</h1>
          <p className="text-xs text-slate-500">{pnl?.note}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setCloseOpen(true)}>Daily Cash Closing</Button>
          <Button onClick={() => setExpOpen(true)}><Plus className="h-4 w-4" /> Record Expense / Income</Button>
        </div>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />
      <AlertBanner kind="success" message={success} onClose={() => setSuccess(null)} />

      {pnl && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card><p className="text-xs text-slate-500">Taxable Revenue (excl. GST)</p><p className="mt-1 text-lg font-bold">{formatINR(pnl.taxable_net_revenue_excl_gst)}</p><p className="text-xs text-slate-400">Billed incl. GST: {formatINR(pnl.gross_billed_revenue_incl_gst)}</p></Card>
          <Card><p className="text-xs text-slate-500">Total Collections</p><p className="mt-1 text-lg font-bold">{formatINR(pnl.total_payment_collections)}</p><p className="text-xs text-slate-400">GST: {formatINR(pnl.gst_collected)}</p></Card>
          <Card><p className="text-xs text-slate-500">Est. Gross Margin</p><p className="mt-1 text-lg font-bold">{formatINR(pnl.estimated_gross_margin)}</p><p className="text-xs text-slate-400">Est. COGS: {formatINR(pnl.estimated_cost_of_goods_sold)}</p></Card>
          <Card><p className="text-xs text-slate-500">Operating Expenses / Est. Net</p><p className="mt-1 text-lg font-bold">{formatINR(pnl.operating_expenses)} / {formatINR(pnl.estimated_net_operating_result)}</p></Card>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="Expense & Income Register">
          <DataTable
            rows={expenses}
            columns={[
              { header: 'Date', render: (e) => formatDateIST(e.expense_date) },
              { header: 'Title', render: (e) => <div><span className="font-medium">{e.title}</span><p className="text-xs text-slate-500">{e.category_name}</p></div> },
              { header: 'Type', render: (e) => <Badge tone={e.entry_type === 'INCOME' ? 'success' : 'warning'}>{e.entry_type}</Badge> },
              { header: 'Amount', render: (e) => formatINR(e.amount) },
            ]}
          />
        </Card>

        <Card title="Daily Cash Closing History">
          <DataTable
            rows={closings}
            columns={[
              { header: 'Date', render: (c) => formatDateIST(c.closing_date) },
              { header: 'Expected', render: (c) => formatINR(c.expected_closing_cash) },
              { header: 'Counted', render: (c) => formatINR(c.actual_counted_cash) },
              { header: 'Variance', render: (c) => <Badge tone={parseFloat(c.variance) === 0 ? 'success' : 'warning'}>{formatINR(c.variance)}</Badge> },
            ]}
          />
        </Card>
      </div>

      <Card title="Unified Cashbook Ledger">
        <DataTable
          rows={cashbook}
          columns={[
            { header: 'Date', render: (r) => formatDateIST(r.date) },
            { header: 'Flow', render: (r) => <Badge tone={r.type === 'INFLOW' ? 'success' : 'danger'}>{r.type}</Badge> },
            { header: 'Description', render: (r) => r.source },
            { header: 'Method', render: (r) => r.method },
            { header: 'Amount', render: (r) => formatINR(r.amount) },
          ]}
        />
      </Card>

      <Modal open={expOpen} title="Record Expense or Other Income" onClose={() => setExpOpen(false)} maxWidth="max-w-md">
        <form onSubmit={submitExp} className="space-y-3">
          <Field label="Type">
            <select value={expForm.entry_type} onChange={(e) => setExpForm({ ...expForm, entry_type: e.target.value })} className={inputCls}>
              <option value="EXPENSE">Expense</option><option value="INCOME">Other Income</option>
            </select>
          </Field>
          <Field label="Category">
            <select value={expForm.category_name} onChange={(e) => setExpForm({ ...expForm, category_name: e.target.value })} className={inputCls}>
              {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Title *"><input required value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} className={inputCls} /></Field>
          <Field label="Amount (₹) *"><input type="number" step="0.01" required value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} className={inputCls} /></Field>
          <Field label="Date"><input type="date" required value={expForm.expense_date} onChange={(e) => setExpForm({ ...expForm, expense_date: e.target.value })} className={inputCls} /></Field>
          <Button type="submit" className="w-full">Save Entry</Button>
        </form>
      </Modal>

      <Modal open={closeOpen} title="Daily Cash Drawer Closing" onClose={() => setCloseOpen(false)} maxWidth="max-w-md">
        <form onSubmit={submitClosing} className="space-y-3">
          <Field label="Date"><input type="date" required value={closeForm.closing_date} onChange={(e) => setCloseForm({ ...closeForm, closing_date: e.target.value })} className={inputCls} /></Field>
          <Field label="Opening Cash (₹)"><input type="number" step="0.01" required value={closeForm.opening_cash} onChange={(e) => setCloseForm({ ...closeForm, opening_cash: e.target.value })} className={inputCls} /></Field>
          <Field label="Actual Counted Cash (₹)"><input type="number" step="0.01" required value={closeForm.actual_counted_cash} onChange={(e) => setCloseForm({ ...closeForm, actual_counted_cash: e.target.value })} className={inputCls} /></Field>
          <Field label="Notes"><input value={closeForm.notes} onChange={(e) => setCloseForm({ ...closeForm, notes: e.target.value })} className={inputCls} /></Field>
          <Button type="submit" className="w-full">Reconcile &amp; Close Cash</Button>
        </form>
      </Modal>
    </div>
  );
}
