// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SrpDirectory } from './SrpDirectory';
import type { SrpCatalog } from '../../app/types';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const sampleCatalog: SrpCatalog = {
  protocol: { mode: 'standard', reference: 'SRP-2026-01' },
  items: [
    {
      id: 1,
      commodity_key: 'item-1',
      commodity_name: '5-Star Esperma White (#03)',
      category: 'Candles',
      unit: '#03',
      regulatory_classification: 'BASIC_NECESSITY',
      covered_by_price_freeze: false,
      reference: {
        status: 'available',
        type: 'standard_srp',
        value: 15.22,
        label: 'SRP baseline',
        source: 'REF-1',
        effective_date: '2026-01-01',
      },
    },
    {
      id: 2,
      commodity_key: 'item-2',
      commodity_name: '555 Beef Loaf (150g)',
      category: 'Meat Loaf',
      unit: '150g',
      regulatory_classification: 'PRIME_COMMODITY',
      covered_by_price_freeze: false,
      reference: {
        status: 'available',
        type: 'standard_srp',
        value: 19.50,
        label: 'SRP baseline',
        source: 'REF-1',
        effective_date: '2026-01-01',
      },
    },
    {
      id: 3,
      commodity_key: 'item-3',
      commodity_name: 'Unclassified Item',
      category: 'General',
      unit: 'pc',
      regulatory_classification: null,
      covered_by_price_freeze: false,
      reference: {
        status: 'available',
        type: 'standard_srp',
        value: 10.00,
        label: 'SRP baseline',
        source: 'REF-1',
        effective_date: '2026-01-01',
      },
    },
  ],
};

describe('SrpDirectory', () => {
  it('formats raw database enums to human-friendly text in table badges', () => {
    render(<SrpDirectory catalog={sampleCatalog} error="" onRetry={vi.fn()} />);

    // Must show human-readable text in table and dropdown
    expect(screen.getAllByText('Basic Necessity').length).toBe(2);
    expect(screen.getAllByText('Prime Commodity').length).toBe(2);

    // Must NOT display raw uppercase snake_case enums in badges or cells
    expect(screen.queryByText('BASIC_NECESSITY')).not.toBeInTheDocument();
    expect(screen.queryByText('PRIME_COMMODITY')).not.toBeInTheDocument();
  });

  it('formats classification filter options into human-friendly text', () => {
    render(<SrpDirectory catalog={sampleCatalog} error="" onRetry={vi.fn()} />);

    const select = screen.getByLabelText('Filter by classification') as HTMLSelectElement;
    const optionTexts = Array.from(select.options).map((opt) => opt.text);

    expect(optionTexts).toContain('All Classifications');
    expect(optionTexts).toContain('Basic Necessity');
    expect(optionTexts).toContain('Prime Commodity');
    expect(optionTexts).not.toContain('BASIC_NECESSITY');
    expect(optionTexts).not.toContain('PRIME_COMMODITY');
  });

  it('filters table items when selecting a classification', () => {
    render(<SrpDirectory catalog={sampleCatalog} error="" onRetry={vi.fn()} />);

    const select = screen.getByLabelText('Filter by classification');

    // Filter to Basic Necessity
    fireEvent.change(select, { target: { value: 'BASIC_NECESSITY' } });
    expect(screen.getByText('5-Star Esperma White (#03)')).toBeInTheDocument();
    expect(screen.queryByText('555 Beef Loaf (150g)')).not.toBeInTheDocument();
    expect(screen.queryByText('Unclassified Item')).not.toBeInTheDocument();

    // Filter to Prime Commodity
    fireEvent.change(select, { target: { value: 'PRIME_COMMODITY' } });
    expect(screen.queryByText('5-Star Esperma White (#03)')).not.toBeInTheDocument();
    expect(screen.getByText('555 Beef Loaf (150g)')).toBeInTheDocument();
    expect(screen.queryByText('Unclassified Item')).not.toBeInTheDocument();

    // Reset to All Classifications
    fireEvent.change(select, { target: { value: 'ALL' } });
    expect(screen.getByText('5-Star Esperma White (#03)')).toBeInTheDocument();
    expect(screen.getByText('555 Beef Loaf (150g)')).toBeInTheDocument();
    expect(screen.getByText('Unclassified Item')).toBeInTheDocument();
  });
});
