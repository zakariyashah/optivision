import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { formatDateIST, formatINR } from '../lib/format';
import { DataTable } from '../components/ui';
import { LoginPage } from '../pages/LoginPage';
import { AuthProvider } from '../lib/auth';
import { generateLocalDownloadBlob, handleLocalRequest } from '../lib/localEngine';

describe('OPTIVISION Frontend Core & Browser Store Engine', () => {
  it('formats INR currency and DD/MM/YYYY IST dates correctly', () => {
    expect(formatINR('12500.5')).toContain('12,500.50');
    expect(formatINR('12500.5')).toContain('₹');
    expect(formatDateIST('2026-12-30T10:00:00Z')).toBe('30/12/2026');
  });

  it('renders empty state and pagination in reusable DataTable', () => {
    render(<DataTable rows={[]} columns={[{ header: 'Name', render: (r: { name: string }) => r.name }]} emptyTitle="Empty Catalog" emptyDescription="Nothing here" />);
    expect(screen.getByText('Empty Catalog')).toBeInTheDocument();

    const rows = Array.from({ length: 15 }, (_, i) => ({ name: `Item ${i + 1}` }));
    render(<DataTable rows={rows} pageSize={10} columns={[{ header: 'Name', render: (r) => r.name }]} />);
    expect(screen.getByText('Item 1')).toBeInTheDocument();
    expect(screen.queryByText('Item 12')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText(/Next/i));
    expect(screen.getByText('Item 12')).toBeInTheDocument();
  });

  it('validates LoginPage email and password fields', async () => {
    render(
      <MemoryRouter>
        <AuthProvider>
          <LoginPage />
        </AuthProvider>
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: /Sign in to OPTIVISION/i }));
    expect(await screen.findByText(/Enter a valid email address/i)).toBeInTheDocument();
    expect(await screen.findByText(/Password must be at least 6 characters/i)).toBeInTheDocument();
  });

  it('executes full login, customer, billing, dashboard & PDF in browser-local engine', async () => {
    localStorage.clear();
    const loginRes = await handleLocalRequest<{ access_token: string }>('/auth/login', 'POST', {
      email: 'owner@optivision.in',
      password: 'OwnerPass!123',
    });
    localStorage.setItem('optivision_token', loginRes.access_token);

    const cust = await handleLocalRequest<{ id: string }>('/customers', 'POST', {
      full_name: 'Karan Browser Test',
      mobile: '9855556666',
    });
    const inv = await handleLocalRequest<{ id: string; grand_total: string }>('/invoices', 'POST', {
      customer_id: cust.id,
      supply_type: 'INTRA_STATE',
      items: [{ description: 'Custom Frame', quantity: 1, unit_price: '1000.00', tax_rate: '12.00' }],
      payments: [{ payment_method: 'UPI', amount: '1120.00' }],
    });
    expect(inv.grand_total).toBe('1120.00');

    const pdf = generateLocalDownloadBlob(`/invoices/${inv.id}/pdf`);
    expect(pdf.blob.type).toBe('application/pdf');
    expect(pdf.blob.size).toBeGreaterThan(200);
  });
});
