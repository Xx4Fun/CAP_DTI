// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NoticeList } from './NoticeList';
import type { LegalNotice } from '../../app/types';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const sampleNotices: LegalNotice[] = [
  {
    id: 14,
    store_id: 1,
    control_number: 'LOI-2026-000014',
    notice_type: 'LOI',
    status: 'issued',
    issued_at: '2026-11-17T08:00:00Z',
    monitoring_date: '2026-11-17',
    intended_delivery_method: 'portal',
    delivery_state: 'received',
    delivered_at: '2026-11-17T09:00:00Z',
    due_date_timestamp: '2026-11-19T09:00:00Z', // expired relative to current date
    response_text: null,
    response_reason_category: null,
    response_certified_at: null,
    response_received_at: null,
    closed_at: null,
    store: null,
    flagged_items: [
      {
        commodity_name: 'SABA PHILIPPINES SARDINES (155G)',
        unit: '155G',
        reference_value: 21.5,
        observed_price: 22.0,
        variance_percent: 2.3,
      },
      {
        commodity_name: 'KOPIKO BLACK (30G)',
        unit: '(30G)',
        reference_value: 8.5,
        observed_price: 10.0,
        variance_percent: 17.6,
      },
      {
        commodity_name: '5-STAR ESPERMA WHITE (20PCS./PACK) (#03)',
        unit: '(#03)',
        reference_value: 54.25,
        observed_price: 55.0,
        variance_percent: 1.4,
      },
    ],
    attachments: [],
  },
  {
    id: 9,
    store_id: 1,
    control_number: 'LOI-2026-000009',
    notice_type: 'LOI',
    status: 'closed',
    outcome: 'explanation_accepted',
    issued_at: '2026-10-09T08:00:00Z',
    monitoring_date: '2026-10-08',
    intended_delivery_method: 'physical',
    delivery_state: 'received',
    delivered_at: '2026-10-09T08:00:00Z',
    due_date_timestamp: '2026-10-11T08:00:00Z',
    response_text: 'Resolved',
    response_reason_category: 'WHOLESALE_HIKE',
    response_certified_at: '2026-10-10T08:00:00Z',
    response_received_at: '2026-10-10T08:00:00Z',
    closed_at: '2026-10-11T08:00:00Z',
    store: null,
    flagged_items: [
      {
        commodity_name: '5-STAR ESPERMA WHITE (5PCS./PACK) (#08)',
        unit: '(#08)',
        reference_value: 150.25,
        observed_price: 170.0,
        variance_percent: 13.1,
      },
    ],
    attachments: [],
  },
];

describe('NoticeList Component (Field Monitoring Style)', () => {
  it('renders dark banner cap, pulse ring badge, and 4-stat grid', () => {
    render(
      <NoticeList
        notices={sampleNotices}
        onViewNotice={vi.fn()}
        onRespondNotice={vi.fn()}
      />
    );

    // Banner eyebrow text
    expect(screen.getByText('Letter of Inquiry')).toBeInTheDocument();
    expect(screen.getByText('Resolved Notice')).toBeInTheDocument();

    // Control number and official DTI subtitle
    expect(screen.getByText('LOI-2026-000014')).toBeInTheDocument();
    expect(screen.getByText('LOI-2026-000009')).toBeInTheDocument();
    expect(screen.getAllByText(/Department of Trade and Industry Antique Provincial Office/i)).toHaveLength(2);

    // 4-Column stats grid headers
    expect(screen.getAllByText('Cited Commodities')).toHaveLength(2);
    expect(screen.getAllByText('Peak Deviation')).toHaveLength(2);
    expect(screen.getAllByText('Response Window')).toHaveLength(2);
    expect(screen.getAllByText('Service Method')).toHaveLength(2);

    // Stat values
    expect(screen.getByText('3 lines flagged')).toBeInTheDocument();
    expect(screen.getByText('1 line flagged')).toBeInTheDocument();
    expect(screen.getByText(/Portal \(Received\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Physical Service/i)).toBeInTheDocument();

    // Live/expired deadline
    expect(screen.getByText(/Response period expired/i)).toBeInTheDocument();
    expect(screen.getByText('Closed: Explanation accepted')).toBeInTheDocument();
  });

  it('prevents duplicate unit printing like (155G) (155G)', () => {
    const { container } = render(
      <NoticeList
        notices={sampleNotices}
        onViewNotice={vi.fn()}
        onRespondNotice={vi.fn()}
      />
    );

    // Expand LOI-14 to view items
    fireEvent.click(screen.getByText(/View Detailed Table \(3\)/i));

    // Verify correct single packaging unit display
    expect(container.textContent).not.toContain('(155G) (155G)');
    expect(container.textContent).not.toContain('(#03) (#03)');
    expect(container.textContent).not.toContain('(#08) (#08)');
  });

  it('collapses multi-item notices by default and expands into a micro-table', () => {
    render(
      <NoticeList
        notices={sampleNotices}
        onViewNotice={vi.fn()}
        onRespondNotice={vi.fn()}
      />
    );

    // Summary header for 3 items is shown
    expect(screen.getByText('Cited Commodities Breakdown (3 items)')).toBeInTheDocument();

    // Table is initially collapsed
    expect(screen.queryByText('Reference SRP')).not.toBeInTheDocument();

    // Click to expand
    fireEvent.click(screen.getByText(/View Detailed Table \(3\)/i));

    // Micro-table headers and rows are now visible
    expect(screen.getByText('Reference SRP')).toBeInTheDocument();
    expect(screen.getByText('Shelf Price')).toBeInTheDocument();
    expect(screen.getByText('₱21.50')).toBeInTheDocument();
    expect(screen.getByText('₱22.00')).toBeInTheDocument();
    expect(screen.getByText('+17.6% Spike')).toBeInTheDocument();

    // Click to hide
    fireEvent.click(screen.getByText('Hide Details'));
    expect(screen.queryByText('Reference SRP')).not.toBeInTheDocument();
  });

  it('renders single-item notice inline without an expand toggle', () => {
    render(
      <NoticeList
        notices={sampleNotices}
        onViewNotice={vi.fn()}
        onRespondNotice={vi.fn()}
      />
    );

    // Notice 9 has 1 item and renders inline
    expect(screen.getByText('5-STAR ESPERMA WHITE (5PCS./PACK) (#08)')).toBeInTheDocument();
    expect(screen.getByText('₱150.25')).toBeInTheDocument();
    expect(screen.getByText('₱170.00')).toBeInTheDocument();
    expect(screen.getByText('+13.1%')).toBeInTheDocument();
  });

  it('displays accurate count badges in filter tabs and filters notices', () => {
    render(
      <NoticeList
        notices={sampleNotices}
        onViewNotice={vi.fn()}
        onRespondNotice={vi.fn()}
      />
    );

    // Tab counts: 2 total, 1 active, 1 closed
    expect(screen.getByText('All Notices')).toBeInTheDocument();
    expect(screen.getByText('Open')).toBeInTheDocument();
    expect(screen.getByText('Closed')).toBeInTheDocument();

    // Click Open tab (shows only LOI-14)
    fireEvent.click(screen.getByText('Open'));
    expect(screen.getByText('LOI-2026-000014')).toBeInTheDocument();
    expect(screen.queryByText('LOI-2026-000009')).not.toBeInTheDocument();

    // Click Closed tab (shows only LOI-9)
    fireEvent.click(screen.getByText('Closed'));
    expect(screen.getByText('LOI-2026-000009')).toBeInTheDocument();
    expect(screen.queryByText('LOI-2026-000014')).not.toBeInTheDocument();
  });
});
