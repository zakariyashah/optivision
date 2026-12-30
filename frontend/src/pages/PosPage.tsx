import { useEffect, useMemo, useState } from 'react';
import { Barcode, Download, Plus, Printer, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatINR } from '../lib/format';
import type { Customer, Invoice, Product } from '../types';
import { AlertBanner, Button, Card, Field, Modal, inputCls } from '../components/ui';

interface CartLine {
  product_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  discount_amount: number;
  tax_rate: number;
}

export function PosPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [barcode, setBarcode] = useState('');
  const [supplyType, setSupplyType] = useState<'INTRA_STATE' | 'INTER_STATE'>('INTRA_STATE');
  const [couponCode, setCouponCode] = useState('');
  const [redeemPoints, setRedeemPoints] = useState('0');
  const [additionalCharges, setAdditionalCharges] = useState('0');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [payments, setPayments] = useState<Array<{ payment_method: string; amount: string; reference_no: string }>>([
    { payment_method: 'UPI', amount: '', reference_no: '' },
  ]);
  const [lastInvoice, setLastInvoice] = useState<Invoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [qcName, setQcName] = useState('');
  const [qcMobile, setQcMobile] = useState('');

  useEffect(() => {
    Promise.all([
      api.get<{ items: Customer[] }>('/customers?page_size=200'),
      api.get<Product[]>('/products'),
    ]).then(([c, p]) => {
      setCustomers(c.items);
      setProducts(p);
    });
  }, []);

  const addProductToCart = (p: Product) => {
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.product_id === p.id);
      if (idx >= 0) {
        return prev.map((l, i) => (i === idx ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...prev,
        {
          product_id: p.id,
          description: p.name,
          quantity: 1,
          unit_price: parseFloat(p.selling_price),
          discount_amount: 0,
          tax_rate: parseFloat(p.gst_rate),
        },
      ];
    });
  };

  const handleBarcodeLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!barcode.trim()) return;
    setError(null);
    try {
      const p = await api.get<Product>(`/products/barcode/${encodeURIComponent(barcode.trim())}`);
      addProductToCart(p);
      setBarcode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Barcode not found');
    }
  };

  const addCustomItem = () => {
    setCart((prev) => [
      ...prev,
      { product_id: null, description: 'Custom Optical Service / Fitting', quantity: 1, unit_price: 250, discount_amount: 0, tax_rate: 18 },
    ]);
  };

  const totals = useMemo(() => {
    let taxable = 0;
    let tax = 0;
    for (const l of cart) {
      const lineTaxable = Math.max(0, l.quantity * l.unit_price - l.discount_amount);
      const lineTax = (lineTaxable * l.tax_rate) / 100;
      taxable += lineTaxable;
      tax += lineTax;
    }
    const extra = parseFloat(additionalCharges || '0') || 0;
    const grand = Math.max(0, taxable + tax + extra);
    return { taxable, tax, grand };
  }, [cart, additionalCharges]);

  const submitQuickCust = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const c = await api.post<Customer>('/customers', { full_name: qcName, mobile: qcMobile });
      setCustomers((prev) => [c, ...prev]);
      setCustomerId(c.id);
      setQuickCustOpen(false);
      setQcName('');
      setQcMobile('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create customer');
    }
  };

  const checkout = async () => {
    setError(null);
    setSuccess(null);
    if (!customerId) return setError('Select or register a customer before billing.');
    if (cart.length === 0) return setError('Add at least one item to the invoice.');

    const cleanPayments = payments
      .filter((p) => parseFloat(p.amount) > 0)
      .map((p) => ({
        payment_method: p.payment_method,
        amount: parseFloat(p.amount).toFixed(2),
        reference_no: p.reference_no || null,
      }));

    setSubmitting(true);
    try {
      const inv = await api.post<Invoice>('/invoices', {
        customer_id: customerId,
        supply_type: supplyType,
        additional_charges: additionalCharges || '0',
        coupon_code: couponCode || null,
        redeem_loyalty_points: redeemPoints || '0',
        idempotency_key: `pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        items: cart.map((c) => ({
          product_id: c.product_id,
          description: c.description,
          quantity: c.quantity,
          unit_price: c.unit_price.toFixed(2),
          discount_amount: c.discount_amount.toFixed(2),
          tax_rate: c.tax_rate.toFixed(2),
        })),
        payments: cleanPayments,
      });
      setLastInvoice(inv);
      setSuccess(`Tax Invoice ${inv.invoice_number} issued (${formatINR(inv.grand_total)}).`);
      setCart([]);
      setPayments([{ payment_method: 'UPI', amount: '', reference_no: '' }]);
      setCouponCode('');
      setRedeemPoints('0');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Billing failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Point of Sale (POS) &amp; GST Billing</h1>
          <p className="text-xs text-slate-500">Barcode scan · Configurable GST slabs · Split payments · A4 &amp; 80mm thermal PDF</p>
        </div>
        <Button variant="secondary" onClick={() => setQuickCustOpen(true)}>
          <Plus className="h-4 w-4" /> Quick Register Customer
        </Button>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />
      <AlertBanner kind="success" message={success} onClose={() => setSuccess(null)} />

      {lastInvoice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm">
          <div>
            <span className="font-bold text-emerald-900">Issued {lastInvoice.invoice_number}</span>{' '}
            <span className="text-emerald-800">· Total {formatINR(lastInvoice.grand_total)} · Status {lastInvoice.payment_status}</span>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => api.downloadBlob(`/invoices/${lastInvoice.id}/pdf`, `${lastInvoice.invoice_number}-a4.pdf`)}>
              <Download className="h-3.5 w-3.5" /> A4 Invoice PDF
            </Button>
            <Button size="sm" onClick={() => api.downloadBlob(`/invoices/${lastInvoice.id}/pdf?thermal=true`, `${lastInvoice.invoice_number}-thermal.pdf`)}>
              <Printer className="h-3.5 w-3.5" /> Thermal 80mm PDF
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Product Search & Barcode Scanner">
            <form onSubmit={handleBarcodeLookup} className="mb-4 flex gap-2">
              <div className="relative flex-1">
                <Barcode className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="Scan barcode or enter SKU (press Enter)…"
                  className={`${inputCls} pl-9`}
                />
              </div>
              <Button type="submit" variant="secondary">Add by Barcode</Button>
              <Button type="button" variant="ghost" onClick={addCustomItem}>+ Custom Line</Button>
            </form>

            <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
              {products.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addProductToCart(p)}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-left text-xs hover:border-blue-400 hover:bg-blue-50/40"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{p.name}</p>
                    <p className="text-slate-500">{p.sku} · Avail: {p.quantity_available} · GST {p.gst_rate}%</p>
                  </div>
                  <span className="font-bold text-slate-900">{formatINR(p.selling_price)}</span>
                </button>
              ))}
            </div>
          </Card>

          <Card title="Invoice Line Items">
            {cart.length === 0 ? (
              <p className="text-xs text-slate-500">Click products above or scan a barcode to add items.</p>
            ) : (
              <div className="space-y-2">
                {cart.map((l, idx) => (
                  <div key={idx} className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-xs">
                    <input
                      value={l.description}
                      onChange={(e) => setCart(cart.map((c, i) => (i === idx ? { ...c, description: e.target.value } : c)))}
                      className={`${inputCls} col-span-4`}
                    />
                    <input
                      type="number"
                      min={1}
                      value={l.quantity}
                      onChange={(e) => setCart(cart.map((c, i) => (i === idx ? { ...c, quantity: Math.max(1, parseInt(e.target.value || '1', 10)) } : c)))}
                      className={`${inputCls} col-span-2`}
                      title="Qty"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={l.unit_price}
                      onChange={(e) => setCart(cart.map((c, i) => (i === idx ? { ...c, unit_price: parseFloat(e.target.value || '0') } : c)))}
                      className={`${inputCls} col-span-2`}
                      title="Rate"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={l.discount_amount}
                      onChange={(e) => setCart(cart.map((c, i) => (i === idx ? { ...c, discount_amount: parseFloat(e.target.value || '0') } : c)))}
                      className={`${inputCls} col-span-2`}
                      title="Discount"
                    />
                    <span className="col-span-1 text-right font-semibold">{l.tax_rate}%</span>
                    <button
                      type="button"
                      onClick={() => setCart(cart.filter((_, i) => i !== idx))}
                      className="col-span-1 flex justify-end text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <Card title="Customer & Payment Checkout">
          <div className="space-y-3">
            <Field label="Customer *">
              <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={inputCls}>
                <option value="">Select customer…</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.full_name} ({c.mobile}) — {c.loyalty_points} pts</option>
                ))}
              </select>
            </Field>

            <Field label="Supply Type (GST)">
              <select value={supplyType} onChange={(e) => setSupplyType(e.target.value as 'INTRA_STATE' | 'INTER_STATE')} className={inputCls}>
                <option value="INTRA_STATE">Intra-State (CGST + SGST)</option>
                <option value="INTER_STATE">Inter-State (IGST)</option>
              </select>
            </Field>

            <div className="grid grid-cols-2 gap-2">
              <Field label="Coupon Code">
                <input value={couponCode} onChange={(e) => setCouponCode(e.target.value)} placeholder="OPTIONAL" className={inputCls} />
              </Field>
              <Field label="Redeem Loyalty Pts">
                <input type="number" min={0} value={redeemPoints} onChange={(e) => setRedeemPoints(e.target.value)} className={inputCls} />
              </Field>
            </div>

            <Field label="Additional Charges (₹)">
              <input type="number" min={0} value={additionalCharges} onChange={(e) => setAdditionalCharges(e.target.value)} className={inputCls} />
            </Field>

            <div className="rounded-lg bg-slate-50 p-3 text-xs space-y-1">
              <div className="flex justify-between"><span>Taxable Value</span><span>{formatINR(totals.taxable)}</span></div>
              <div className="flex justify-between"><span>Total GST</span><span>{formatINR(totals.tax)}</span></div>
              <div className="flex justify-between border-t border-slate-200 pt-1 text-sm font-bold text-slate-900">
                <span>Payable Total</span><span>{formatINR(totals.grand)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Split / Mixed Payments</span>
                <button
                  type="button"
                  onClick={() => setPayments([...payments, { payment_method: 'CASH', amount: '', reference_no: '' }])}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  + Add Split
                </button>
              </div>
              {payments.map((p, idx) => (
                <div key={idx} className="grid grid-cols-3 gap-1.5">
                  <select
                    value={p.payment_method}
                    onChange={(e) => setPayments(payments.map((x, i) => (i === idx ? { ...x, payment_method: e.target.value } : x)))}
                    className={inputCls}
                  >
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash</option>
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Amount ₹"
                    value={p.amount}
                    onChange={(e) => setPayments(payments.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))}
                    className={inputCls}
                  />
                  <input
                    placeholder="Ref No"
                    value={p.reference_no}
                    onChange={(e) => setPayments(payments.map((x, i) => (i === idx ? { ...x, reference_no: e.target.value } : x)))}
                    className={inputCls}
                  />
                </div>
              ))}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setPayments([{ payment_method: payments[0]?.payment_method || 'UPI', amount: totals.grand.toFixed(2), reference_no: '' }])}
              >
                Fill Full Amount ({formatINR(totals.grand)})
              </Button>
            </div>

            <Button className="w-full" disabled={submitting} onClick={checkout}>
              {submitting ? 'Generating Invoice…' : 'Generate GST Tax Invoice'}
            </Button>
          </div>
        </Card>
      </div>

      <Modal open={quickCustOpen} title="Quick Register Customer" onClose={() => setQuickCustOpen(false)} maxWidth="max-w-md">
        <form onSubmit={submitQuickCust} className="space-y-3">
          <Field label="Full Name *"><input required value={qcName} onChange={(e) => setQcName(e.target.value)} className={inputCls} /></Field>
          <Field label="Mobile Number *"><input required value={qcMobile} onChange={(e) => setQcMobile(e.target.value)} className={inputCls} /></Field>
          <Button type="submit" className="w-full">Save &amp; Select</Button>
        </form>
      </Modal>
    </div>
  );
}
