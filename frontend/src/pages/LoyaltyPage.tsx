import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../lib/api';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

export function LoyaltyPage() {
  const [coupons, setCoupons] = useState<Array<{ id: string; code: string; discount_type: string; discount_value: string; min_order_amount: string; times_used: number; is_active: boolean }>>([]);
  const [campaigns, setCampaigns] = useState<Array<{ id: string; name: string; segment_filter: string; status: string; target_count: number; sent_count: number; failed_count: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [cpOpen, setCpOpen] = useState(false);
  const [campOpen, setCampOpen] = useState(false);
  const [cpForm, setCpForm] = useState({ code: '', description: '', discount_type: 'PERCENT', discount_value: '10', min_order_amount: '1000' });
  const [campForm, setCampForm] = useState({ name: '', segment_filter: 'ALL', message_body: 'Hello {{customer_name}}, visit {{store_name}} for our seasonal eyewear privilege!' });

  const load = async () => {
    setLoading(true);
    try {
      const [c, cp] = await Promise.all([
        api.get<typeof coupons>('/customers/coupons'),
        api.get<typeof campaigns>('/customers/campaigns'),
      ]);
      setCoupons(c); setCampaigns(cp);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load loyalty & campaigns');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const createCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/customers/coupons', cpForm);
      setCpOpen(false);
      setSuccess('Discount coupon created.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  };

  const launchCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.post<{ target_count: number; sent_count: number }>('/customers/campaigns', campForm);
      setCampOpen(false);
      setSuccess(`Campaign processed for ${res.target_count} customers (Sent: ${res.sent_count}).`);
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
          <h1 className="text-xl font-bold text-slate-900">Loyalty, Coupons &amp; Campaigns</h1>
          <p className="text-xs text-slate-500">Points earn/redeem rules · Discount coupons · Consent-gated WhatsApp campaigns</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setCpOpen(true)}><Plus className="h-4 w-4" /> New Coupon</Button>
          <Button onClick={() => setCampOpen(true)}><Plus className="h-4 w-4" /> New Campaign</Button>
        </div>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />
      <AlertBanner kind="success" message={success} onClose={() => setSuccess(null)} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="Discount Coupons">
          <DataTable
            rows={coupons}
            columns={[
              { header: 'Code', render: (c) => <span className="font-bold">{c.code}</span> },
              { header: 'Value', render: (c) => c.discount_type === 'PERCENT' ? `${c.discount_value}%` : `₹${c.discount_value}` },
              { header: 'Min Order', render: (c) => `₹${c.min_order_amount}` },
              { header: 'Used', render: (c) => c.times_used },
            ]}
          />
        </Card>

        <Card title="Marketing Campaigns">
          <DataTable
            rows={campaigns}
            columns={[
              { header: 'Campaign', render: (c) => c.name },
              { header: 'Segment', render: (c) => <Badge tone="info">{c.segment_filter}</Badge> },
              { header: 'Delivery', render: (c) => `Targets: ${c.target_count} · Sent: ${c.sent_count}` },
              { header: 'Status', render: (c) => <Badge tone={statusTone(c.status)}>{c.status}</Badge> },
            ]}
          />
        </Card>
      </div>

      <Modal open={cpOpen} title="Create Discount Coupon" onClose={() => setCpOpen(false)} maxWidth="max-w-md">
        <form onSubmit={createCoupon} className="space-y-3">
          <Field label="Coupon Code *"><input required value={cpForm.code} onChange={(e) => setCpForm({ ...cpForm, code: e.target.value.toUpperCase() })} className={inputCls} /></Field>
          <Field label="Discount Type">
            <select value={cpForm.discount_type} onChange={(e) => setCpForm({ ...cpForm, discount_type: e.target.value })} className={inputCls}>
              <option value="PERCENT">Percentage (%)</option><option value="FLAT">Flat INR (₹)</option>
            </select>
          </Field>
          <Field label="Discount Value *"><input type="number" required value={cpForm.discount_value} onChange={(e) => setCpForm({ ...cpForm, discount_value: e.target.value })} className={inputCls} /></Field>
          <Field label="Min Order Amount (₹)"><input type="number" value={cpForm.min_order_amount} onChange={(e) => setCpForm({ ...cpForm, min_order_amount: e.target.value })} className={inputCls} /></Field>
          <Button type="submit" className="w-full">Save Coupon</Button>
        </form>
      </Modal>

      <Modal open={campOpen} title="Launch Segmented Campaign" onClose={() => setCampOpen(false)} maxWidth="max-w-md">
        <form onSubmit={launchCampaign} className="space-y-3">
          <Field label="Campaign Name *"><input required value={campForm.name} onChange={(e) => setCampForm({ ...campForm, name: e.target.value })} className={inputCls} /></Field>
          <Field label="Customer Segment">
            <select value={campForm.segment_filter} onChange={(e) => setCampForm({ ...campForm, segment_filter: e.target.value })} className={inputCls}>
              <option value="ALL">All Customers</option><option value="VIP">VIP</option><option value="REGULAR">Regular</option><option value="CORPORATE">Corporate</option>
            </select>
          </Field>
          <Field label="Message Body *"><textarea rows={3} required value={campForm.message_body} onChange={(e) => setCampForm({ ...campForm, message_body: e.target.value })} className={inputCls} /></Field>
          <Button type="submit" className="w-full">Send / Log Campaign</Button>
        </form>
      </Modal>
    </div>
  );
}
