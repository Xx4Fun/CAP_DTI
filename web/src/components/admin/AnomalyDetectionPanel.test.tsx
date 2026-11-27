import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminApi } from '../../services/adminApi'
import { AnomalyDetectionPanel } from './AnomalyDetectionPanel'

vi.mock('react-chartjs-2', () => ({
  Line: () => <div data-testid="mock-line-chart" />,
  Bar: () => <div data-testid="mock-bar-chart" />,
}))

vi.mock('../../services/adminApi', () => ({
  adminApi: {
    getAnomalies: vi.fn(),
    getAnomalyDetail: vi.fn(),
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
    total_triaged: 0,
    confirmed_or_actioned: 0,
    dismissed_false_positives: 0,
    actionable_precision_percent: null,
    avg_triage_hours: null,
  },
  top_stores: [
    { store_id: 1, store_name: 'Public Market Stall', open_signals: 2, max_risk_score: 84, highest_severity: 'critical' as const },
  ],
  last_scan: {
    id: 1,
    trigger_source: 'auto',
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
      { code: 'PEER_MAD_OUTLIER', label: 'Cross-Store Peer Outlier (Modified Z-Score)', points: 28, detail: 'Modified Z-Score = 3.12 vs. municipal peer median (₱47.50)' },
      { code: 'EWMA_VOLATILITY_BREAK', label: 'Historical Volatility Band Break (EWMA 2σ)', points: 15, detail: 'Exceeded store historical 2σ EWMA control ceiling (₱49.60)' },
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
  })

  it('renders read-only intelligence KPI strip, dropdown filters, concise table chips, and hides triage controls', async () => {
    const user = userEvent.setup()
    render(<AnomalyDetectionPanel />)

    expect(await screen.findByText('Public Market Stall')).toBeInTheDocument()
    expect(screen.getByText('25')).toBeInTheDocument()
    expect(screen.getByText('20 field items · 5 receipts')).toBeInTheDocument()
    expect(screen.getByText('Score 84')).toBeInTheDocument()

    expect(screen.queryByRole('button', { name: /Run Anomaly Scan/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/Market Anomaly Screening/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Review Progress/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Filter by triage status')).not.toBeInTheDocument()

    const table = screen.getByRole('table')
    expect(within(table).getByText('Above SRP Baseline')).toBeInTheDocument()
    expect(within(table).getByText('30-Day Cumulative Creep')).toBeInTheDocument()
    expect(within(table).getByText('+1 more')).toBeInTheDocument()
    expect(within(table).queryByText('Needs Review')).not.toBeInTheDocument()

    await waitFor(() => expect(adminApi.getAnomalies).toHaveBeenCalledWith(expect.objectContaining({
      triage_status: 'all',
      severity: 'priority',
      deduplicate: 'latest_item',
    })))

    await user.selectOptions(screen.getByLabelText('Filter by severity'), 'critical')
    await waitFor(() => expect(adminApi.getAnomalies).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'critical',
    })))

    await user.click(screen.getByRole('button', { name: /More Filters/i }))
    await user.selectOptions(screen.getByLabelText('Filter by queue grouping'), 'none')
    await waitFor(() => expect(adminApi.getAnomalies).toHaveBeenCalledWith(expect.objectContaining({
      deduplicate: 'none',
    })))
  })

  it('opens read-only breakdown and charts without Source Evidence Links, Human-in-the-Loop Triage, or point badges', async () => {
    const user = userEvent.setup()
    render(<AnomalyDetectionPanel onNavigate={vi.fn()} />)

    await user.click(await screen.findByRole('button', { name: 'View' }))

    expect(await screen.findByText(/Triggered Regulatory & Statistical Findings/i)).toBeInTheDocument()
    expect(screen.getByText(/Price Act & Statutory Breach/i)).toBeInTheDocument()
    expect(screen.getByText(/CRITICAL PRIORITY/i)).toBeInTheDocument()
    expect(screen.getByText('Exceeded SRP by 13.5%')).toBeInTheDocument()
    expect(screen.getByText('Priced Above San Jose Store Median')).toBeInTheDocument()
    expect(screen.getByText("Above Store's Historical Price Ceiling")).toBeInTheDocument()
    expect(screen.getByText(/Store is charging ₱7.00 more \(\+14.7%\) than other stores in San Jose \(town median: ₱47.50\)\. This indicates an isolated price markup compared to local competitors \(Z = 3.12\)\./i)).toBeInTheDocument()
    expect(screen.getByText(/Store price \(₱54.50\) rose \+₱4.90 above its 60-day historical ceiling \(₱49.60\), showing an unusual price jump compared to this store's normal pricing pattern\./i)).toBeInTheDocument()
    expect(screen.queryByText(/Public Market Stall — Well-Milled Rice at ₱54.50: Exceeded SRP by 13.5%/i)).not.toBeInTheDocument()
    expect(screen.getByText('San Jose Store Median')).toBeInTheDocument()
    expect(screen.queryByText(/Peer Median \(MAD Z\)/i)).not.toBeInTheDocument()
    expect(screen.getByTestId('mock-line-chart')).toBeInTheDocument()
    expect(screen.getByTestId('mock-bar-chart')).toBeInTheDocument()

    // Gamified point badges and slider bars must be completely absent
    expect(screen.queryByText(/\+45 pts/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/\+22 pts/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Total: 84 \/ 100/i)).not.toBeInTheDocument()

    // Action sidebars and disclaimer banners must be absent
    expect(screen.queryByText(/R\.A\. 7581 Decision-Support Notice/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Risk Score 84\/100/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Source Evidence & Links/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Human-in-the-Loop Triage/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /View Field Visit/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Open GIS Monitoring Map/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Dispatch Field Verification/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Escalate to Legal Actions/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Dismiss as False Positive/i })).not.toBeInTheDocument()
  })
})
