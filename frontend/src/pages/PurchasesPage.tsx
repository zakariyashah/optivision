import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateIST, formatINR } from '../lib/format';
import type { Product } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

interface SupplierRow {
  id: string;
  supplier_code: string;
  company_name: string;
  phone: string;
  gstin?: string | null;
  is_laboratory: boolean;
  outstanding_balance: string;
}

interface PoRow {
  id: string;
  po_number: string;
  supplier_name: string;
  status: string;
  order_date: string;
  total_amount: string;
  items: Array<{ id: string; product_id: string; product_name: string; ordered_qty: number; received_qty: number }>;
}

export function PurchasesPage() {
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [pos, setPos] = useState<PoRow[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [supOpen, setSupOpen] = useState(false);
  const [poOpen, setPoOpen] = useState(false);
  const [grnPo, setGrnPo] = useState<PoRow | null>(null);

  const [supForm, setSupForm] = useState({ company_name: '', phone: '', gstin: '', is_laboratory: false });
  const [poSupId, setPoSupId] = useState('');
  const [poProdId, setPoProdId] = useState('');
  const [poQty, setPoQty] = useState('5');
  const [poCost, setPoCost] = useState('500');

  const load = async () => {
    setLoading(true);
    try {
      const [s, p, pr] = await Promise.all([
        api.get<SupplierRow[]>('/suppliers'),
        api.get<PoRow[]>('/purchases/orders'),
        api.get<Product[]>('/products'),
      ]);
      setSuppliers(s);
      setPos(p);
      setProducts(pr);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load purchases');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const createSup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/suppliers', supForm);
      setSupOpen(false);
      setSupForm({ company_name: '', phone: '', gstin: '', is_laboratory: false });
      setSuccess('Supplier created.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  };

  const createPo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/purchases/orders', {
        supplier_id: poSupId,
        order_date: new Date().toISOString().slice(0, 10),
        items: [{ product_id: poProdId, ordered_qty: parseInt(poQty, 10), unit_cost: poCost, tax_rate: '12.00' }],
      });
      setPoOpen(false);
      setSuccess('Purchase order created.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PO failed');
    }
  };

  const receiveAllGrn = async (po: PoRow) => {
    setError(null);
    try {
      const res = await api.post<{ grn_number: string; payable_added: string }>('/purchases/receipts', {
        purchase_order_id: po.id,
        idempotency_key: `grn-${po.id}-${Date.now()}`,
        quantity_verified: true,
        quality_verified: true,
        items: po.items.map((it) => ({
          po_item_id: it.id,
          accepted_qty: Math.max(0, it.ordered_qty - it.received_qty),
          rejected_qty: 0,
        })),
      });
      setGrnPo(null);
      setSuccess(`Goods Receipt ${res.grn_number} verified & accepted (Payable +${formatINR(res.payable_added)}).`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GRN failed');
    }
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Purchases &amp; Suppliers</h1>
          <p className="text-xs text-slate-500">Purchase orders · Verified Goods Receipt Notes (GRN) · Supplier payables</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setSupOpen(true)}><Plus className="h-4 w-4" /> Add Supplier / Lab</Button>
          <Button onClick={() => setPoOpen(true)}><Plus className="h-4 w-4" /> New Purchase Order</Button>
        </div>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />
      <AlertBanner kind="success" message={success} onClose={() => setSuccess(null)} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="Suppliers & Optical Laboratories">
          <DataTable
            rows={suppliers}
            columns={[
              { header: 'Company', render: (s) => <div><span className="font-semibold">{s.company_name}</span><p className="text-xs text-slate-500">{s.supplier_code} {s.is_laboratory ? '· LAB' : ''}</p></div> },
              { header: 'Phone', render: (s) => s.phone },
              { header: 'Payable', render: (s) => formatINR(s.outstanding_balance) },
            ]}
          />
        </Card>

        <Card title="Purchase Orders & Goods Receiving">
          <DataTable
            rows={pos}
            columns={[
              { header: 'PO #', render: (po) => <div><span className="font-semibold">{po.po_number}</span><p className="text-xs text-slate-500">{po.supplier_name} · {formatDateIST(po.order_date)}</p></div> },
              { header: 'Total', render: (po) => formatINR(po.total_amount) },
              { header: 'Status', render: (po) => <Badge tone={statusTone(po.status)}>{po.status}</Badge> },
              {
                header: 'Action',
                render: (po) =>
                  po.status !== 'RECEIVED' && po.status !== 'CANCELLED' ? (
                    <Button size="sm" variant="secondary" onClick={() => setGrnPo(po)}>Receive GRN</Button>
                  ) : null,
              },
            ]}
          />
        </Card>
      </div>

      <Modal open={supOpen} title="Add Supplier / Laboratory" onClose={() => setSupOpen(false)} maxWidth="max-w-md">
        <form onSubmit={createSup} className="space-y-3">
          <Field label="Company Name *"><input required value={supForm.company_name} onChange={(e) => setSupForm({ ...supForm, company_name: e.target.value })} className={inputCls} /></Field>
          <Field label="Phone *"><input required value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className={inputCls} /></Field>
          <Field label="GSTIN"><input value={supForm.gstin} onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value })} className={inputCls} /></Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={supForm.is_laboratory} onChange={(e) => setSupForm({ ...supForm, is_laboratory: e.target.checked })} />
            Optical Lens Laboratory
          </label>
          <Button type="submit" className="w-full">Save Supplier</Button>
        </form>
      </Modal>

      <Modal open={poOpen} title="Create Purchase Order" onClose={() => setPoOpen(false)} maxWidth="max-w-md">
        <form onSubmit={createPo} className="space-y-3">
          <Field label="Supplier *">
            <select required value={poSupId} onChange={(e) => setPoSupId(e.target.value)} className={inputCls}>
              <option value="">Select supplier…</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.company_name}</option>)}
            </select>
          </Field>
          <Field label="Product *">
            <select required value={poProdId} onChange={(e) => setPoProdId(e.target.value)} className={inputCls}>
              <option value="">Select product…</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Ordered Qty"><input type="number" min={1} required value={poQty} onChange={(e) => setPoQty(e.target.value)} className={inputCls} /></Field>
            <Field label="Unit Cost (₹)"><input type="number" step="0.01" required value={poCost} onChange={(e) => setPoCost(e.target.value)} className={inputCls} /></Field>
          </div>
          <Button type="submit" className="w-full">Create Purchase Order</Button>
        </form>
      </Modal>

      <Modal open={!!grnPo} title={`Verify & Receive Goods — ${grnPo?.po_number || ''}`} onClose={() => setGrnPo(null)} maxWidth="max-w-md">
        {grnPo && (
          <div className="space-y-3 text-sm">
            <p className="text-slate-600">Confirming quantity &amp; quality verification will increase stock and update supplier payable balance.</p>
            <ul className="space-y-1 rounded bg-slate-50 p-3 text-xs">
              {grnPo.items.map((it) => (
                <li key={it.id} className="flex justify-between">
                  <span>{it.product_name}</span>
                  <span>Remaining: {it.ordered_qty - it.received_qty}</span>
                </li>
              ))}
            </ul>
            <Button className="w-full" onClick={() => receiveAllGrn(grnPo)}>Verify Quantity &amp; Quality and Accept Goods</Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
