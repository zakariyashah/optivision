import React, { useEffect, useMemo, useState } from 'react';
import { Download, Package, Plus, Printer, Search, Trash2, UserPlus } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { CUSTOMER_GROUPS, OPTICAL_PRESETS, calcLineTotals, storeApi } from '../lib/store';
import { formatINR } from '../lib/format';
import type { Coupon, Customer, Invoice, Product } from '../types';
import { AlertBanner, Badge, Button, Card, Field, Modal, inputCls, statusTone } from '../components/ui';

interface CartLine {
  product_id?: string | null;
  description: string;
  hsn_sac: string;
  quantity: number;
  unit_price: number;
  discount_amount: number;
  gst_rate: number;
}

export function PosPage() {
  const { user } = useAuth();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [productQuery, setProductQuery] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [supplyType, setSupplyType] = useState<'INTRA_STATE' | 'INTER_STATE'>('INTRA_STATE');
  const [items, setItems] = useState<CartLine[]>([
    {
      description: OPTICAL_PRESETS[0].description,
      hsn_sac: OPTICAL_PRESETS[0].hsn_sac,
      quantity: 1,
      unit_price: parseFloat(OPTICAL_PRESETS[0].unit_price),
      discount_amount: 0,
      gst_rate: parseFloat(OPTICAL_PRESETS[0].gst_rate),
    },
  ]);

  const [couponCode, setCouponCode] = useState('');
  const [payments, setPayments] = useState<{ payment_method: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER'; amount: number }[]>([
    { payment_method: 'UPI', amount: 0 },
  ]);

  const [createdInvoice, setCreatedInvoice] = useState<Invoice | null>(null);
  const [alert, setAlert] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [addCustOpen, setAddCustOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMobile, setNewMobile] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newGroup, setNewGroup] = useState('General');

  useEffect(() => {
    Promise.all([storeApi.listCustomers(), storeApi.listCoupons(), storeApi.listProducts()]).then(([c, cpns, prods]) => {
      setCustomers(c);
      setCoupons(cpns);
      setProducts(prods.filter((p) => p.is_active));
      if (c.length > 0) setCustomerId(c[0].id);
    });
  }, []);

  const matchingProducts = useMemo(() => {
    const term = productQuery.trim().toLowerCase();
    const list = term
      ? products.filter(
          (p) =>
            p.product_name.toLowerCase().includes(term) ||
            p.sku.toLowerCase().includes(term) ||
            (p.barcode || '').toLowerCase().includes(term)
        )
      : products;
    return list.slice(0, 6);
  }, [products, productQuery]);

  const totals = useMemo(() => {
    let taxable = 0;
    let tax = 0;
    let rawGrand = 0;
    items.forEach((it) => {
      const r = calcLineTotals(it.quantity, it.unit_price, it.discount_amount, it.gst_rate, supplyType);
      taxable += parseFloat(r.taxable);
      tax += parseFloat(r.taxTotal);
      rawGrand += parseFloat(r.lineTotal);
    });
    const matchedCoupon = coupons.find(
      (c) => c.code === couponCode.trim().toUpperCase() && c.is_active && rawGrand >= parseFloat(c.min_order_amount)
    );
    const couponDisc = matchedCoupon
      ? matchedCoupon.discount_type === 'PERCENT'
        ? (rawGrand * parseFloat(matchedCoupon.discount_value)) / 100
        : parseFloat(matchedCoupon.discount_value)
      : 0;
    const grandTotal = Math.max(0, rawGrand - couponDisc);
    return { taxable, tax, couponDisc, grandTotal, matchedCoupon };
  }, [items, supplyType, couponCode, coupons]);

  const paidTotal = payments.reduce((a, p) => a + (Number.isFinite(p.amount) ? p.amount : 0), 0);
  const balanceDue = Math.max(0, totals.grandTotal - paidTotal);

  const addCatalogProduct = (p: Product) => {
    setItems((prev) => [
      ...prev,
      {
        product_id: p.id,
        description: `${p.product_name} (${p.sku})`,
        hsn_sac: p.hsn_sac || '9003',
        quantity: 1,
        unit_price: parseFloat(p.selling_price) || 0,
        discount_amount: 0,
        gst_rate: parseFloat(p.gst_rate) || 12,
      },
    ]);
  };

  const addPreset = (p: (typeof OPTICAL_PRESETS)[number]) => {
    setItems((prev) => [
      ...prev,
      {
        description: p.description,
        hsn_sac: p.hsn_sac,
        quantity: 1,
        unit_price: parseFloat(p.unit_price),
        discount_amount: 0,
        gst_rate: parseFloat(p.gst_rate),
      },
    ]);
  };

  const handleQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const cust = await storeApi.createCustomer({
        full_name: newName,
        mobile: newMobile,
        email: newEmail,
        group_tag: newGroup,
      });
      setCustomers((prev) => [cust, ...prev]);
      setCustomerId(cust.id);
      setAddCustOpen(false);
      setNewName('');
      setNewMobile('');
      setNewEmail('');
      setAlert({ tone: 'success', text: `Customer ${cust.full_name} added and selected.` });
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to create customer' });
    }
  };

  const handleIssueInvoice = async () => {
    if (!customerId) {
      setAlert({ tone: 'error', text: 'Select a customer before issuing invoice.' });
      return;
    }
    setSubmitting(true);
    setAlert(null);
    try {
      const inv = await storeApi.createInvoice({
        customer_id: customerId,
        supply_type: supplyType,
        items,
        payments,
        coupon_code: couponCode || undefined,
        created_by_email: user?.email,
      });
      setCreatedInvoice(inv);
      const updatedProds = await storeApi.listProducts();
      setProducts(updatedProds.filter((p) => p.is_active));
      setAlert({ tone: 'success', text: `Invoice ${inv.invoice_number} issued (${inv.payment_status}).` });
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Billing failed' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">POS & GST Billing</h1>
          <p className="text-xs text-slate-500">Fast optical counter billing, live product lookup, GST calculation & split payments</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => setAddCustOpen(true)}>
          <UserPlus className="h-4 w-4" /> Quick Add Customer
        </Button>
      </div>

      {alert && <AlertBanner tone={alert.tone} message={alert.text} onClose={() => setAlert(null)} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card title="1. Customer & Tax Supply Type">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Select Customer" required>
                <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={inputCls}>
                  <option value="">-- Choose Customer --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name} ({c.mobile}) — {c.group_tag}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="GST Supply Type">
                <select
                  value={supplyType}
                  onChange={(e) => setSupplyType(e.target.value as 'INTRA_STATE' | 'INTER_STATE')}
                  className={inputCls}
                >
                  <option value="INTRA_STATE">Intra-State (CGST + SGST)</option>
                  <option value="INTER_STATE">Inter-State (IGST)</option>
                </select>
              </Field>
            </div>
          </Card>

          <Card title="2. Add Catalog Products or Optical Presets" subtitle="Scan barcode, pick catalog items with live stock, or add custom lines">
            <div className="mb-3 relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder="Search catalog by product name, SKU, or barcode…"
                className={`${inputCls} pl-9`}
              />
            </div>

            {matchingProducts.length > 0 && (
              <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {matchingProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addCatalogProduct(p)}
                    className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white p-2 text-left text-xs hover:border-blue-400 hover:bg-blue-50/40"
                  >
                    {p.image_url ? (
                      <img src={p.image_url} alt={p.product_name} className="h-9 w-9 rounded object-cover" />
                    ) : (
                      <div className="flex h-9 w-9 items-center justify-center rounded bg-slate-100 text-slate-400">
                        <Package className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-slate-900">{p.product_name}</p>
                      <p className="text-[11px] text-slate-500">
                        {p.sku} • {formatINR(p.selling_price)} • Stock: {p.current_stock}
                      </p>
                    </div>
                    <Plus className="h-4 w-4 text-blue-700" />
                  </button>
                ))}
              </div>
            )}

            <div className="mb-4 flex flex-wrap gap-1.5">
              {OPTICAL_PRESETS.map((p) => (
                <button
                  key={p.description}
                  type="button"
                  onClick={() => addPreset(p)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-800"
                >
                  + {p.description.split('+')[0].trim()} (₹{p.unit_price})
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 items-end gap-2 rounded-lg border border-slate-200 p-3">
                  <div className="col-span-12 sm:col-span-5">
                    <Field label="Description">
                      <input
                        value={item.description}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))
                          )
                        }
                        className={inputCls}
                      />
                    </Field>
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <Field label="Qty">
                      <input
                        type="number"
                        min={1}
                        value={item.quantity}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, quantity: Number(e.target.value) || 1 } : x))
                          )
                        }
                        className={inputCls}
                      />
                    </Field>
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <Field label="Rate (₹)">
                      <input
                        type="number"
                        min={0}
                        value={item.unit_price}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, unit_price: Number(e.target.value) || 0 } : x))
                          )
                        }
                        className={inputCls}
                      />
                    </Field>
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <Field label="GST %">
                      <select
                        value={item.gst_rate}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, gst_rate: Number(e.target.value) } : x))
                          )
                        }
                        className={inputCls}
                      >
                        <option value={0}>0%</option>
                        <option value={5}>5%</option>
                        <option value={12}>12%</option>
                        <option value={18}>18%</option>
                        <option value={28}>28%</option>
                      </select>
                    </Field>
                  </div>
                  <div className="col-span-12 flex justify-end sm:col-span-1">
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                      aria-label="Remove item"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { description: 'Custom Optical Item', hsn_sac: '9003', quantity: 1, unit_price: 1000, discount_amount: 0, gst_rate: 12 },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Custom Line
              </Button>
            </div>
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="3. Payment & Invoice Summary">
            <div className="space-y-3 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Taxable Value</span>
                <span>{formatINR(totals.taxable)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Total GST</span>
                <span>{formatINR(totals.tax)}</span>
              </div>
              {totals.couponDisc > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Coupon ({totals.matchedCoupon?.code})</span>
                  <span>-{formatINR(totals.couponDisc)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
                <span>Payable Total</span>
                <span>{formatINR(totals.grandTotal)}</span>
              </div>

              <Field label="Loyalty Coupon Code">
                <input
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  placeholder="e.g. OPTI10"
                  className={inputCls}
                />
              </Field>

              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Split Payment Rows</span>
                  <button
                    type="button"
                    onClick={() => setPayments((p) => [...p, { payment_method: 'CASH', amount: 0 }])}
                    className="text-xs font-medium text-blue-700 hover:underline"
                  >
                    + Add Split
                  </button>
                </div>
                {payments.map((pay, idx) => (
                  <div key={idx} className="grid grid-cols-2 gap-2">
                    <select
                      value={pay.payment_method}
                      onChange={(e) =>
                        setPayments((prev) =>
                          prev.map((p, i) =>
                            i === idx ? { ...p, payment_method: e.target.value as 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' } : p
                          )
                        )
                      }
                      className={inputCls}
                    >
                      <option value="UPI">UPI</option>
                      <option value="CASH">Cash</option>
                      <option value="CARD">Card</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      value={pay.amount}
                      onChange={(e) =>
                        setPayments((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, amount: Number(e.target.value) || 0 } : p))
                        )
                      }
                      className={inputCls}
                    />
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setPayments([{ payment_method: payments[0]?.payment_method || 'UPI', amount: Number(totals.grandTotal.toFixed(2)) }])}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  Fill Full Payable Amount ({formatINR(totals.grandTotal)})
                </button>
              </div>

              <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                <span>Balance Due After Payment</span>
                <span className="font-semibold text-slate-900">{formatINR(balanceDue)}</span>
              </div>

              <Button onClick={handleIssueInvoice} disabled={submitting} className="w-full">
                {submitting ? 'Generating Invoice…' : 'Issue GST Invoice'}
              </Button>
            </div>
          </Card>

          {createdInvoice && (
            <Card title="Latest Issued Receipt">
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">{createdInvoice.invoice_number}</span>
                  <Badge tone={statusTone(createdInvoice.payment_status)}>{createdInvoice.payment_status}</Badge>
                </div>
                <p className="text-slate-600">Customer: {createdInvoice.customer_name}</p>
                <p className="text-slate-600">Total: {formatINR(createdInvoice.grand_total)} | Paid: {formatINR(createdInvoice.amount_paid)}</p>
                <div className="flex gap-2 pt-2">
                  <Button size="sm" variant="secondary" onClick={() => storeApi.downloadInvoicePdf(createdInvoice, false)}>
                    <Download className="h-3.5 w-3.5" /> A4 PDF
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => storeApi.downloadInvoicePdf(createdInvoice, true)}>
                    <Printer className="h-3.5 w-3.5" /> 80mm Receipt
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>

      <Modal open={addCustOpen} onClose={() => setAddCustOpen(false)} title="Quick Add Customer">
        <form onSubmit={handleQuickCustomer} className="space-y-3">
          <Field label="Full Name" required>
            <input required value={newName} onChange={(e) => setNewName(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Mobile Number" required>
            <input required value={newMobile} onChange={(e) => setNewMobile(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Email">
            <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className={inputCls} />
          </Field>
          <Field label="CRM Group">
            <select value={newGroup} onChange={(e) => setNewGroup(e.target.value)} className={inputCls}>
              {CUSTOMER_GROUPS.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setAddCustOpen(false)}>Cancel</Button>
            <Button type="submit">Save Customer</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
