import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { formatDateIST, formatINR } from '../lib/format';
import { DataTable } from '../components/ui';
import { LoginPage } from '../pages/LoginPage';
import { CommunicationsPage } from '../pages/CommunicationsPage';
import { AuthProvider } from '../lib/auth';
import { AppShell } from '../components/layout/AppShell';
import { getSupabaseConfig } from '../lib/supabase';
import { calcLineTotals, parseCsvText, storeApi } from '../lib/store';
import { buildSimplePdfBytes } from '../lib/pdfClient';

describe('OPTIVISION Frontend Core & Business Workflows', () => {
  it('pre-configures public Supabase project endpoint safely', () => {
    localStorage.clear();
    const cfg = getSupabaseConfig();
    expect(cfg.configured).toBe(true);
    expect(cfg.url).toBe('https://cxvemgnlvfremcpwoths.supabase.co');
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

  it('displays Products & Images plus all active sections for Admin in sidebar', async () => {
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
    expect(screen.getByText('Products & Images')).toBeInTheDocument();
    expect(screen.getByText('Customers (CRM)')).toBeInTheDocument();
    expect(screen.getByText('WhatsApp & Email Push')).toBeInTheDocument();
    expect(screen.getByText('Settings & Roles')).toBeInTheDocument();
  });

  it('supports Push-to-All Email and WhatsApp Queue across all customers', async () => {
    localStorage.clear();
    render(
      <MemoryRouter>
        <CommunicationsPage />
      </MemoryRouter>
    );

    expect(await screen.findByRole('button', { name: /Select ALL Customers/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Email All \(4\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /WhatsApp Push All \(4\)/i })).toBeInTheDocument();
  });

  it('imports CSV products and customers, deducts product stock on POS invoice & builds PDF', async () => {
    localStorage.clear();
    const parsed = parseCsvText(
      'sku,product_name,selling_price,gst_rate,current_stock,image_url\nCSV-101,"Titan Rimless, Black",3200,12,10,https://example.com/frame.jpg'
    );
    expect(parsed.rows.length).toBe(1);
    expect(parsed.rows[0].product_name).toBe('Titan Rimless, Black');

    const prodImport = await storeApi.importProductsCsv(
      'sku,product_name,selling_price,gst_rate,current_stock,image_url\nCSV-101,"Titan Rimless, Black",3200,12,10,https://example.com/frame.jpg'
    );
    expect(prodImport.imported).toBe(1);

    const custImport = await storeApi.importCustomersCsv(
      'full_name,mobile,email,group_tag\nMeera Nair,9811122233,meera@gmail.com,VIP'
    );
    expect(custImport.imported).toBe(1);

    const products = await storeApi.listProducts('CSV-101');
    expect(products[0].image_url).toBe('https://example.com/frame.jpg');

    const line = calcLineTotals(1, 1000, 0, 12, 'INTRA_STATE');
    expect(line.lineTotal).toBe('1120.00');

    const cust = await storeApi.createCustomer({
      full_name: 'Karan Optical Test',
      mobile: '9855556666',
      email: 'karan.test@gmail.com',
      group_tag: 'VIP',
    });

    const inv = await storeApi.createInvoice({
      customer_id: cust.id,
      supply_type: 'INTRA_STATE',
      items: [
        {
          product_id: products[0].id,
          description: products[0].product_name,
          hsn_sac: '9003',
          quantity: 2,
          unit_price: 3200,
          discount_amount: 0,
          gst_rate: 12,
        },
      ],
      payments: [{ payment_method: 'UPI', amount: 7168 }],
    });
    expect(inv.grand_total).toBe('7168.00');

    const afterProducts = await storeApi.listProducts('CSV-101');
    expect(afterProducts[0].current_stock).toBe(8);

    const pdfBytes = buildSimplePdfBytes('TEST INVOICE', [`Total: Rs.${inv.grand_total}`], false);
    expect(pdfBytes.length).toBeGreaterThan(200);
  });
});
