import { useEffect, useState } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTimeIST, formatINR } from '../lib/format';
import type { Product } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

export function InventoryPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [movements, setMovements] = useState<Array<{ id: string; sku: string; product_name: string; movement_type: string; quantity_changed: number; new_quantity: number; reason: string; user_name: string; created_at: string }>>([]);
  const [tab, setTab] = useState<'catalog' | 'alerts' | 'ledger'>('catalog');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [openAdd, setOpenAdd] = useState(false);
  const [adjProd, setAdjProd] = useState<Product | null>(null);
  const [adjDelta, setAdjDelta] = useState('1');
  const [adjReason, setAdjReason] = useState('');
  const [adjOverride, setAdjOverride] = useState(false);

  const [form, setForm] = useState({
    sku: '', barcode: '', name: '', category_id: '', brand_name: '',
    purchase_price: '0', selling_price: '0', initial_quantity: '0', min_stock: '5',
  });

  const load = async () => {
    setLoading(true);
    try {
      const [prods, cats, mvs] = await Promise.all([
        api.get<Product[]>(`/products?q=${encodeURIComponent(q)}`),
        api.get<Array<{ id: string; name: string }>>('/products/categories'),
        api.get<typeof movements>('/inventory/movements'),
      ]);
      setProducts(prods);
      setCategories(cats);
      setMovements(mvs);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load inventory');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const createProd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/products', {
        ...form,
        category_id: form.category_id || null,
        initial_quantity: parseInt(form.initial_quantity || '0', 10),
        min_stock: parseInt(form.min_stock || '5', 10),
      });
      setOpenAdd(false);
      setSuccess('Product added to catalog.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add product');
    }
  };

  const submitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjProd) return;
    setError(null);
    try {
      await api.post('/inventory/adjust', {
        product_id: adjProd.id,
        quantity_delta: parseInt(adjDelta, 10),
        reason: adjReason,
        allow_negative_override: adjOverride,
      });
      setAdjProd(null);
      setAdjReason('');
      setSuccess('Stock movement recorded.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Adjustment rejected');
    }
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    const res = await api.post<{ created: number; updated: number }>('/products/import-csv', fd);
    setSuccess(`Imported CSV: ${res.created} created, ${res.updated} updated.`);
    load();
  };

  const lowStockRows = products.filter((p) => p.quantity_on_hand <= p.min_stock);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Products &amp; Inventory</h1>
          <p className="text-xs text-slate-500">Full movement ledger · Negative stock guard · CSV import/export</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <Upload className="h-3.5 w-3.5" /> Import CSV
            <input type="file" accept=".csv" className="hidden" onChange={handleCsvImport} />
          </label>
          <Button variant="secondary" size="sm" onClick={() => api.downloadBlob('/products/export-csv', 'optivision-inventory.csv')}>
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button onClick={() => setOpenAdd(true)}>
            <Plus className="h-4 w-4" /> Add Product
          </Button>
        </div>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />
      <AlertBanner kind="success" message={success} onClose={() => setSuccess(null)} />

      <div className="flex gap-2">
        <Button size="sm" variant={tab === 'catalog' ? 'primary' : 'secondary'} onClick={() => setTab('catalog')}>Catalog ({products.length})</Button>
        <Button size="sm" variant={tab === 'alerts' ? 'primary' : 'secondary'} onClick={() => setTab('alerts')}>Low / Out of Stock ({lowStockRows.length})</Button>
        <Button size="sm" variant={tab === 'ledger' ? 'primary' : 'secondary'} onClick={() => setTab('ledger')}>Movement Ledger</Button>
      </div>

      <Card>
        {tab === 'catalog' && (
          <>
            <div className="mb-4 flex gap-2">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SKU, barcode, product name…" className={`${inputCls} max-w-md`} />
              <Button variant="secondary" onClick={load}>Search</Button>
            </div>
            {loading ? <LoadingState /> : (
              <DataTable
                rows={products}
                columns={[
                  { header: 'Product', render: (p) => <div><span className="font-semibold">{p.name}</span><p className="text-xs text-slate-500">{p.sku} {p.brand_name ? `· ${p.brand_name}` : ''}</p></div> },
                  { header: 'Category', render: (p) => p.category_name || '—' },
                  { header: 'Cost / Sell', render: (p) => `${formatINR(p.purchase_price)} / ${formatINR(p.selling_price)}` },
                  { header: 'GST', render: (p) => `${p.gst_rate}%` },
                  {
                    header: 'Stock (On Hand / Avail)',
                    render: (p) => (
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold">{p.quantity_on_hand} / {p.quantity_available}</span>
                        {p.quantity_on_hand <= 0 ? <Badge tone="danger">OUT</Badge> : p.quantity_on_hand <= p.min_stock ? <Badge tone="warning">LOW</Badge> : null}
                      </div>
                    ),
                  },
                  { header: 'Adjust', render: (p) => <Button size="sm" variant="secondary" onClick={() => setAdjProd(p)}>Adjust Stock</Button> },
                ]}
              />
            )}
          </>
        )}

        {tab === 'alerts' && (
          <DataTable
            rows={lowStockRows}
            emptyTitle="All stock levels healthy"
            emptyDescription="No products are currently at or below their minimum stock threshold."
            columns={[
              { header: 'SKU', render: (p) => p.sku },
              { header: 'Product', render: (p) => p.name },
              { header: 'On Hand', render: (p) => p.quantity_on_hand },
              { header: 'Min Threshold', render: (p) => p.min_stock },
              { header: 'Alert', render: (p) => <Badge tone={p.quantity_on_hand <= 0 ? 'danger' : 'warning'}>{p.quantity_on_hand <= 0 ? 'OUT OF STOCK' : 'LOW STOCK'}</Badge> },
            ]}
          />
        )}

        {tab === 'ledger' && (
          <DataTable
            rows={movements}
            columns={[
              { header: 'Time', render: (m) => formatDateTimeIST(m.created_at) },
              { header: 'Product', render: (m) => `${m.product_name} (${m.sku})` },
              { header: 'Type', render: (m) => <Badge tone={statusTone(m.movement_type)}>{m.movement_type}</Badge> },
              { header: 'Change', render: (m) => (m.quantity_changed >= 0 ? `+${m.quantity_changed}` : String(m.quantity_changed)) },
              { header: 'New Qty', render: (m) => m.new_quantity },
              { header: 'Reason & User', render: (m) => `${m.reason} — ${m.user_name}` },
            ]}
          />
        )}
      </Card>

      <Modal open={openAdd} title="Add Optical Product" onClose={() => setOpenAdd(false)}>
        <form onSubmit={createProd} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="SKU *"><input required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} className={inputCls} /></Field>
          <Field label="Barcode"><input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className={inputCls} /></Field>
          <Field label="Product Name *"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} /></Field>
          <Field label="Category">
            <select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className={inputCls}>
              <option value="">Select category…</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Brand"><input value={form.brand_name} onChange={(e) => setForm({ ...form, brand_name: e.target.value })} className={inputCls} /></Field>
          <Field label="Purchase Price (₹)"><input type="number" step="0.01" value={form.purchase_price} onChange={(e) => setForm({ ...form, purchase_price: e.target.value })} className={inputCls} /></Field>
          <Field label="Selling Price (₹)"><input type="number" step="0.01" value={form.selling_price} onChange={(e) => setForm({ ...form, selling_price: e.target.value })} className={inputCls} /></Field>
          <Field label="Initial Quantity"><input type="number" min={0} value={form.initial_quantity} onChange={(e) => setForm({ ...form, initial_quantity: e.target.value })} className={inputCls} /></Field>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpenAdd(false)}>Cancel</Button>
            <Button type="submit">Save Product</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!adjProd} title={`Adjust Stock — ${adjProd?.name || ''}`} onClose={() => setAdjProd(null)} maxWidth="max-w-md">
        <form onSubmit={submitAdjustment} className="space-y-3">
          <Field label="Quantity Change (+ / -)"><input type="number" required value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} className={inputCls} /></Field>
          <Field label="Reason *"><input required value={adjReason} onChange={(e) => setAdjReason(e.target.value)} className={inputCls} placeholder="Damaged, recount, return…" /></Field>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={adjOverride} onChange={(e) => setAdjOverride(e.target.checked)} />
            Authorised negative stock override
          </label>
          <Button type="submit" className="w-full">Record Stock Movement</Button>
        </form>
      </Modal>
    </div>
  );
}
