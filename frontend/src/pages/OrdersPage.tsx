import { useEffect, useState } from 'react';
import { Clock, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateIST, formatDateTimeIST, formatINR } from '../lib/format';
import type { Customer, OpticalOrder, Prescription, Product } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

const ORDER_TYPES = [
  'SINGLE_VISION', 'BIFOCAL', 'PROGRESSIVE', 'READING_GLASSES', 'SUNGLASSES',
  'FRAME_ONLY', 'LENS_ONLY', 'CONTACT_LENS', 'REPAIR_ADJUSTMENT', 'CUSTOM',
];

const NEXT_STATUS_MAP: Record<string, string[]> = {
  QUOTATION: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['ADVANCE_PAYMENT', 'PROCESSING', 'LABORATORY_ORDER', 'CANCELLED'],
  ADVANCE_PAYMENT: ['PROCESSING', 'LABORATORY_ORDER', 'CANCELLED'],
  PROCESSING: ['LABORATORY_ORDER', 'RECEIVED', 'QUALITY_CHECK', 'CANCELLED'],
  LABORATORY_ORDER: ['RECEIVED', 'QUALITY_CHECK', 'CANCELLED'],
  RECEIVED: ['QUALITY_CHECK', 'CANCELLED'],
  QUALITY_CHECK: ['READY_FOR_PICKUP', 'PROCESSING', 'CANCELLED'],
  READY_FOR_PICKUP: ['DELIVERED', 'COMPLETED', 'CANCELLED'],
  DELIVERED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function OrdersPage() {
  const [orders, setOrders] = useState<OpticalOrder[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; company_name: string; is_laboratory: boolean }>>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [openCreate, setOpenCreate] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<OpticalOrder | null>(null);
  const [nextStatus, setNextStatus] = useState('');
  const [labId, setLabId] = useState('');
  const [note, setNote] = useState('');
  const [qcPass, setQcPass] = useState(true);
  const [overrideDel, setOverrideDel] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');

  const [form, setForm] = useState({
    customer_id: '',
    prescription_id: '',
    order_type: 'SINGLE_VISION',
    frame_product_id: '',
    lens_product_id: '',
    lens_coating: 'Anti-Glare Blue Cut',
    lens_index: '1.60',
    tint: '',
    expected_completion_date: '',
    advance_payment_amount: '0',
    advance_payment_method: 'UPI',
  });

  const load = async () => {
    setLoading(true);
    try {
      const qs = statusFilter ? `?status_filter=${encodeURIComponent(statusFilter)}` : '';
      const [ordList, custRes, prodList, rxList, supList] = await Promise.all([
        api.get<OpticalOrder[]>(`/orders${qs}`),
        api.get<{ items: Customer[] }>('/customers?page_size=200'),
        api.get<Product[]>('/products'),
        api.get<Prescription[]>('/prescriptions'),
        api.get<Array<{ id: string; company_name: string; is_laboratory: boolean }>>('/suppliers'),
      ]);
      setOrders(ordList);
      setCustomers(custRes.items);
      setProducts(prodList);
      setPrescriptions(rxList);
      setSuppliers(supList);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [statusFilter]);

  const onCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/orders', {
        ...form,
        prescription_id: form.prescription_id || null,
        frame_product_id: form.frame_product_id || null,
        lens_product_id: form.lens_product_id || null,
        expected_completion_date: form.expected_completion_date || null,
      });
      setOpenCreate(false);
      setSuccess('Optical order created and inventory reserved.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order creation failed');
    }
  };

  const onTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || !nextStatus) return;
    setError(null);
    try {
      const updated = await api.post<OpticalOrder>(`/orders/${selectedOrder.id}/transition`, {
        to_status: nextStatus,
        supplier_id: labId || null,
        qc_passed: nextStatus === 'QUALITY_CHECK' || nextStatus === 'READY_FOR_PICKUP' ? qcPass : null,
        notes: note || null,
        cancellation_reason: nextStatus === 'CANCELLED' ? note : null,
        delivery_override: overrideDel,
        delivery_override_reason: overrideReason || null,
      });
      setSelectedOrder(updated);
      setNextStatus('');
      setNote('');
      setSuccess(`Order ${updated.order_number} moved to ${updated.status}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transition failed');
    }
  };

  const custRx = prescriptions.filter((r) => !form.customer_id || r.customer_id === form.customer_id);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Optical Order Management</h1>
          <p className="text-xs text-slate-500">10-stage spectacle &amp; lab lifecycle · Immutable status timeline · Overdue tracking</p>
        </div>
        <Button onClick={() => setOpenCreate(true)}>
          <Plus className="h-4 w-4" /> New Optical Order
        </Button>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />
      <AlertBanner kind="success" message={success} onClose={() => setSuccess(null)} />

      <Card
        action={
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs">
            <option value="">All Statuses</option>
            {Object.keys(NEXT_STATUS_MAP).map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
          </select>
        }
      >
        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            rows={orders}
            columns={[
              {
                header: 'Order #',
                render: (o) => (
                  <div>
                    <span className="font-semibold text-slate-900">{o.order_number}</span>
                    <p className="text-xs text-slate-500">{o.order_type.replace(/_/g, ' ')}</p>
                  </div>
                ),
              },
              { header: 'Customer', render: (o) => o.customer_name },
              {
                header: 'Status',
                render: (o) => (
                  <div className="flex items-center gap-1.5">
                    <Badge tone={statusTone(o.status)}>{o.status.replace(/_/g, ' ')}</Badge>
                    {o.is_overdue && <Badge tone="danger">OVERDUE</Badge>}
                  </div>
                ),
              },
              { header: 'Time in Stage', render: (o) => <span className="inline-flex items-center gap-1 text-xs"><Clock className="h-3 w-3" /> {o.hours_in_current_status}h</span> },
              { header: 'Total / Balance', render: (o) => `${formatINR(o.total_amount)} (Bal: ${formatINR(o.balance_due)})` },
              { header: 'Due Date', render: (o) => formatDateIST(o.expected_completion_date) },
              {
                header: 'Manage',
                render: (o) => (
                  <Button size="sm" variant="secondary" onClick={() => { setSelectedOrder(o); setNextStatus(NEXT_STATUS_MAP[o.status]?.[0] || ''); }}>
                    Workflow &amp; Timeline
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Modal open={openCreate} title="Create Spectacle / Optical Order" onClose={() => setOpenCreate(false)}>
        <form onSubmit={onCreate} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Customer *">
            <select required value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })} className={inputCls}>
              <option value="">Select customer…</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>)}
            </select>
          </Field>
          <Field label="Order Type *">
            <select value={form.order_type} onChange={(e) => setForm({ ...form, order_type: e.target.value })} className={inputCls}>
              {ORDER_TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
            </select>
          </Field>
          <Field label="Link Prescription">
            <select value={form.prescription_id} onChange={(e) => setForm({ ...form, prescription_id: e.target.value })} className={inputCls}>
              <option value="">No prescription / Frame only</option>
              {custRx.map((r) => <option key={r.id} value={r.id}>{r.prescription_code} (v{r.current_version})</option>)}
            </select>
          </Field>
          <Field label="Expected Completion Date">
            <input type="date" value={form.expected_completion_date} onChange={(e) => setForm({ ...form, expected_completion_date: e.target.value })} className={inputCls} />
          </Field>
          <Field label="Frame Product">
            <select value={form.frame_product_id} onChange={(e) => setForm({ ...form, frame_product_id: e.target.value })} className={inputCls}>
              <option value="">None</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} — {formatINR(p.selling_price)} (Avail: {p.quantity_available})</option>)}
            </select>
          </Field>
          <Field label="Lens Product">
            <select value={form.lens_product_id} onChange={(e) => setForm({ ...form, lens_product_id: e.target.value })} className={inputCls}>
              <option value="">None</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} — {formatINR(p.selling_price)}</option>)}
            </select>
          </Field>
          <Field label="Lens Coating"><input value={form.lens_coating} onChange={(e) => setForm({ ...form, lens_coating: e.target.value })} className={inputCls} /></Field>
          <Field label="Lens Index"><input value={form.lens_index} onChange={(e) => setForm({ ...form, lens_index: e.target.value })} className={inputCls} /></Field>
          <Field label="Advance Payment (₹)"><input type="number" min={0} step="0.01" value={form.advance_payment_amount} onChange={(e) => setForm({ ...form, advance_payment_amount: e.target.value })} className={inputCls} /></Field>
          <Field label="Advance Method">
            <select value={form.advance_payment_method} onChange={(e) => setForm({ ...form, advance_payment_method: e.target.value })} className={inputCls}>
              <option value="UPI">UPI</option><option value="CASH">Cash</option><option value="CARD">Card</option><option value="BANK_TRANSFER">Bank Transfer</option>
            </select>
          </Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpenCreate(false)}>Cancel</Button>
            <Button type="submit">Confirm Order &amp; Reserve Stock</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!selectedOrder} title={`Order Lifecycle — ${selectedOrder?.order_number || ''}`} onClose={() => setSelectedOrder(null)}>
        {selectedOrder && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-sm">
              <div>
                <p className="font-semibold text-slate-900">{selectedOrder.customer_name}</p>
                <p className="text-xs text-slate-500">Total {formatINR(selectedOrder.total_amount)} · Paid {formatINR(selectedOrder.advance_paid)} · Balance {formatINR(selectedOrder.balance_due)}</p>
              </div>
              <Badge tone={statusTone(selectedOrder.status)}>{selectedOrder.status}</Badge>
            </div>

            {(NEXT_STATUS_MAP[selectedOrder.status] || []).length > 0 && (
              <form onSubmit={onTransition} className="space-y-3 rounded-lg border border-slate-200 p-3">
                <Field label="Advance Order Status">
                  <select value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} className={inputCls}>
                    {NEXT_STATUS_MAP[selectedOrder.status].map((s) => (
                      <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                </Field>

                {nextStatus === 'LABORATORY_ORDER' && (
                  <Field label="Assign Laboratory / Supplier *">
                    <select required value={labId} onChange={(e) => setLabId(e.target.value)} className={inputCls}>
                      <option value="">Select lab/supplier…</option>
                      {suppliers.map((s) => <option key={s.id} value={s.id}>{s.company_name}</option>)}
                    </select>
                  </Field>
                )}

                {nextStatus === 'QUALITY_CHECK' && (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={qcPass} onChange={(e) => setQcPass(e.target.checked)} />
                    Quality Check Passed (Axis, PD &amp; Lens Finish verified)
                  </label>
                )}

                {(nextStatus === 'DELIVERED' || nextStatus === 'COMPLETED') && parseFloat(selectedOrder.balance_due) > 0 && (
                  <div className="rounded bg-amber-50 p-2.5 text-xs text-amber-900 space-y-2">
                    <p>Balance {formatINR(selectedOrder.balance_due)} is still due. Collect payment in Invoices or record an authorised delivery override.</p>
                    <label className="flex items-center gap-2 font-medium">
                      <input type="checkbox" checked={overrideDel} onChange={(e) => setOverrideDel(e.target.checked)} />
                      Record Authorised Delivery Override
                    </label>
                    {overrideDel && (
                      <input required placeholder="Override justification *" value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} className={inputCls} />
                    )}
                  </div>
                )}

                <Field label={nextStatus === 'CANCELLED' ? 'Cancellation Reason *' : 'Notes'}>
                  <input required={nextStatus === 'CANCELLED'} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
                </Field>

                <Button type="submit">Update Order Status</Button>
              </form>
            )}

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase text-slate-500">Immutable Status Timeline</h4>
              <div className="space-y-2">
                {selectedOrder.status_history.map((h) => (
                  <div key={h.id} className="flex items-start justify-between rounded border border-slate-100 px-3 py-2 text-xs">
                    <div>
                      <span className="font-semibold text-slate-800">{h.from_status ? `${h.from_status} → ` : ''}{h.to_status}</span>
                      {h.notes && <p className="text-slate-500">{h.notes}</p>}
                    </div>
                    <span className="text-slate-400">{formatDateTimeIST(h.changed_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
