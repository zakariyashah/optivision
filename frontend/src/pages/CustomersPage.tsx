import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, GitMerge, Plus, Search, Upload } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { CUSTOMER_GROUPS, buildCsvText, storeApi } from '../lib/store';
import { formatDateIST } from '../lib/format';
import type { Customer } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

export function CustomersPage() {
  const { hasPermission } = useAuth();
  const canBulkManage = hasPermission('products:manage') || hasPermission('settings:manage');
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [q, setQ] = useState(searchParams.get('q') || '');
  const [groupFilter, setGroupFilter] = useState('ALL');
  const [alert, setAlert] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [primaryId, setPrimaryId] = useState('');
  const [duplicateId, setDuplicateId] = useState('');
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState({
    full_name: '',
    mobile: '',
    email: '',
    city: '',
    category: 'Regular',
    group_tag: 'General',
    notes: '',
    whatsapp_opt_in: true,
    email_opt_in: true,
  });

  const load = async () => {
    setLoading(true);
    try {
      const list = await storeApi.listCustomers(q, groupFilter);
      setCustomers(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [groupFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    load();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await storeApi.createCustomer(form);
      setAddOpen(false);
      setForm({
        full_name: '',
        mobile: '',
        email: '',
        city: '',
        category: 'Regular',
        group_tag: 'General',
        notes: '',
        whatsapp_opt_in: true,
        email_opt_in: true,
      });
      setAlert({ tone: 'success', text: 'Customer profile registered.' });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Unable to save customer' });
    }
  };

  const handleMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await storeApi.mergeCustomers(primaryId, duplicateId);
      setMergeOpen(false);
      setAlert({ tone: 'success', text: 'Customer records merged successfully.' });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Merge failed' });
    }
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = await storeApi.importCustomersCsv(text);
      setAlert({
        tone: 'success',
        text: `Imported/updated ${res.imported} customer(s)${res.syncedToSupabase ? ' directly in Supabase!' : ' in local CRM.'}${res.skipped > 0 ? ` (${res.skipped} skipped)` : ''}`,
      });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'CSV import failed' });
    }
  };

  const exportCsv = () => {
    const headers = ['customer_code', 'full_name', 'mobile', 'email', 'city', 'category', 'group_tag', 'whatsapp_opt_in', 'email_opt_in', 'notes'];
    const rows = customers.map((c) => [
      c.customer_code,
      c.full_name,
      c.mobile,
      c.email,
      c.city,
      c.category,
      c.group_tag,
      c.whatsapp_opt_in,
      c.email_opt_in,
      c.notes,
    ]);
    const csv = buildCsvText(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'optivision-customers.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Customers (CRM)</h1>
          <p className="text-xs text-slate-500">Customer profiles, segments/groups, opt-ins, CSV sync & 360° timelines</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={exportCsv}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
          {canBulkManage && (
            <>
              <input ref={csvInputRef} type="file" accept=".csv,text/csv" onChange={handleCsvImport} className="hidden" />
              <Button size="sm" variant="secondary" onClick={() => csvInputRef.current?.click()}>
                <Upload className="h-4 w-4" /> Import CSV
              </Button>
            </>
          )}
          <Button size="sm" variant="secondary" onClick={() => setMergeOpen(true)}>
            <GitMerge className="h-4 w-4" /> Merge Duplicates
          </Button>
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" /> Add Customer
          </Button>
        </div>
      </div>

      {alert && <AlertBanner tone={alert.tone} message={alert.text} onClose={() => setAlert(null)} />}

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <form onSubmit={handleSearchSubmit} className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, mobile, email, CUS code…"
              className={`${inputCls} pl-9`}
            />
          </form>
          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className={`${inputCls} w-auto min-w-[180px]`}
          >
            <option value="ALL">All Customer Groups</option>
            {CUSTOMER_GROUPS.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
          <Button size="sm" variant="secondary" onClick={load}>
            Search
          </Button>
        </div>

        {loading ? (
          <LoadingState label="Loading CRM directory…" />
        ) : (
          <DataTable
            rows={customers}
            emptyTitle="No matching customers"
            columns={[
              {
                key: 'name',
                header: 'Customer',
                render: (c) => (
                  <div>
                    <Link to={`/customers/${c.id}`} className="font-semibold text-blue-700 hover:underline">
                      {c.full_name}
                    </Link>
                    <p className="text-xs text-slate-500">{c.customer_code} • {c.city || '—'}</p>
                  </div>
                ),
              },
              {
                key: 'contact',
                header: 'Mobile & Email',
                render: (c) => (
                  <div className="text-xs">
                    <p className="font-medium text-slate-800">{c.mobile}</p>
                    <p className="text-slate-500">{c.email || '—'}</p>
                  </div>
                ),
              },
              {
                key: 'group',
                header: 'Group',
                render: (c) => <Badge tone={statusTone(c.group_tag)}>{c.group_tag}</Badge>,
              },
              {
                key: 'consent',
                header: 'Opt-In',
                render: (c) => (
                  <div className="flex gap-1">
                    {c.whatsapp_opt_in && <Badge tone="emerald">WA</Badge>}
                    {c.email_opt_in && <Badge tone="blue">Email</Badge>}
                  </div>
                ),
              },
              {
                key: 'points',
                header: 'Loyalty',
                render: (c) => <span className="text-xs font-medium">{c.loyalty_points} pts ({c.loyalty_tier})</span>,
              },
              {
                key: 'reg',
                header: 'Registered',
                render: (c) => <span className="text-xs text-slate-500">{formatDateIST(c.registered_at)}</span>,
              },
            ]}
          />
        )}
      </Card>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Register Customer">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Full Name" required>
              <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Mobile Number" required>
              <input required value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Email">
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} />
            </Field>
            <Field label="City">
              <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Customer Group">
              <select value={form.group_tag} onChange={(e) => setForm({ ...form, group_tag: e.target.value })} className={inputCls}>
                {CUSTOMER_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </Field>
            <Field label="Category">
              <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls} />
            </Field>
          </div>
          <Field label="CRM Notes">
            <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputCls} />
          </Field>
          <div className="flex gap-4 text-xs text-slate-700">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={form.whatsapp_opt_in} onChange={(e) => setForm({ ...form, whatsapp_opt_in: e.target.checked })} />
              WhatsApp Consent
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={form.email_opt_in} onChange={(e) => setForm({ ...form, email_opt_in: e.target.checked })} />
              Email Consent
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit">Save Customer</Button>
          </div>
        </form>
      </Modal>

      <Modal open={mergeOpen} onClose={() => setMergeOpen(false)} title="Merge Duplicate Customer">
        <form onSubmit={handleMerge} className="space-y-3">
          <p className="text-xs text-slate-600">Moves prescriptions, invoices, payments & family members into the primary record.</p>
          <Field label="Primary Customer (Keep)" required>
            <select required value={primaryId} onChange={(e) => setPrimaryId(e.target.value)} className={inputCls}>
              <option value="">-- Select Primary --</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>)}
            </select>
          </Field>
          <Field label="Duplicate Customer (Remove)" required>
            <select required value={duplicateId} onChange={(e) => setDuplicateId(e.target.value)} className={inputCls}>
              <option value="">-- Select Duplicate --</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>)}
            </select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setMergeOpen(false)}>Cancel</Button>
            <Button type="submit">Merge Profiles</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
