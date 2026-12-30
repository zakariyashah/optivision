import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { formatDateIST, formatINR } from '../lib/format';
import { DataTable } from '../components/ui';
import { LoginPage } from '../pages/LoginPage';
import { AuthProvider } from '../lib/auth';
import { AppShell } from '../components/layout/AppShell';
import { getSupabaseConfig } from '../lib/supabase';
import { calcLineTotals, storeApi } from '../lib/store';
import { buildSimplePdfBytes } from '../lib/pdfClient';

describe('OPTIVISION Frontend Core & Business Workflows', () => {
  it('pre-configures public Supabase project endpoint safely', () => {
    localStorage.clear();
    const cfg = getSupabaseConfig();
    expect(cfg.configured).toBe(true);
    expect(cfg.url).toBe('https://zeufrvaflbvfkzhjgpev.supabase.co');
  });

  it('formats INR currency and DD/MM/YYYY IST dates correctly', () => {
    expect(formatINR('12500.5')).toContain('12,500.50');
    expect(formatINR('12500.5')).toContain('₹');
    expect(formatDateIST('2026-12-30T10:00:00Z')).toBe('30/12/2026');
  });

  it('renders empty state and data rows in reusable DataTable', () => {
    render(
      <DataTable
        rows={[]}
        columns={[{ key: 'n', header: 'Name', render: (r: { name: string }) => r.name }]}
        emptyTitle="Empty Directory"
      />
    );
    expect(screen.getByText('Empty Directory')).toBeInTheDocument();

    render(
      <DataTable
        rows={[{ name: 'Row Alpha' }]}
        columns={[{ key: 'n', header: 'Name', render: (r) => r.name }]}
      />
    );
    expect(screen.getByText('Row Alpha')).toBeInTheDocument();
  });

  it('renders clean commercial Google OAuth login and validates unauthorized Gmail attempts', async () => {
    localStorage.clear();
    render(
      <MemoryRouter>
        <AuthProvider>
          <LoginPage />
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole('button', { name: /Continue with Google/i })).toBeInTheDocument();
    expect(screen.queryByText(/Supabase Project URL/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/therockkey4@gmail\.com/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Use authorized staff Gmail/i }));
    const input = screen.getByPlaceholderText('name@gmail.com');
    fireEvent.change(input, { target: { value: 'unknown.user@gmail.com' } });
    fireEvent.click(screen.getByRole('button', { name: /^Sign In with Gmail$/i }));

    expect(await screen.findByText(/not authorized or is deactivated/i)).toBeInTheDocument();
  });

  it('displays only the 9 active navigation sections for Admin and hides removed modules', async () => {
    localStorage.clear();
    localStorage.setItem('optivision_auth_session_v2', 'therockkey4@gmail.com');
    render(
      <MemoryRouter>
        <AuthProvider>
          <AppShell />
        </AuthProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('OPTIVISION')).toBeInTheDocument();
    });

    expect(screen.getByText('POS & Billing')).toBeInTheDocument();
    expect(screen.getByText('Customers (CRM)')).toBeInTheDocument();
    expect(screen.getByText('WhatsApp & Email Push')).toBeInTheDocument();
    expect(screen.getByText('Settings & Roles')).toBeInTheDocument();

    expect(screen.queryByText(/Optical Orders/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Products & Stock/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Purchases & Suppliers/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Finance & Cashbook/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Staff & Attendance/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Automations & Backups/i)).not.toBeInTheDocument();
  });

  it('calculates GST, persists CRM + Rx + POS Invoice + Credit Note & builds PDF', async () => {
    localStorage.clear();
    const line = calcLineTotals(1, 1000, 0, 12, 'INTRA_STATE');
    expect(line.cgst).toBe('60.00');
    expect(line.sgst).toBe('60.00');
    expect(line.lineTotal).toBe('1120.00');

    const cust = await storeApi.createCustomer({
      full_name: 'Karan Optical Test',
      mobile: '9855556666',
      email: 'karan.test@gmail.com',
      group_tag: 'VIP',
    });

    const rx = await storeApi.createPrescription({
      customer_id: cust.id,
      prescribing_professional: 'Dr. Iyer',
      examination_date: '2026-12-30',
      prescription_date: '2026-12-30',
      od_sph: '-2.00',
      od_axis: 90,
      os_sph: '-1.75',
      os_axis: 85,
    });
    expect(rx.current_version).toBe(1);

    const inv = await storeApi.createInvoice({
      customer_id: cust.id,
      supply_type: 'INTRA_STATE',
      items: [{ description: 'Frame + ARC Lens', hsn_sac: '9003', quantity: 1, unit_price: 1000, discount_amount: 0, gst_rate: 12 }],
      payments: [{ payment_method: 'UPI', amount: 1120 }],
    });
    expect(inv.grand_total).toBe('1120.00');
    expect(inv.payment_status).toBe('PAID');

    const cn = await storeApi.cancelInvoice(inv.id, 'Customer exchange');
    expect(cn.invoice_number).toBe(inv.invoice_number);

    const pdfBytes = buildSimplePdfBytes('TEST INVOICE', [`Total: Rs.${inv.grand_total}`], false);
    expect(pdfBytes.length).toBeGreaterThan(200);
  });
});
