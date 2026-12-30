import React, { useEffect, useState } from 'react';
import { Download, History, Plus, Search } from 'lucide-react';
import { storeApi } from '../lib/store';
import { formatDateIST } from '../lib/format';
import type { Customer, Prescription } from '../types';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls } from '../components/ui';

export function PrescriptionsPage() {
  const [loading, setLoading] = useState(true);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [q, setQ] = useState('');
  const [alert, setAlert] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [versionRx, setVersionRx] = useState<Prescription | null>(null);
  const [historyRx, setHistoryRx] = useState<Prescription | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    customer_id: '',
    prescribing_professional: 'Dr. R. Iyer (Optometrist)',
    examination_date: today,
    prescription_date: today,
    od_sph: '-1.25',
    od_cyl: '-0.50',
    od_axis: '90',
    od_add: '',
    os_sph: '-1.00',
    os_cyl: '-0.25',
    os_axis: '85',
    os_add: '',
    binocular_pd: '63.0',
    distance_vision_od: '6/6',
    distance_vision_os: '6/6',
    notes: '',
    change_reason: 'Updated refraction check',
  });

  const load = async () => {
    setLoading(true);
    try {
      const [rxs, custs] = await Promise.all([storeApi.listPrescriptions(q), storeApi.listCustomers()]);
      setPrescriptions(rxs);
      setCustomers(custs);
      if (custs.length > 0 && !form.customer_id) {
        setForm((f) => ({ ...f, customer_id: custs[0].id }));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const parseAxis = (v: string): number | null => {
    if (!v.trim()) return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 180) {
      throw new Error('AXIS must be an integer between 0 and 180.');
    }
    return n;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await storeApi.createPrescription({
        ...form,
        od_axis: parseAxis(form.od_axis),
        os_axis: parseAxis(form.os_axis),
      });
      setCreateOpen(false);
      setAlert({ tone: 'success', text: 'Prescription saved.' });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to save prescription' });
    }
  };

  const handleAddVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!versionRx) return;
    try {
      await storeApi.addPrescriptionVersion(versionRx.id, {
        ...form,
        od_axis: parseAxis(form.od_axis),
        os_axis: parseAxis(form.os_axis),
      });
      setVersionRx(null);
      setAlert({ tone: 'success', text: `New immutable version saved for ${versionRx.prescription_code}.` });
      await load();
    } catch (err) {
      setAlert({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to add version' });
    }
  };

  const openVersionModal = (rx: Prescription) => {
    const latest = rx.versions[rx.versions.length - 1];
    setForm((f) => ({
      ...f,
      customer_id: rx.customer_id,
      prescribing_professional: rx.prescribing_professional,
      od_sph: latest?.od_sph || '',
      od_cyl: latest?.od_cyl || '',
      od_axis: latest?.od_axis != null ? String(latest.od_axis) : '',
      od_add: latest?.od_add || '',
      os_sph: latest?.os_sph || '',
      os_cyl: latest?.os_cyl || '',
      os_axis: latest?.os_axis != null ? String(latest.os_axis) : '',
      os_add: latest?.os_add || '',
      binocular_pd: latest?.binocular_pd || '',
      notes: latest?.notes || '',
      change_reason: 'Follow-up refraction revision',
    }));
    setVersionRx(rx);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Eye Prescriptions</h1>
          <p className="text-xs text-slate-500">Clinical OD/OS measurements with immutable version history & PDF export</p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" /> New Prescription
        </Button>
      </div>

      {alert && <AlertBanner tone={alert.tone} message={alert.text} onClose={() => setAlert(null)} />}

      <Card>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load();
          }}
          className="mb-4 flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search RX code, patient name, optometrist…"
              className={`${inputCls} pl-9`}
            />
          </div>
          <Button type="submit" size="sm" variant="secondary">Search</Button>
        </form>

        {loading ? (
          <LoadingState label="Loading clinical prescriptions…" />
        ) : (
          <DataTable
            rows={prescriptions}
            emptyTitle="No prescriptions recorded yet"
            columns={[
              {
                key: 'code',
                header: 'Rx #',
                render: (rx) => (
                  <div>
                    <span className="font-semibold text-slate-900">{rx.prescription_code}</span>
                    <div className="mt-0.5"><Badge tone="blue">v{rx.current_version}</Badge></div>
                  </div>
                ),
              },
              { key: 'cust', header: 'Patient & Exam', render: (rx) => <div><p className="font-medium">{rx.customer_name}</p><p className="text-xs text-slate-500">{formatDateIST(rx.examination_date)} • {rx.prescribing_professional}</p></div> },
              {
                key: 'od',
                header: 'OD (Right)',
                render: (rx) => {
                  const v = rx.versions[rx.versions.length - 1];
                  return <span className="text-xs font-mono">SPH {v?.od_sph || '—'} / CYL {v?.od_cyl || '—'} / AX {v?.od_axis ?? '—'}</span>;
                },
              },
              {
                key: 'os',
                header: 'OS (Left)',
                render: (rx) => {
                  const v = rx.versions[rx.versions.length - 1];
                  return <span className="text-xs font-mono">SPH {v?.os_sph || '—'} / CYL {v?.os_cyl || '—'} / AX {v?.os_axis ?? '—'}</span>;
                },
              },
              {
                key: 'actions',
                header: 'Actions',
                render: (rx) => (
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => openVersionModal(rx)}>+ Version</Button>
                    <Button size="sm" variant="ghost" onClick={() => setHistoryRx(rx)}>
                      <History className="h-3.5 w-3.5" /> History
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => storeApi.downloadRxPdf(rx)}>
                      <Download className="h-3.5 w-3.5" /> PDF
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Modal open={createOpen || Boolean(versionRx)} onClose={() => { setCreateOpen(false); setVersionRx(null); }} title={versionRx ? `Add Version — ${versionRx.prescription_code}` : 'New Eye Prescription'} size="lg">
        <form onSubmit={versionRx ? handleAddVersion : handleCreate} className="space-y-4">
          {!versionRx && (
            <Field label="Customer" required>
              <select required value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })} className={inputCls}>
                <option value="">-- Choose Customer --</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>)}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Prescribing Professional" required>
              <input required value={form.prescribing_professional} onChange={(e) => setForm({ ...form, prescribing_professional: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Examination Date" required>
              <input type="date" required value={form.examination_date} onChange={(e) => setForm({ ...form, examination_date: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Binocular PD (mm)">
              <input value={form.binocular_pd} onChange={(e) => setForm({ ...form, binocular_pd: e.target.value })} className={inputCls} />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-4">
            <Field label="OD SPH"><input value={form.od_sph} onChange={(e) => setForm({ ...form, od_sph: e.target.value })} className={inputCls} /></Field>
            <Field label="OD CYL"><input value={form.od_cyl} onChange={(e) => setForm({ ...form, od_cyl: e.target.value })} className={inputCls} /></Field>
            <Field label="OD AXIS (0-180)"><input value={form.od_axis} onChange={(e) => setForm({ ...form, od_axis: e.target.value })} className={inputCls} /></Field>
            <Field label="OD ADD"><input value={form.od_add} onChange={(e) => setForm({ ...form, od_add: e.target.value })} className={inputCls} /></Field>
            <Field label="OS SPH"><input value={form.os_sph} onChange={(e) => setForm({ ...form, os_sph: e.target.value })} className={inputCls} /></Field>
            <Field label="OS CYL"><input value={form.os_cyl} onChange={(e) => setForm({ ...form, os_cyl: e.target.value })} className={inputCls} /></Field>
            <Field label="OS AXIS (0-180)"><input value={form.os_axis} onChange={(e) => setForm({ ...form, os_axis: e.target.value })} className={inputCls} /></Field>
            <Field label="OS ADD"><input value={form.os_add} onChange={(e) => setForm({ ...form, os_add: e.target.value })} className={inputCls} /></Field>
          </div>

          {versionRx && (
            <Field label="Reason for New Version" required>
              <input required value={form.change_reason} onChange={(e) => setForm({ ...form, change_reason: e.target.value })} className={inputCls} />
            </Field>
          )}
          <Field label="Clinical Notes">
            <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputCls} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => { setCreateOpen(false); setVersionRx(null); }}>Cancel</Button>
            <Button type="submit">{versionRx ? 'Save New Version' : 'Save Prescription'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(historyRx)} onClose={() => setHistoryRx(null)} title={`Version History — ${historyRx?.prescription_code || ''}`} size="lg">
        <div className="space-y-3">
          {historyRx?.versions.map((v) => (
            <div key={v.id} className="rounded-lg border border-slate-200 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">Version {v.version_number} — {formatDateIST(v.prescription_date)}</span>
                <span className="text-slate-500">{v.change_reason || 'Baseline'}</span>
              </div>
              <p className="mt-1 font-mono text-slate-700">
                OD: SPH {v.od_sph || '-'} / CYL {v.od_cyl || '-'} / AX {v.od_axis ?? '-'} / ADD {v.od_add || '-'} | OS: SPH {v.os_sph || '-'} / CYL {v.os_cyl || '-'} / AX {v.os_axis ?? '-'} / ADD {v.os_add || '-'}
              </p>
              {v.notes && <p className="mt-1 text-slate-500">Notes: {v.notes}</p>}
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
