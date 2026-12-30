import { useEffect, useState } from 'react';
import { Download, History, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateIST } from '../lib/format';
import type { Customer, Prescription } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls } from '../components/ui';

export function PrescriptionsPage() {
  const [rows, setRows] = useState<Prescription[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [openModal, setOpenModal] = useState(false);
  const [editingRx, setEditingRx] = useState<Prescription | null>(null);
  const [historyRx, setHistoryRx] = useState<Prescription | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    customer_id: '',
    od_sph: '-1.25',
    od_cyl: '-0.50',
    od_axis: '90',
    od_add: '',
    od_prism: '',
    od_base: '',
    os_sph: '-1.00',
    os_cyl: '-0.25',
    os_axis: '85',
    os_add: '',
    os_prism: '',
    os_base: '',
    monocular_pd_od: '',
    monocular_pd_os: '',
    binocular_pd: '63.00',
    near_pd: '',
    distance_vision_od: '6/6',
    distance_vision_os: '6/6',
    near_vision_od: 'N6',
    near_vision_os: 'N6',
    examination_date: today,
    prescription_date: today,
    review_recommended_date: '',
    prescribing_professional: '',
    notes: '',
    change_reason: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const [rxList, custRes] = await Promise.all([
        api.get<Prescription[]>(`/prescriptions?q=${encodeURIComponent(q)}`),
        api.get<{ items: Customer[] }>('/customers?page_size=200'),
      ]);
      setRows(rxList);
      setCustomers(custRes.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load prescriptions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openNew = () => {
    setEditingRx(null);
    setOpenModal(true);
  };

  const openNewVersion = (rx: Prescription) => {
    setEditingRx(rx);
    const l = rx.latest;
    setForm((f) => ({
      ...f,
      customer_id: rx.customer_id,
      od_sph: l?.od_sph ?? '',
      od_cyl: l?.od_cyl ?? '',
      od_axis: l?.od_axis != null ? String(l.od_axis) : '',
      od_add: l?.od_add ?? '',
      os_sph: l?.os_sph ?? '',
      os_cyl: l?.os_cyl ?? '',
      os_axis: l?.os_axis != null ? String(l.os_axis) : '',
      os_add: l?.os_add ?? '',
      binocular_pd: l?.binocular_pd ?? '',
      prescribing_professional: rx.prescribing_professional,
      notes: l?.notes ?? '',
      change_reason: '',
    }));
    setOpenModal(true);
  };

  const onSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const numOrNull = (s: string) => (s.trim() === '' ? null : s.trim());
    const intOrNull = (s: string) => (s.trim() === '' ? null : parseInt(s.trim(), 10));
    const payload = {
      customer_id: form.customer_id,
      od_sph: numOrNull(form.od_sph),
      od_cyl: numOrNull(form.od_cyl),
      od_axis: intOrNull(form.od_axis),
      od_add: numOrNull(form.od_add),
      od_prism: numOrNull(form.od_prism),
      od_base: numOrNull(form.od_base),
      os_sph: numOrNull(form.os_sph),
      os_cyl: numOrNull(form.os_cyl),
      os_axis: intOrNull(form.os_axis),
      os_add: numOrNull(form.os_add),
      os_prism: numOrNull(form.os_prism),
      os_base: numOrNull(form.os_base),
      monocular_pd_od: numOrNull(form.monocular_pd_od),
      monocular_pd_os: numOrNull(form.monocular_pd_os),
      binocular_pd: numOrNull(form.binocular_pd),
      near_pd: numOrNull(form.near_pd),
      distance_vision_od: numOrNull(form.distance_vision_od),
      distance_vision_os: numOrNull(form.distance_vision_os),
      near_vision_od: numOrNull(form.near_vision_od),
      near_vision_os: numOrNull(form.near_vision_os),
      examination_date: form.examination_date,
      prescription_date: form.prescription_date,
      review_recommended_date: form.review_recommended_date || null,
      prescribing_professional: form.prescribing_professional,
      notes: form.notes || null,
      change_reason: form.change_reason || null,
    };

    try {
      if (editingRx) {
        await api.post(`/prescriptions/${editingRx.id}/versions`, payload);
        setSuccess(`New clinical version saved on ${editingRx.prescription_code} (prior history preserved).`);
      } else {
        await api.post('/prescriptions', payload);
        setSuccess('Clinical prescription created.');
      }
      setOpenModal(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Validation failed');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Eye Prescription Management</h1>
          <p className="text-xs text-slate-500">Clinical OD/OS measurements · Immutable version history · Confidential health data</p>
        </div>
        <Button onClick={openNew}>
          <Plus className="h-4 w-4" /> New Prescription
        </Button>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />
      <AlertBanner kind="success" message={success} onClose={() => setSuccess(null)} />

      <Card>
        <div className="mb-4 flex gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by Rx code, customer name, mobile…"
            className={`${inputCls} max-w-md`}
          />
          <Button variant="secondary" onClick={load}>Search</Button>
        </div>

        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            rows={rows}
            columns={[
              {
                header: 'Rx Code & Patient',
                render: (rx) => (
                  <div>
                    <span className="font-semibold text-slate-900">{rx.prescription_code}</span>{' '}
                    <Badge tone="info">v{rx.current_version}</Badge>
                    <p className="text-xs text-slate-500">{rx.customer_name}</p>
                  </div>
                ),
              },
              {
                header: 'Right Eye (OD)',
                render: (rx) =>
                  rx.latest
                    ? `SPH ${rx.latest.od_sph ?? '—'} · CYL ${rx.latest.od_cyl ?? '—'} · AX ${rx.latest.od_axis ?? '—'}`
                    : '—',
              },
              {
                header: 'Left Eye (OS)',
                render: (rx) =>
                  rx.latest
                    ? `SPH ${rx.latest.os_sph ?? '—'} · CYL ${rx.latest.os_cyl ?? '—'} · AX ${rx.latest.os_axis ?? '—'}`
                    : '—',
              },
              { header: 'PD (mm)', render: (rx) => rx.latest?.binocular_pd || '—' },
              { header: 'Prescribed By', render: (rx) => `${rx.prescribing_professional} (${formatDateIST(rx.prescription_date)})` },
              {
                header: 'Actions',
                render: (rx) => (
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => openNewVersion(rx)}>New Version</Button>
                    <Button size="sm" variant="ghost" onClick={() => setHistoryRx(rx)}>
                      <History className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => api.downloadBlob(`/prescriptions/${rx.id}/pdf`, `${rx.prescription_code}.pdf`)}
                    >
                      <Download className="h-3.5 w-3.5" /> PDF
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Modal open={openModal} title={editingRx ? `Add New Version to ${editingRx.prescription_code}` : 'New Eye Prescription'} onClose={() => setOpenModal(false)} maxWidth="max-w-3xl">
        <form onSubmit={onSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Customer *">
              <select
                required
                disabled={!!editingRx}
                value={form.customer_id}
                onChange={(e) => setForm({ ...form, customer_id: e.target.value })}
                className={inputCls}
              >
                <option value="">Select customer…</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>)}
              </select>
            </Field>
            <Field label="Prescribing Optometrist / Doctor *">
              <input required value={form.prescribing_professional} onChange={(e) => setForm({ ...form, prescribing_professional: e.target.value })} className={inputCls} placeholder="Dr. Name / Optom" />
            </Field>
          </div>

          <div className="rounded-lg border border-slate-200 p-3">
            <p className="mb-2 text-xs font-bold uppercase text-blue-800">Right Eye (OD)</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              <Field label="SPH"><input value={form.od_sph} onChange={(e) => setForm({ ...form, od_sph: e.target.value })} className={inputCls} /></Field>
              <Field label="CYL"><input value={form.od_cyl} onChange={(e) => setForm({ ...form, od_cyl: e.target.value })} className={inputCls} /></Field>
              <Field label="AXIS"><input value={form.od_axis} onChange={(e) => setForm({ ...form, od_axis: e.target.value })} className={inputCls} /></Field>
              <Field label="ADD"><input value={form.od_add} onChange={(e) => setForm({ ...form, od_add: e.target.value })} className={inputCls} /></Field>
              <Field label="PRISM"><input value={form.od_prism} onChange={(e) => setForm({ ...form, od_prism: e.target.value })} className={inputCls} /></Field>
              <Field label="BASE"><input value={form.od_base} onChange={(e) => setForm({ ...form, od_base: e.target.value })} className={inputCls} /></Field>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 p-3">
            <p className="mb-2 text-xs font-bold uppercase text-blue-800">Left Eye (OS)</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              <Field label="SPH"><input value={form.os_sph} onChange={(e) => setForm({ ...form, os_sph: e.target.value })} className={inputCls} /></Field>
              <Field label="CYL"><input value={form.os_cyl} onChange={(e) => setForm({ ...form, os_cyl: e.target.value })} className={inputCls} /></Field>
              <Field label="AXIS"><input value={form.os_axis} onChange={(e) => setForm({ ...form, os_axis: e.target.value })} className={inputCls} /></Field>
              <Field label="ADD"><input value={form.os_add} onChange={(e) => setForm({ ...form, os_add: e.target.value })} className={inputCls} /></Field>
              <Field label="PRISM"><input value={form.os_prism} onChange={(e) => setForm({ ...form, os_prism: e.target.value })} className={inputCls} /></Field>
              <Field label="BASE"><input value={form.os_base} onChange={(e) => setForm({ ...form, os_base: e.target.value })} className={inputCls} /></Field>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Binocular PD (mm)"><input value={form.binocular_pd} onChange={(e) => setForm({ ...form, binocular_pd: e.target.value })} className={inputCls} /></Field>
            <Field label="Exam Date"><input type="date" required value={form.examination_date} onChange={(e) => setForm({ ...form, examination_date: e.target.value })} className={inputCls} /></Field>
            <Field label="Rx Date"><input type="date" required value={form.prescription_date} onChange={(e) => setForm({ ...form, prescription_date: e.target.value })} className={inputCls} /></Field>
            <Field label="Review Recall Date"><input type="date" value={form.review_recommended_date} onChange={(e) => setForm({ ...form, review_recommended_date: e.target.value })} className={inputCls} /></Field>
          </div>

          {editingRx && (
            <Field label="Version Change Reason *">
              <input required value={form.change_reason} onChange={(e) => setForm({ ...form, change_reason: e.target.value })} className={inputCls} placeholder="Reason for clinical update" />
            </Field>
          )}
          <Field label="Clinical Notes">
            <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputCls} />
          </Field>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpenModal(false)}>Cancel</Button>
            <Button type="submit">Save Prescription</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!historyRx} title={`Immutable Clinical History — ${historyRx?.prescription_code || ''}`} onClose={() => setHistoryRx(null)} maxWidth="max-w-3xl">
        <div className="space-y-3">
          {historyRx?.versions.map((v) => (
            <div key={v.id} className="rounded-lg border border-slate-200 p-3 text-xs">
              <div className="flex items-center justify-between font-semibold text-slate-900">
                <span>Version {v.version_number} · {v.prescribing_professional}</span>
                <span>{formatDateIST(v.prescription_date)}</span>
              </div>
              <p className="mt-1 text-slate-700">OD: SPH {v.od_sph ?? '—'}, CYL {v.od_cyl ?? '—'}, AXIS {v.od_axis ?? '—'}, ADD {v.od_add ?? '—'}</p>
              <p className="text-slate-700">OS: SPH {v.os_sph ?? '—'}, CYL {v.os_cyl ?? '—'}, AXIS {v.os_axis ?? '—'}, ADD {v.os_add ?? '—'}</p>
              {v.change_reason && <p className="mt-1 text-blue-700">Change reason: {v.change_reason}</p>}
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
