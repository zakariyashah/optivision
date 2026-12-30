import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateIST, formatINR } from '../lib/format';
import { AlertBanner, Badge, Button, Card, DataTable, Field, LoadingState, Modal, inputCls, statusTone } from '../components/ui';

export function StaffPage() {
  const [staff, setStaff] = useState<Array<{ id: string; employee_code: string; full_name: string; email: string; designation?: string; roles: string[]; is_active: boolean }>>([]);
  const [perf, setPerf] = useState<Array<{ user_id: string; full_name: string; invoices_issued: number; total_sales: string; orders_handled: number; activity_count: number }>>([]);
  const [attendance, setAttendance] = useState<Array<{ id: string; full_name: string; attendance_date: string; status: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [openAdd, setOpenAdd] = useState(false);
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', password: '', designation: '', role: 'CASHIER' });

  const load = async () => {
    setLoading(true);
    try {
      const [s, p, a] = await Promise.all([
        api.get<typeof staff>('/staff'),
        api.get<typeof perf>('/staff/performance'),
        api.get<typeof attendance>('/staff/attendance'),
      ]);
      setStaff(s); setPerf(p); setAttendance(a);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load staff');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const createStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/staff', {
        full_name: form.full_name,
        email: form.email,
        phone: form.phone || null,
        password: form.password,
        designation: form.designation || null,
        roles: [form.role],
      });
      setOpenAdd(false);
      setForm({ full_name: '', email: '', phone: '', password: '', designation: '', role: 'CASHIER' });
      setSuccess('Staff account created.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  };

  const toggleActive = async (id: string, isActive: boolean) => {
    await api.put(`/staff/${id}`, { is_active: !isActive });
    load();
  };

  const markPresentToday = async (userId: string) => {
    await api.post('/staff/attendance', { user_id: userId, attendance_date: new Date().toISOString().slice(0, 10), status: 'PRESENT' });
    setSuccess('Attendance marked for today.');
    load();
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Staff, Roles &amp; Attendance</h1>
          <p className="text-xs text-slate-500">RBAC role assignment · Employee activity &amp; sales tracking</p>
        </div>
        <Button onClick={() => setOpenAdd(true)}><Plus className="h-4 w-4" /> Add Employee</Button>
      </div>

      <AlertBanner kind="error" message={error} onClose={() => setError(null)} />
      <AlertBanner kind="success" message={success} onClose={() => setSuccess(null)} />

      <Card title="Employees & Roles">
        <DataTable
          rows={staff}
          columns={[
            { header: 'Employee', render: (u) => <div><span className="font-semibold">{u.full_name}</span><p className="text-xs text-slate-500">{u.employee_code} · {u.email}</p></div> },
            { header: 'Roles', render: (u) => u.roles.map((r) => <Badge key={r} tone="info">{r}</Badge>) },
            { header: 'Status', render: (u) => <Badge tone={u.is_active ? 'success' : 'danger'}>{u.is_active ? 'ACTIVE' : 'INACTIVE'}</Badge> },
            {
              header: 'Actions',
              render: (u) => (
                <div className="flex gap-1.5">
                  <Button size="sm" variant="secondary" onClick={() => markPresentToday(u.id)}>Mark Present</Button>
                  <Button size="sm" variant="ghost" onClick={() => toggleActive(u.id, u.is_active)}>{u.is_active ? 'Deactivate' : 'Activate'}</Button>
                </div>
              ),
            },
          ]}
        />
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="Staff Performance">
          <DataTable
            rows={perf}
            columns={[
              { header: 'Staff', render: (p) => p.full_name },
              { header: 'Invoices', render: (p) => p.invoices_issued },
              { header: 'Sales', render: (p) => formatINR(p.total_sales) },
              { header: 'Orders / Activity', render: (p) => `${p.orders_handled} / ${p.activity_count}` },
            ]}
          />
        </Card>
        <Card title="Recent Attendance">
          <DataTable
            rows={attendance}
            columns={[
              { header: 'Employee', render: (a) => a.full_name },
              { header: 'Date', render: (a) => formatDateIST(a.attendance_date) },
              { header: 'Status', render: (a) => <Badge tone={statusTone(a.status)}>{a.status}</Badge> },
            ]}
          />
        </Card>
      </div>

      <Modal open={openAdd} title="Add Staff Member" onClose={() => setOpenAdd(false)} maxWidth="max-w-md">
        <form onSubmit={createStaff} className="space-y-3">
          <Field label="Full Name *"><input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className={inputCls} /></Field>
          <Field label="Email *"><input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} /></Field>
          <Field label="Initial Password *"><input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputCls} /></Field>
          <Field label="Role *">
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={inputCls}>
              <option value="OWNER">OWNER</option>
              <option value="MANAGER">MANAGER</option>
              <option value="CASHIER">CASHIER</option>
              <option value="OPTOMETRIST">OPTOMETRIST</option>
              <option value="INVENTORY_MANAGER">INVENTORY_MANAGER</option>
            </select>
          </Field>
          <Button type="submit" className="w-full">Create Staff Account</Button>
        </form>
      </Modal>
    </div>
  );
}
