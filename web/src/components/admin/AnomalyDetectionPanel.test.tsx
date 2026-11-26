import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminApi } from '../../services/adminApi'
import { AdminToastHost } from './AdminToastHost'
import { AnomalyDetectionPanel } from './AnomalyDetectionPanel'

vi.mock('react-chartjs-2', () => ({
  Line: () => <div data-testid="mock-line-chart" />,
  Bar: () => <div data-testid="mock-bar-chart" />,
}))

vi.mock('../../services/adminApi', () => ({
  adminApi: {
    getAnomalies: vi.fn(),
    runAnomalyScan: vi.fn(),
    getAnomalyDetail: vi.fn(),
    triageAnomaly: vi.fn(),
    dispatchAnomalyVerification: vi.fn(),
    escalateAnomalyLegal: vi.fn(),
    getManagedUsers: vi.fn(),
  },
}))

const sampleSummary = {
  active_count: 2,
  priority_count: 2,
  unique_issue_count: 1,
  open_count: 2,
  critical_count: 1,
  high_count: 1,
  corroborated_count: 1,
  cluster_count: 1,
  precision_metrics: {
    total_triaged: 4,
    confirmed_or_actioned: 3,
    dismissed_false_positives: 1,
    actionable_precision_percent: 75.0,
    avg_triage_hours: 2.5,
  },
  top_stores: [
    { store_id: 1, store_name: 'Public Market Stall', open_signals: 2, max_risk_score: 84, highest_severity: 'critical' as const },
  ],
  last_scan: {
    id: 1,
    trigger_source: 'manual',
    scanned_field_items: 20,
    scanned_consumer_items: 5,
    signals_created: 2,
    signals_updated: 0,
    clusters_detected: 1,
    duration_ms: 14,
    created_at: '2026-11-26T02:00:00Z',
  },
}

const sampleSignal = {
  id: 10,
  dedup_key: 'field_item:55',
  store_id: 1,
  srp_id: 3,
  monitoring_record_id: 12,
  consumer_report_id: null,
  commodity_key: 'rice-1kg',
  commodity_name: 'Well-Milled Rice',
  unit: '1kg',
  source_channel: 'cross_source' as const,
  source_type: 'monitoring_record_item',
  source_id: 55,
  observed_at: '2026-11-25T10:00:00Z',
  observed_price: 54.5,
  reference_price: 48.0,
  reference_type: 'standard_srp',
  historical_anchor_price: 46.0,
  peer_median_price: 47.5,
  modified_z_score: 3.12,
  cumulative_30d_change_percent: 18.48,
  risk_score: 84,
  severity: 'critical' as const,
  signal_types_json: ['SRP_BREACH', 'CREEPING_30D_VELOCITY', 'PEER_MAD_OUTLIER'],
  evidence_breakdown_json: {
    score_components: [
      { code: 'SRP_BREACH', label: 'Above SRP Baseline', points: 45, detail: 'Exceeded SRP by 13.5%' },
      { code: 'CREEPING_30D_VELOCITY', label: '30-Day Cumulative Price Creep', points: 22, detail: 'Cumulative +18.5% rise over 30-day verified baseline' },
    ],
  },
  summary_reason: 'Public Market Stall — Well-Milled Rice at ₱54.50: Exceeded SRP by 13.5%.',
  triage_status: 'open' as const,
  triage_outcome: null,
  triage_notes: null,
  triaged_by: null,
  triaged_at: null,
  linked_verification_request_id: null,
  linked_legal_notice_id: null,
  detected_at: '2026-11-25T10:05:00Z',
  store: { id: 1, store_name: 'Public Market Stall', address: 'San Jose', latitude: 10.74, longitude: 121.94 },
}

describe('AnomalyDetectionPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(adminApi.getAnomalies).mockResolvedValue({
      data: { data: [sampleSignal], current_page: 1, last_page: 1, per_page: 10, total: 1, from: 1, to: 1 },
      summary: sampleSummary,
    })
    vi.mocked(adminApi.getAnomalyDetail).mockResolvedValue({
      signal: sampleSignal,
      store_price_series: [{ date: '2026-11-01', price: 46, is_flagged: false }, { date: '2026-11-25', price: 54.5, is_flagged: true }],
      ewma_band: { available: true, sample_size: 3, ewma: 48.0, std_dev: 0.8, upper_control_limit: 49.6 },
      peer_distribution: [{ store_id: 1, store_name: 'Public Market Stall', recorded_price: 54.5, observed_at: '2026-11-25', is_subject_store: true }],
      related_signals: [],
    })
    vi.mocked(adminApi.runAnomalyScan).mockResolvedValue({
      data: sampleSummary.last_scan,
      summary: sampleSummary,
    })
    vi.mocked(adminApi.triageAnomaly).mockResolvedValue({ ...sampleSignal, triage_status: 'dismissed' })
    vi.mocked(adminApi.getManagedUsers).mockResolvedValue({
      records: [{ id: 9, name: 'Officer Ana', email: 'ana@dti.test', role: 'field_officer', is_active: true, created_at: '2026-01-01', stores: [] }],
      pagination: { current_page: 1, last_page: 1, per_page: 50, total: 1, from: 1, to: 1 },
      counts: { total: 1, field_officer: 1, vendor: 0, inactive: 0 },
    })
    vi.mocked(adminApi.dispatchAnomalyVerification).mockResolvedValue({
      data: { ...sampleSignal, triage_status: 'verification_dispatched' },
      verification_request: { id: 77, status: 'claimed', reason: 'Inspect', claimed_by: 9, requested_at: '2026-11-26', store_id: 1 },
    } as never)
  })

  it('renders KPI intelligence strip, clean dropdown filters, concise table chips, and supports manual rescan', async () => {
    const user = userEvent.setup()
    render(<><AnomalyDetectionPanel /><AdminToastHost /></>)

    expect(await screen.findByText('Public Market Stall')).toBeInTheDocument()
    expect(screen.getByText('75.0%')).toBeInTheDocument()
    expect(screen.getByText('Score 84')).toBeInTheDocument()

    const table = screen.getByRole('table')
    expect(within(table).getByText('Above SRP Baseline')).toBeInTheDocument()
    expect(within(table).getByText('30-Day Cumulative Creep')).toBeInTheDocument()
    expect(within(table).getByText('+1 more')).toBeInTheDocument()

    await waitFor(() => expect(adminApi.getAnomalies).toHaveBeenCalledWith(expect.objectContaining({
      triage_status: 'active',
      severity: 'priority',
      deduplicate: 'latest_item',
    })))

    // Test dropdown status filter + expandable More Filters drawer
    await user.selectOptions(screen.getByLabelText('Filter by triage status'), 'dismissed')
    await waitFor(() => expect(adminApi.getAnomalies).toHaveBeenCalledWith(expect.objectContaining({
      triage_status: 'dismissed',
    })))

    await user.click(screen.getByRole('button', { name: /More Filters/i }))
    await user.selectOptions(screen.getByLabelText('Filter by queue grouping'), 'none')
    await waitFor(() => expect(adminApi.getAnomalies).toHaveBeenCalledWith(expect.objectContaining({
      deduplicate: 'none',
    })))

    await user.click(screen.getByRole('button', { name: /Run Anomaly Scan/i }))
    await waitFor(() => expect(adminApi.runAnomalyScan).toHaveBeenCalledWith(60))
  })

  it('inspects explainable score breakdown and supports dismissing or dispatching verification', async () => {
    const user = userEvent.setup()
    render(<><AnomalyDetectionPanel onNavigate={vi.fn()} /><AdminToastHost /></>)

    await user.click(await screen.findByRole('button', { name: 'Inspect' }))

    expect(await screen.findByText(/R.A. 7581 Decision-Support Notice/i)).toBeInTheDocument()
    expect(screen.getByText('+45 pts')).toBeInTheDocument()
    expect(screen.getByTestId('mock-line-chart')).toBeInTheDocument()
    expect(screen.getByTestId('mock-bar-chart')).toBeInTheDocument()

    // Test dismissal feedback
    await user.click(screen.getByRole('button', { name: /Dismiss as False Positive/i }))
    await user.type(screen.getByLabelText('Justification Note'), 'Verified supplier import cost increase.')
    await user.click(screen.getByRole('button', { name: 'Confirm Dismissal' }))

    await waitFor(() => expect(adminApi.triageAnomaly).toHaveBeenCalledWith(10, {
      action: 'dismiss',
      triage_outcome: 'legitimate_market_adjustment',
      notes: 'Verified supplier import cost increase.',
    }))

    // Test verification dispatch
    await user.click(screen.getByRole('button', { name: /Dispatch Field Verification/i }))
    await user.selectOptions(await screen.findByLabelText('Assign Field Officer'), '9')
    await user.click(screen.getByRole('button', { name: 'Confirm Dispatch' }))

    await waitFor(() => expect(adminApi.dispatchAnomalyVerification).toHaveBeenCalledWith(10, expect.objectContaining({
      field_officer_id: 9,
    })))
  })
})
