import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { formatDateIST, formatINR } from '../lib/format';
import { DataTable } from '../components/ui';
import { LoginPage } from '../pages/LoginPage';
import { AuthProvider } from '../lib/auth';

describe('OPTIVISION Frontend Core & UI Components', () => {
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
});
