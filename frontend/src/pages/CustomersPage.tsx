import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { GitMerge, Plus, Search } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateIST } from '../lib/format';
import type { Customer } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls } from '../components/ui';

const custSchema = z.object({
  full_name: z.string().min(2, 'Full name required'),
  mobile: z.string().min(10, 'Valid 10-digit Indian mobile number required'),
  email: z.string().email('Invalid email').optional().or(z.literal('')),
  city: z.string().optional(),
  category: z.string(),
  whatsapp_opt_in: z.boolean(),
  notes: z.string().optional(),
});

type CustForm = z.infer<typeof custSchema>;

export function CustomersPage() {
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') || '');
  const [rows, setRows] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [openAdd, setOpenAdd] = useState(false);
  const [openMerge, setOpenMerge] = useState(false);
  const [primaryId, setPrimaryId] = useState('');
  const [dupId, setDupId] = useState('');

  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<CustForm>({
    resolver: zodResolver(custSchema),
    defaultValues: { category: 'REGULAR', whatsapp_opt_in: true },
  });

  const load = async (query = q) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ items: Customer[] }>(`/customers?q=${encodeURIComponent(query)}&page_size=200`);
      setRows(res.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(params.get('q') || '');
  }, [params]);

  const onCreate = async (val: CustForm) => {
    setModalError(null);
    try {
      await api.post('/customers', {
        ...val,
        email: val.email || null,
      });
      setOpenAdd(false);
      reset();
      setSuccess('Customer registered successfully.');
      await load();
    } catch (e) {
      setModalError(e instanceof Error ? e.message : 'Could not create customer');
    }
  };

  const onMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      const res = await api.post<{ message: string }>('/customers/merge', {
        primary_customer_id: primaryId,
        duplicate_customer_id: dupId,
      });
      setSuccess(res.message);
      setOpenMerge(false);
      await load();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Merge failed');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Customers (CRM)</h1>
          <p className="text-xs text-slate-500">Search by name, mobile number, or Customer ID · Duplicate prevention active</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setOpenMerge(true)}>
            <GitMerge className="h-4 w-4" /> Merge Duplicates
          </Button>
          <Button onClick={() => setOpenAdd(true)}>
            <Plus className="h-4 w-4" /> New Customer
          </Button>
        </div>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />
      <AlertBanner kind="success" message={success} onClose={() => setSuccess(null)} />

      <Card>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load();
          }}
          className="mb-4 flex gap-2"
        >
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, 10-digit mobile, CUST-0001…"
              className={`${inputCls} pl-9`}
            />
          </div>
          <Button type="submit" variant="secondary">Search</Button>
        </form>

        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            rows={rows}
            columns={[
              {
                header: 'Customer',
                render: (c) => (
                  <div>
                    <Link to={`/customers/${c.id}`} className="font-semibold text-blue-700 hover:underline">
                      {c.full_name}
                    </Link>
                    <p className="text-xs text-slate-500">{c.customer_code}</p>
                  </div>
                ),
              },
              { header: 'Mobile', render: (c) => c.mobile },
              { header: 'Category', render: (c) => <Badge tone="info">{c.category}</Badge> },
              { header: 'Loyalty', render: (c) => `${c.loyalty_points} pts (${c.loyalty_tier})` },
              { header: 'WhatsApp', render: (c) => <Badge tone={c.whatsapp_opt_in ? 'success' : 'warning'}>{c.whatsapp_opt_in ? 'Opted In' : 'Opted Out'}</Badge> },
              { header: 'Registered', render: (c) => formatDateIST(c.registered_at) },
              {
                header: 'Profile',
                render: (c) => (
                  <Link to={`/customers/${c.id}`} className="text-xs font-semibold text-blue-700 hover:underline">
                    View 360°
                  </Link>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Modal open={openAdd} title="Register New Customer" onClose={() => { setOpenAdd(false); setModalError(null); }}>
        <div className="mb-3"><AlertBanner kind="error" message={modalError} onClose={() => setModalError(null)} /></div>
        <form onSubmit={handleSubmit(onCreate)} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full Name *" error={errors.full_name?.message}>
            <input {...register('full_name')} className={inputCls} />
          </Field>
          <Field label="Mobile Number *" error={errors.mobile?.message}>
            <input {...register('mobile')} className={inputCls} placeholder="98XXXXXXXX" />
          </Field>
          <Field label="Email" error={errors.email?.message}>
            <input {...register('email')} type="email" className={inputCls} />
          </Field>
          <Field label="City">
            <input {...register('city')} className={inputCls} />
          </Field>
          <Field label="Category">
            <select {...register('category')} className={inputCls}>
              <option value="REGULAR">Regular</option>
              <option value="VIP">VIP</option>
              <option value="CORPORATE">Corporate</option>
            </select>
          </Field>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" {...register('whatsapp_opt_in')} className="h-4 w-4 rounded" />
              Customer consents to WhatsApp order updates
            </label>
          </div>
          <div className="sm:col-span-2">
            <Field label="Notes">
              <textarea {...register('notes')} rows={2} className={inputCls} />
            </Field>
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpenAdd(false)}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Register Customer'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={openMerge} title="Merge Duplicate Customer Records" onClose={() => { setOpenMerge(false); setModalError(null); }} maxWidth="max-w-lg">
        <div className="mb-3"><AlertBanner kind="error" message={modalError} onClose={() => setModalError(null)} /></div>
        <form onSubmit={onMerge} className="space-y-4">
          <Field label="Primary Customer (Keep)">
            <select required value={primaryId} onChange={(e) => setPrimaryId(e.target.value)} className={inputCls}>
              <option value="">Select primary…</option>
              {rows.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>)}
            </select>
          </Field>
          <Field label="Duplicate Customer (Merge & Archive)">
            <select required value={dupId} onChange={(e) => setDupId(e.target.value)} className={inputCls}>
              <option value="">Select duplicate…</option>
              {rows.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>)}
            </select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpenMerge(false)}>Cancel</Button>
            <Button type="submit" variant="danger">Merge Records</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
