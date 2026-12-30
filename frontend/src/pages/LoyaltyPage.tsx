import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, MessageSquare, Plus, Tag } from 'lucide-react';
import { round2, storeApi } from '../lib/store';
import { formatINR } from '../lib/format';
import type { Coupon, Customer } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

export function LoyaltyPage() {
  const [loading, setLoading] = useState(true);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [alert, setAlert] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const [couponModal, setCouponModal] = useState(false);
  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'PERCENT' | 'FLAT'>('PERCENT');
  const [discountValue, setDiscountValue] = useState('10');
  const [minOrder, setMinOrder] = useState('1500');

  const [redeemCust, setRedeemCust] = useState<Customer | null>(null);
  const [redeemPts, setRedeemPts] = useState('50');

  const load = async () => {
    setLoading(true);
    try {
      const [c, cpns] = await Promise.all([storeApi.listCustomers(), storeApi.listCoupons()]);
      setCustomers(c);
      setCoupons(cpns);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await storeApi.createCoupon({
        code,
        discount_type: discountType,
        discount_value: parseFloat(discountValue),
        min_order_amount: parseFloat(minOrder) || 0,
      });
      setCouponModal(false);
      setCode('');
      setAlert({ tone: 'success', text: 'Discount coupon created.' });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Unable to create coupon' });
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!redeemCust) return;
    const ptsToDeduct = parseFloat(redeemPts);
    const current = parseFloat(redeemCust.loyalty_points || '0');
    if (ptsToDeduct <= 0 || ptsToDeduct > current) {
      setAlert({ tone: 'error', text: 'Redemption points must be between 1 and current balance.' });
      return;
    }
    const nextPts = current - ptsToDeduct;
    await storeApi.updateCustomer(redeemCust.id, {
      loyalty_points: round2(nextPts),
      loyalty_tier: nextPts >= 300 ? 'GOLD' : 'SILVER',
    });
    setRedeemCust(null);
    setAlert({ tone: 'success', text: `Redeemed ${ptsToDeduct} loyalty points for ${redeemCust.full_name}.` });
    await load();
  };

  if (loading) return <LoadingState label="Loading loyalty & coupons…" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Loyalty & Campaigns</h1>
          <p className="text-xs text-slate-500">Customer reward points, membership tiers, referrals & POS discount coupons</p>
        </div>
        <div className="flex gap-2">
          <Link to="/communications?group=VIP">
            <Button size="sm" variant="secondary">
              <MessageSquare className="h-4 w-4" /> Push VIP Campaign
            </Button>
          </Link>
          <Button size="sm" onClick={() => setCouponModal(true)}>
            <Plus className="h-4 w-4" /> New Coupon
          </Button>
        </div>
      </div>

      {alert && <AlertBanner tone={alert.tone} message={alert.text} onClose={() => setAlert(null)} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Active POS Discount Coupons" action={<Tag className="h-4 w-4 text-blue-700" />}>
          <DataTable
            rows={coupons}
            emptyTitle="No coupons created yet"
            columns={[
              { key: 'c', header: 'Code', render: (c) => <code className="rounded bg-blue-50 px-2 py-0.5 font-semibold text-blue-800">{c.code}</code> },
              {
                key: 'v',
                header: 'Discount',
                render: (c) => (c.discount_type === 'PERCENT' ? `${c.discount_value}%` : formatINR(c.discount_value)),
              },
              { key: 'm', header: 'Min Order', render: (c) => formatINR(c.min_order_amount) },
              { key: 'u', header: 'Uses', render: (c) => c.usage_count },
              {
                key: 's',
                header: 'Status',
                render: (c) => (
                  <button
                    onClick={() => storeApi.toggleCoupon(c.id, !c.is_active).then(load)}
                    className="cursor-pointer"
                  >
                    <Badge tone={c.is_active ? 'emerald' : 'slate'}>{c.is_active ? 'ACTIVE' : 'PAUSED'}</Badge>
                  </button>
                ),
              },
            ]}
          />
        </Card>

        <Card title="Customer Loyalty & Referrals" action={<Award className="h-4 w-4 text-amber-600" />}>
          <DataTable
            rows={customers}
            emptyTitle="No loyalty accounts"
            columns={[
              { key: 'n', header: 'Customer', render: (c) => <Link to={`/customers/${c.id}`} className="font-semibold text-blue-700 hover:underline">{c.full_name}</Link> },
              { key: 't', header: 'Tier', render: (c) => <Badge tone={statusTone(c.loyalty_tier)}>{c.loyalty_tier}</Badge> },
              { key: 'p', header: 'Points', align: 'right', render: (c) => <span className="font-semibold">{c.loyalty_points}</span> },
              { key: 'r', header: 'Referral', render: (c) => <code className="text-xs">{c.referral_code}</code> },
              {
                key: 'a',
                header: 'Redeem',
                render: (c) => (
                  <Button size="sm" variant="secondary" disabled={parseFloat(c.loyalty_points) <= 0} onClick={() => setRedeemCust(c)}>
                    Redeem
                  </Button>
                ),
              },
            ]}
          />
        </Card>
      </div>

      <Modal open={couponModal} onClose={() => setCouponModal(false)} title="Create Loyalty Coupon">
        <form onSubmit={handleCreateCoupon} className="space-y-3">
          <Field label="Coupon Code" required>
            <input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="FESTIVE15" className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Discount Type">
              <select value={discountType} onChange={(e) => setDiscountType(e.target.value as 'PERCENT' | 'FLAT')} className={inputCls}>
                <option value="PERCENT">Percentage (%)</option>
                <option value="FLAT">Flat Amount (₹)</option>
              </select>
            </Field>
            <Field label="Discount Value" required>
              <input type="number" required value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Minimum Order Amount (₹)">
            <input type="number" value={minOrder} onChange={(e) => setMinOrder(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCouponModal(false)}>Cancel</Button>
            <Button type="submit">Create Coupon</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(redeemCust)} onClose={() => setRedeemCust(null)} title={`Redeem Points — ${redeemCust?.full_name || ''}`}>
        <form onSubmit={handleRedeem} className="space-y-3">
          <p className="text-xs text-slate-600">Current Balance: <strong>{redeemCust?.loyalty_points} pts</strong></p>
          <Field label="Points to Redeem" required>
            <input type="number" required value={redeemPts} onChange={(e) => setRedeemPts(e.target.value)} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRedeemCust(null)}>Cancel</Button>
            <Button type="submit">Confirm Redemption</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
