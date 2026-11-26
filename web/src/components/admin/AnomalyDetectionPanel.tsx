import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity, AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight,
  Clock, Eye, MapPin, Radar, RefreshCw, Scale, Search, ShieldAlert, SlidersHorizontal,
  TrendingUp, UserCheck, X, XCircle,
} from 'lucide-react'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Tooltip,
  Legend,
} from 'chart.js'
import { Line, Bar } from 'react-chartjs-2'
import { toast } from 'sonner'
import { adminApi } from '../../services/adminApi'
import type {
  AnomalyDismissOutcome, AnomalySeverity, AnomalySignalDetailPayload, AnomalySignalRecord,
  AnomalySourceChannel, AnomalySummaryMetrics, AnomalyTriageStatus, ManagedUserRecord,
} from '../../types/admin'
import type { NavigateTo } from './AdminShell'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, Tooltip, Legend)

type TriageFilter = 'active' | 'all' | AnomalyTriageStatus
type SeverityFilter = 'all' | 'priority' | AnomalySeverity
type PeriodFilter = 'all' | '7d' | '30d' | '90d'
type DeduplicateFilter = 'none' | 'latest_item'

const SIGNAL_LABELS: Record<string, string> = {
  EMERGENCY_CEILING_BREACH: 'Price Freeze Ceiling Breach',
  SRP_BREACH: 'Above SRP Baseline',
  PREVIOUS_VISIT_SPIKE: 'Previous-Visit Spike (>10%)',
  CREEPING_30D_VELOCITY: '30-Day Cumulative Creep',
  EWMA_VOLATILITY_BREAK: 'EWMA 2σ Volatility Break',
  PEER_MAD_OUTLIER: 'Peer MAD Outlier (Z-Score)',
  CROSS_SOURCE_CORROBORATED: 'Field + Consumer Corroborated',
  SHELF_VS_POS_DIVERGENCE: 'Shelf vs. POS Receipt Gap',
  CONSUMER_UNVERIFIED_STORE_SURGE: 'Multi-Receipt Store Alert',
  SPATIAL_CLUSTER_SURGE: 'Spatial Geo-Cluster Surge',
  SYSTEMIC_BASKET_BREADTH: 'Systemic Basket Breadth',
  TELEMETRY_GPS_DRIFT: 'GPS Visit Drift (>150 m)',
}

const CHANNEL_LABELS: Record<AnomalySourceChannel, string> = {
  field_monitoring: 'Field Monitoring',
  consumer_receipt: 'Consumer Receipt',
  cross_source: 'Cross-Source',
  spatial_cluster: 'Spatial Cluster',
  telemetry: 'GPS Telemetry',
}

const TRIAGE_LABELS: Record<AnomalyTriageStatus, string> = {
  open: 'Needs Review',
  under_review: 'Under Review',
  verification_dispatched: 'Verification Sent',
  escalated_legal: 'Escalated to Legal',
  dismissed: 'Dismissed',
}

const DISMISS_OUTCOMES: Array<{ value: AnomalyDismissOutcome; label: string }> = [
  { value: 'legitimate_market_adjustment', label: 'Legitimate Supplier / Market Adjustment' },
  { value: 'packaging_unit_mismatch', label: 'Packaging / Unit Variant Difference' },
  { value: 'false_positive_ocr', label: 'False Positive / OCR Artifact' },
  { value: 'resolved_superseded', label: 'Superseded by Newer Inspection' },
  { value: 'other', label: 'Other Validated Reason' },
]

const money = (value?: number | null) => value == null ? '—' : `₱${Number(value).toFixed(2)}`
const formatDateTime = (value?: string | null) => value
  ? new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : 'Not recorded'
const formatShortDate = (value?: string | null) => value
  ? new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value))
  : '—'
const messageOf = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { message?: string } } }).response?.data?.message || fallback

export const AnomalyDetectionPanel: React.FC<{ onNavigate?: NavigateTo }> = ({ onNavigate }) => {
  const [signals, setSignals] = useState<AnomalySignalRecord[]>([])
  const [summary, setSummary] = useState<AnomalySummaryMetrics | null>(null)
  const [pageMeta, setPageMeta] = useState({ current_page: 1, last_page: 1, per_page: 10, total: 0, from: null as number | null, to: null as number | null })
  const [loading, setLoading] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState('')

  const [triageFilter, setTriageFilter] = useState<TriageFilter>('active')
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('priority')
  const [channelFilter, setChannelFilter] = useState<'all' | AnomalySourceChannel>('all')
  const [detectorFilter, setDetectorFilter] = useState('all')
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('all')
  const [deduplicateMode, setDeduplicateMode] = useState<DeduplicateFilter>('latest_item')
  const [showMoreFilters, setShowMoreFilters] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [page, setPage] = useState(1)

  const [detail, setDetail] = useState<AnomalySignalDetailPayload | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')

  // Triage actions state inside detail inspector
  const [officers, setOfficers] = useState<ManagedUserRecord[]>([])
  const [dispatchOpen, setDispatchOpen] = useState(false)
  const [selectedOfficerId, setSelectedOfficerId] = useState('')
  const [dispatchReason, setDispatchReason] = useState('')
  const [dismissOpen, setDismissOpen] = useState(false)
  const [dismissOutcome, setDismissOutcome] = useState<AnomalyDismissOutcome>('legitimate_market_adjustment')
  const [dismissNotes, setDismissNotes] = useState('')
  const [actionBusy, setActionBusy] = useState(false)

  const listReqRef = useRef(0)
  const detailReqRef = useRef(0)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchTerm.trim())
      setPage(1)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [searchTerm])

  const loadQueue = useCallback(async () => {
    const reqId = ++listReqRef.current
    setLoading(true)
    setError('')
    try {
      const response = await adminApi.getAnomalies({
        triage_status: triageFilter,
        severity: severityFilter,
        source_channel: channelFilter,
        signal_type: detectorFilter === 'all' ? undefined : detectorFilter,
        period: periodFilter,
        deduplicate: deduplicateMode,
        search: debouncedSearch || undefined,
        page,
        per_page: 10,
      })
      if (reqId !== listReqRef.current) return
      setSignals(response.data.data)
      setPageMeta({
        current_page: response.data.current_page,
        last_page: response.data.last_page,
        per_page: response.data.per_page,
        total: response.data.total,
        from: response.data.from,
        to: response.data.to,
      })
      setSummary(response.summary)
    } catch (err) {
      if (reqId === listReqRef.current) setError(messageOf(err, 'Anomaly intelligence data could not load.'))
    } finally {
      if (reqId === listReqRef.current) setLoading(false)
    }
  }, [triageFilter, severityFilter, channelFilter, detectorFilter, periodFilter, deduplicateMode, debouncedSearch, page])

  useEffect(() => {
    void loadQueue()
  }, [loadQueue])

  const openDetail = useCallback(async (signalId: number) => {
    const reqId = ++detailReqRef.current
    setDetailLoading(true)
    setDetailError('')
    setDispatchOpen(false)
    setDismissOpen(false)
    try {
      const payload = await adminApi.getAnomalyDetail(signalId)
      if (reqId !== detailReqRef.current) return
      setDetail(payload)
      setDispatchReason(payload.signal.summary_reason || 'Inspect commodity pricing against DTI reference.')
    } catch (err) {
      if (reqId === detailReqRef.current) setDetailError(messageOf(err, 'Could not load signal breakdown.'))
    } finally {
      if (reqId === detailReqRef.current) setDetailLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!dispatchOpen || officers.length > 0) return
    void adminApi.getManagedUsers({ role: 'field_officer', status: 'active', per_page: 50 })
      .then((res) => setOfficers(res.records))
      .catch(() => {})
  }, [dispatchOpen, officers.length])

  const handleRunScan = async () => {
    setScanning(true)
    setError('')
    try {
      const res = await adminApi.runAnomalyScan(60)
      setSummary(res.summary)
      toast.success(`Scan finished in ${res.data.duration_ms} ms (${res.data.signals_created} new, ${res.data.clusters_detected} cluster${res.data.clusters_detected === 1 ? '' : 's'})`)
      await loadQueue()
    } catch (err) {
      const msg = messageOf(err, 'Anomaly scan could not complete.')
      setError(msg)
      toast.error(msg)
    } finally {
      setScanning(false)
    }
  }

  const handleDispatchVerification = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!detail || !selectedOfficerId) return
    setActionBusy(true)
    try {
      await adminApi.dispatchAnomalyVerification(detail.signal.id, {
        field_officer_id: Number(selectedOfficerId),
        reason: dispatchReason.trim(),
      })
      toast.success('Field verification request dispatched to officer.')
      setDispatchOpen(false)
      await openDetail(detail.signal.id)
      await loadQueue()
    } catch (err) {
      toast.error(messageOf(err, 'Failed to dispatch field verification.'))
    } finally {
      setActionBusy(false)
    }
  }

  const handleDismiss = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!detail || !dismissNotes.trim()) return
    setActionBusy(true)
    try {
      await adminApi.triageAnomaly(detail.signal.id, {
        action: 'dismiss',
        triage_outcome: dismissOutcome,
        notes: dismissNotes.trim(),
      })
      toast.success('Signal dismissed with feedback recorded.')
      setDismissOpen(false)
      setDismissNotes('')
      await openDetail(detail.signal.id)
      await loadQueue()
    } catch (err) {
      toast.error(messageOf(err, 'Failed to dismiss signal.'))
    } finally {
      setActionBusy(false)
    }
  }

  const handleEscalateLegal = async () => {
    if (!detail) return
    setActionBusy(true)
    try {
      await adminApi.escalateAnomalyLegal(detail.signal.id)
      toast.success('Signal marked as escalated for legal review.')
      if (detail.signal.monitoring_record_id && onNavigate) {
        onNavigate('legal_actions', { source_record: detail.signal.monitoring_record_id })
        return
      }
      if (detail.signal.consumer_report_id && onNavigate) {
        onNavigate('consumer_reports', { report: detail.signal.consumer_report_id })
        return
      }
      await openDetail(detail.signal.id)
      await loadQueue()
    } catch (err) {
      toast.error(messageOf(err, 'Failed to escalate signal.'))
    } finally {
      setActionBusy(false)
    }
  }

  if (detail || detailLoading) {
    return (
      <div className="admin-panel-container anomaly-workspace">
        <header className="visit-review-topbar">
          <div className="visit-review-title">
            <button
              type="button"
              className="visit-review-back"
              onClick={() => {
                detailReqRef.current++
                setDetail(null)
                setDetailError('')
              }}
            >
              <ArrowLeft size={17} aria-hidden="true" />
              Back to Anomaly Queue
            </button>
            <h2>{detail ? `Signal #${detail.signal.id} · ${detail.signal.store?.store_name || 'Cluster Alert'}` : 'Loading signal...'}</h2>
          </div>
          {detail && (
            <div className="anomaly-header-pills">
              <span className={`anomaly-risk-pill severity-${detail.signal.severity}`}>
                Risk Score {detail.signal.risk_score}/100 · {detail.signal.severity.toUpperCase()}
              </span>
              <span className={`anomaly-triage-pill status-${detail.signal.triage_status}`}>
                {TRIAGE_LABELS[detail.signal.triage_status]}
              </span>
            </div>
          )}
        </header>

        {detailError && <div className="admin-feedback error" role="alert">{detailError}</div>}

        {detailLoading && !detail ? (
          <div className="admin-skeleton-block" style={{ height: '380px' }} role="status" aria-label="Loading signal detail" />
        ) : detail && (
          <div className="anomaly-detail-grid">
            <div className="anomaly-detail-main">
              {/* Safeguard Banner */}
              <div className="anomaly-safeguard-banner" role="note">
                <ShieldAlert size={18} aria-hidden="true" />
                <div>
                  <strong>R.A. 7581 Decision-Support Notice:</strong> This anomaly score combines statistical peer outliers (Modified Z-Score), 30-day historical velocity, and cross-source checks for triage prioritization. It does not constitute a formal legal finding.
                </div>
              </div>

              {/* Telemetry Metrics Strip */}
              <section className="anomaly-card">
                <div className="anomaly-card-head">
                  <div>
                    <span className="anomaly-eyebrow">{CHANNEL_LABELS[detail.signal.source_channel]}</span>
                    <h3>{detail.signal.commodity_name || 'Commodity'}{detail.signal.unit ? ` (${detail.signal.unit})` : ''}</h3>
                  </div>
                  <span className="anomaly-date-chip">Observed {formatDateTime(detail.signal.observed_at)}</span>
                </div>
                <p className="anomaly-summary-copy">{detail.signal.summary_reason}</p>

                <dl className="anomaly-metrics-strip">
                  <div>
                    <dt>Observed Price</dt>
                    <dd>{money(detail.signal.observed_price)}</dd>
                  </div>
                  <div>
                    <dt>{detail.signal.reference_type === 'emergency_ceiling' ? 'Freeze Ceiling' : 'SRP Reference'}</dt>
                    <dd>{money(detail.signal.reference_price)}</dd>
                  </div>
                  <div>
                    <dt>30-Day Anchor</dt>
                    <dd>
                      {money(detail.signal.historical_anchor_price)}
                      {detail.signal.cumulative_30d_change_percent != null && (
                        <small className={detail.signal.cumulative_30d_change_percent > 0 ? 'text-danger' : ''}>
                          {' '}({detail.signal.cumulative_30d_change_percent > 0 ? '+' : ''}{detail.signal.cumulative_30d_change_percent.toFixed(1)}%)
                        </small>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Peer Median (MAD Z)</dt>
                    <dd>
                      {money(detail.signal.peer_median_price)}
                      {detail.signal.modified_z_score != null && (
                        <small> (M = {detail.signal.modified_z_score.toFixed(2)})</small>
                      )}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* Explainable Risk Score Breakdown */}
              <section className="anomaly-card">
                <div className="anomaly-card-head">
                  <h3>Explainable Risk Breakdown</h3>
                  <strong>Total: {detail.signal.risk_score} / 100</strong>
                </div>
                <ul className="anomaly-breakdown-list">
                  {(detail.signal.evidence_breakdown_json.score_components ?? []).map((comp) => (
                    <li key={comp.code} className="anomaly-breakdown-item">
                      <div className="anomaly-breakdown-meta">
                        <strong>{comp.label}</strong>
                        <span className="anomaly-points-badge">+{comp.points} pts</span>
                      </div>
                      <p>{comp.detail}</p>
                      <div className="anomaly-score-bar-track" aria-hidden="true">
                        <div className="anomaly-score-bar-fill" style={{ width: `${Math.min(100, comp.points)}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              {/* Charts: Store History & Municipal Peer Distribution */}
              <div className="anomaly-charts-row">
                <section className="anomaly-card">
                  <h3>Store 60-Day Price Trajectory</h3>
                  {detail.store_price_series.length > 0 ? (
                    <div style={{ height: '220px' }}>
                      <Line
                        data={{
                          labels: detail.store_price_series.map((p) => p.date),
                          datasets: [
                            {
                              label: 'Observed Price',
                              data: detail.store_price_series.map((p) => p.price),
                              borderColor: '#1d4ed8',
                              backgroundColor: 'rgba(29, 78, 216, 0.12)',
                              borderWidth: 2,
                              tension: 0.25,
                            },
                            ...(detail.ewma_band.upper_control_limit != null ? [{
                              label: 'EWMA 2σ Ceiling',
                              data: detail.store_price_series.map(() => detail.ewma_band.upper_control_limit),
                              borderColor: '#d97706',
                              borderDash: [5, 4],
                              borderWidth: 1.5,
                              pointRadius: 0,
                            }] : []),
                            ...(detail.signal.reference_price != null ? [{
                              label: 'SRP / Ceiling',
                              data: detail.store_price_series.map(() => detail.signal.reference_price),
                              borderColor: '#dc2626',
                              borderDash: [4, 4],
                              borderWidth: 1.5,
                              pointRadius: 0,
                            }] : []),
                          ],
                        }}
                        options={{
                          responsive: true,
                          maintainAspectRatio: false,
                          plugins: { legend: { position: 'bottom' } },
                        }}
                      />
                    </div>
                  ) : (
                    <p className="anomaly-empty-note">Insufficient longitudinal field history for this store-commodity pair.</p>
                  )}
                </section>

                <section className="anomaly-card">
                  <h3>San Jose Peer Market Distribution</h3>
                  {detail.peer_distribution.length > 0 ? (
                    <div style={{ height: '220px' }}>
                      <Bar
                        data={{
                          labels: detail.peer_distribution.map((p) => p.store_name),
                          datasets: [{
                            label: 'Verified Price (₱)',
                            data: detail.peer_distribution.map((p) => p.recorded_price),
                            backgroundColor: detail.peer_distribution.map((p) => p.is_subject_store ? '#dc2626' : '#3b82f6'),
                            borderRadius: 6,
                          }],
                        }}
                        options={{
                          responsive: true,
                          maintainAspectRatio: false,
                          plugins: { legend: { display: false } },
                        }}
                      />
                    </div>
                  ) : (
                    <p className="anomaly-empty-note">Fewer than 2 peer stores have recent verified observations for this item.</p>
                  )}
                </section>
              </div>
            </div>

            {/* Right Sidebar: Cross-Source Evidence & Human-in-the-Loop Triage */}
            <aside className="anomaly-detail-aside" aria-label="Evaluator triage actions">
              <section className="anomaly-card">
                <h3>Source Evidence &amp; Links</h3>
                <div className="anomaly-links-stack">
                  {detail.signal.monitoring_record_id && onNavigate && (
                    <button
                      type="button"
                      className="admin-button secondary"
                      onClick={() => onNavigate('field_monitoring', { record: detail.signal.monitoring_record_id! })}
                    >
                      <Eye size={16} aria-hidden="true" />
                      View Field Visit #{detail.signal.monitoring_record_id}
                    </button>
                  )}
                  {detail.signal.consumer_report_id && onNavigate && (
                    <button
                      type="button"
                      className="admin-button secondary"
                      onClick={() => onNavigate('consumer_reports', { report: detail.signal.consumer_report_id! })}
                    >
                      <Eye size={16} aria-hidden="true" />
                      Inspect Receipt {detail.signal.consumer_report?.report_reference || `#${detail.signal.consumer_report_id}`}
                    </button>
                  )}
                  {onNavigate && (
                    <button
                      type="button"
                      className="admin-button secondary"
                      onClick={() => onNavigate('gis_monitoring')}
                    >
                      <MapPin size={16} aria-hidden="true" />
                      Open GIS Monitoring Map
                    </button>
                  )}
                </div>
              </section>

              <section className="anomaly-card">
                <h3>Human-in-the-Loop Triage</h3>
                {detail.signal.triaged_at && (
                  <div className="anomaly-triage-record">
                    <strong>Current Status: {TRIAGE_LABELS[detail.signal.triage_status]}</strong>
                    <span>By {detail.signal.triager?.name || 'DTI Evaluator'} on {formatDateTime(detail.signal.triaged_at)}</span>
                    {detail.signal.triage_notes && <p>“{detail.signal.triage_notes}”</p>}
                  </div>
                )}

                <div className="anomaly-action-buttons">
                  {detail.signal.store_id && (
                    <button
                      type="button"
                      className="admin-button primary"
                      disabled={actionBusy}
                      onClick={() => { setDispatchOpen((v) => !v); setDismissOpen(false) }}
                    >
                      <UserCheck size={16} aria-hidden="true" />
                      Dispatch Field Verification
                    </button>
                  )}

                  <button
                    type="button"
                    className="admin-button secondary"
                    disabled={actionBusy}
                    onClick={handleEscalateLegal}
                  >
                    <Scale size={16} aria-hidden="true" />
                    {detail.signal.monitoring_record_id ? 'Escalate to Legal Actions' : 'Mark Escalated for Review'}
                  </button>

                  <button
                    type="button"
                    className="admin-button secondary"
                    disabled={actionBusy}
                    onClick={() => { setDismissOpen((v) => !v); setDispatchOpen(false) }}
                  >
                    <XCircle size={16} aria-hidden="true" />
                    Dismiss as False Positive
                  </button>
                </div>

                {dispatchOpen && (
                  <form className="anomaly-triage-form" onSubmit={handleDispatchVerification}>
                    <label>
                      Assign Field Officer
                      <select
                        required
                        aria-label="Assign Field Officer"
                        value={selectedOfficerId}
                        onChange={(e) => setSelectedOfficerId(e.target.value)}
                      >
                        <option value="">Select active field officer</option>
                        {officers.map((off) => (
                          <option key={off.id} value={off.id}>{off.name} ({off.email})</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Directive Reason
                      <textarea
                        required
                        rows={3}
                        aria-label="Directive Reason"
                        value={dispatchReason}
                        onChange={(e) => setDispatchReason(e.target.value)}
                      />
                    </label>
                    <button type="submit" className="admin-button primary" disabled={actionBusy}>
                      {actionBusy ? 'Dispatching...' : 'Confirm Dispatch'}
                    </button>
                  </form>
                )}

                {dismissOpen && (
                  <form className="anomaly-triage-form" onSubmit={handleDismiss}>
                    <label>
                      Feedback Category
                      <select
                        aria-label="Feedback Category"
                        value={dismissOutcome}
                        onChange={(e) => setDismissOutcome(e.target.value as AnomalyDismissOutcome)}
                      >
                        {DISMISS_OUTCOMES.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Justification Note
                      <textarea
                        required
                        rows={3}
                        aria-label="Justification Note"
                        placeholder="Explain why this statistical signal does not require enforcement action..."
                        value={dismissNotes}
                        onChange={(e) => setDismissNotes(e.target.value)}
                      />
                    </label>
                    <button type="submit" className="admin-button secondary" disabled={actionBusy}>
                      {actionBusy ? 'Saving...' : 'Confirm Dismissal'}
                    </button>
                  </form>
                )}
              </section>
            </aside>
          </div>
        )}
      </div>
    )
  }

  const precisionPct = summary?.precision_metrics.actionable_precision_percent
  const topStore = summary?.top_stores?.[0]
  const priorityCount = summary ? (summary.priority_count ?? (summary.critical_count + summary.high_count)) : null
  const advancedFilterCount = Number(deduplicateMode !== 'latest_item')
    + Number(detectorFilter !== 'all')
    + Number(channelFilter !== 'all')
    + Number(periodFilter !== 'all')
  const isCustomFilter = triageFilter !== 'active'
    || severityFilter !== 'priority'
    || advancedFilterCount > 0
    || Boolean(debouncedSearch)

  const handleResetFilters = () => {
    setTriageFilter('active')
    setSeverityFilter('priority')
    setDeduplicateMode('latest_item')
    setDetectorFilter('all')
    setChannelFilter('all')
    setPeriodFilter('all')
    setSearchTerm('')
    setDebouncedSearch('')
    setPage(1)
  }

  return (
    <div className="admin-panel-container anomaly-workspace">
      {/* Live Scan Status Strip */}
      <div className="field-monitor-sync-strip">
        <div className="sync-strip-indicator">
          <span className="sync-live-dot" aria-hidden="true" />
          <span className="sync-strip-title">Market Anomaly Screening</span>
        </div>
        <div className="anomaly-scan-controls">
          <span className="sync-strip-timestamp" title={summary?.last_scan ? `Completed in ${summary.last_scan.duration_ms} ms` : undefined}>
            <Clock size={14} aria-hidden="true" />
            {summary?.last_scan
              ? <>Last checked: <strong>{formatDateTime(summary.last_scan.created_at)}</strong></>
              : 'No scan recorded yet'}
          </span>
          <button
            type="button"
            className="admin-button primary"
            onClick={handleRunScan}
            disabled={scanning}
          >
            {scanning ? <RefreshCw size={15} className="spin-icon" aria-hidden="true" /> : <Radar size={15} aria-hidden="true" />}
            <span>{scanning ? 'Scanning Market...' : 'Run Anomaly Scan'}</span>
          </button>
        </div>
      </div>

      {/* 4 Summary Intelligence KPI Cards */}
      <section className="field-monitor-bento-grid" aria-label="Anomaly intelligence summary">
        <article className="bento-card bento-amber">
          <div className="bento-card-header">
            <span className="kpi-card-title">PRIORITY ALERTS</span>
            <AlertTriangle size={18} color="#d97706" aria-hidden="true" />
          </div>
          <strong className="kpi-card-val">{priorityCount ?? '—'}</strong>
          <span className="kpi-card-sub">
            {summary ? `${summary.critical_count} critical · ${summary.high_count} high (${summary.active_count} total active)` : 'Loading alerts...'}
          </span>
        </article>

        <article className="bento-card bento-blue">
          <div className="bento-card-header">
            <span className="kpi-card-title">MULTI-SOURCE &amp; CLUSTERS</span>
            <TrendingUp size={18} color="#2563eb" aria-hidden="true" />
          </div>
          <strong className="kpi-card-val">{summary ? summary.corroborated_count + summary.cluster_count : '—'}</strong>
          <span className="kpi-card-sub">
            {summary ? `${summary.corroborated_count} corroborated · ${summary.cluster_count} spatial clusters` : 'Evaluating overlap...'}
          </span>
        </article>

        <article className="bento-card bento-emerald">
          <div className="bento-card-header">
            <span className="kpi-card-title">REVIEW PROGRESS</span>
            <CheckCircle2 size={18} color="#059669" aria-hidden="true" />
          </div>
          <strong className="kpi-card-val">{precisionPct != null ? `${precisionPct.toFixed(1)}%` : '—'}</strong>
          <span className="kpi-card-sub">
            {summary
              ? `${summary.precision_metrics.confirmed_or_actioned} actioned / ${summary.precision_metrics.total_triaged} reviewed${summary.precision_metrics.avg_triage_hours != null ? ` · ${summary.precision_metrics.avg_triage_hours}h avg` : ''}`
              : 'No reviewed cases yet'}
          </span>
        </article>

        <article className="bento-card bento-violet">
          <div className="bento-card-header">
            <span className="kpi-card-title">HIGHEST RISK STORE</span>
            <Activity size={18} color="#7c3aed" aria-hidden="true" />
          </div>
          <strong className="kpi-card-val anomaly-top-store-val">{topStore ? `Score ${topStore.max_risk_score}` : 'Clear'}</strong>
          <span className="kpi-card-sub">
            {topStore ? `${topStore.store_name} (${topStore.open_signals} open)` : 'No active high-risk stores'}
          </span>
        </article>
      </section>

      {error && <div className="admin-feedback error" role="alert">{error}</div>}

      {/* Clean Dropdown-First Filter Toolbar */}
      <section className="anomaly-controls-card" aria-label="Anomaly filters">
        <div className="anomaly-filter-primary">
          <div className="admin-search-field-modern anomaly-search-box">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search anomaly signals"
              placeholder="Search store or commodity..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button type="button" className="search-clear-btn" aria-label="Clear search" onClick={() => setSearchTerm('')}>
                <X size={14} />
              </button>
            )}
          </div>

          <div className="anomaly-select-wrap">
            <select
              aria-label="Filter by triage status"
              value={triageFilter}
              onChange={(e) => { setTriageFilter(e.target.value as TriageFilter); setPage(1) }}
            >
              <option value="active">Status: Needs Review</option>
              <option value="verification_dispatched">Status: In Verification</option>
              <option value="escalated_legal">Status: Escalated to Legal</option>
              <option value="dismissed">Status: Dismissed</option>
              <option value="all">Status: All Signals</option>
            </select>
          </div>

          <div className="anomaly-select-wrap">
            <select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) => { setSeverityFilter(e.target.value as SeverityFilter); setPage(1) }}
            >
              <option value="priority">Priority: Critical &amp; High</option>
              <option value="all">Severity: All Levels</option>
              <option value="critical">Critical (75–100)</option>
              <option value="high">High (55–74)</option>
              <option value="medium">Medium (30–54)</option>
              <option value="low">Low Watch (&lt;30)</option>
            </select>
          </div>

          <button
            type="button"
            className="anomaly-more-filters-btn"
            aria-expanded={showMoreFilters}
            onClick={() => setShowMoreFilters((v) => !v)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>More Filters</span>
            {advancedFilterCount > 0 && <span className="anomaly-filter-badge">{advancedFilterCount}</span>}
            <ChevronDown size={14} aria-hidden="true" style={{ transform: showMoreFilters ? 'rotate(180deg)' : undefined, transition: 'transform 140ms ease' }} />
          </button>

          {isCustomFilter && (
            <button type="button" className="anomaly-reset-btn" onClick={handleResetFilters}>
              Reset
            </button>
          )}
        </div>

        {showMoreFilters && (
          <div className="anomaly-filter-secondary">
            <label className="anomaly-filter-field">
              <span>Queue Grouping</span>
              <select
                aria-label="Filter by queue grouping"
                value={deduplicateMode}
                onChange={(e) => { setDeduplicateMode(e.target.value as DeduplicateFilter); setPage(1) }}
              >
                <option value="latest_item">Latest per Store &amp; Product</option>
                <option value="none">All Historical Occurrences</option>
              </select>
            </label>

            <label className="anomaly-filter-field">
              <span>Detection Rule</span>
              <select
                aria-label="Filter by detector rule"
                value={detectorFilter}
                onChange={(e) => { setDetectorFilter(e.target.value); setPage(1) }}
              >
                <option value="all">All Detection Rules</option>
                {Object.entries(SIGNAL_LABELS).map(([code, label]) => (
                  <option key={code} value={code}>{label}</option>
                ))}
              </select>
            </label>

            <label className="anomaly-filter-field">
              <span>Source Channel</span>
              <select
                aria-label="Filter by source channel"
                value={channelFilter}
                onChange={(e) => { setChannelFilter(e.target.value as 'all' | AnomalySourceChannel); setPage(1) }}
              >
                <option value="all">All Channels</option>
                {Object.entries(CHANNEL_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </label>

            <label className="anomaly-filter-field">
              <span>Time Period</span>
              <select
                aria-label="Filter by time period"
                value={periodFilter}
                onChange={(e) => { setPeriodFilter(e.target.value as PeriodFilter); setPage(1) }}
              >
                <option value="all">All Time</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
                <option value="90d">Last 90 Days</option>
              </select>
            </label>
          </div>
        )}
      </section>

      <div className="anomaly-queue-header">
        <span>
          Showing <strong>{pageMeta.total}</strong> {deduplicateMode === 'latest_item' ? 'distinct store issue' : 'signal'}{pageMeta.total === 1 ? '' : 's'}
          {severityFilter === 'priority' ? ' (Critical & High)' : ''}
        </span>
        {summary && summary.active_count > pageMeta.total && (
          <button
            type="button"
            className="anomaly-queue-link"
            onClick={() => {
              setSeverityFilter('all')
              setDeduplicateMode('none')
              setPage(1)
            }}
          >
            Show all {summary.active_count} active signals
          </button>
        )}
        {(severityFilter === 'all' && deduplicateMode === 'none') && (
          <button
            type="button"
            className="anomaly-queue-link"
            onClick={() => {
              setSeverityFilter('priority')
              setDeduplicateMode('latest_item')
              setPage(1)
            }}
          >
            Focus on latest priority issues
          </button>
        )}
      </div>

      {/* Ranked Anomalies Table */}
      <section className="admin-table-card">
        <div className="admin-table-wrap">
          <table className="admin-data-table anomaly-table">
            <caption className="sr-only">Detected price and telemetry anomalies ranked by composite risk score</caption>
            <thead>
              <tr>
                <th>Risk Score</th>
                <th>Establishment &amp; Commodity</th>
                <th>Price Check</th>
                <th>Key Signals</th>
                <th>Status</th>
                <th><span className="sr-only">Inspect</span></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 4 }, (_, idx) => (
                  <tr className="admin-skeleton-row" key={idx}><td colSpan={6}><span /></td></tr>
                ))
              ) : signals.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className="admin-empty-state">
                      <CheckCircle2 size={28} aria-hidden="true" />
                      <strong>No anomaly signals match the selected filters.</strong>
                      {severityFilter === 'priority' && (
                        <button
                          type="button"
                          className="admin-button secondary"
                          onClick={() => { setSeverityFilter('all'); setDeduplicateMode('none'); setPage(1) }}
                        >
                          View All Severities
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : signals.map((sig) => {
                const visibleCodes = sig.signal_types_json.slice(0, 2)
                const extraCount = Math.max(0, sig.signal_types_json.length - visibleCodes.length)
                const allLabels = sig.signal_types_json.map((code) => SIGNAL_LABELS[code] || code).join(', ')

                return (
                  <tr key={sig.id}>
                    <td data-label="Risk Score">
                      <div className={`anomaly-score-badge severity-${sig.severity}`}>
                        <strong>{sig.risk_score}</strong>
                        <span>{sig.severity.toUpperCase()}</span>
                      </div>
                    </td>
                    <td data-label="Establishment & Commodity">
                      <strong>{sig.store?.store_name || 'Municipal Cluster'}</strong>
                      <div className="anomaly-commodity-line">
                        <span>{sig.commodity_name || 'System Telemetry'}{sig.unit ? ` · ${sig.unit}` : ''}</span>
                        <small>{formatShortDate(sig.observed_at)} · {CHANNEL_LABELS[sig.source_channel]}</small>
                      </div>
                    </td>
                    <td data-label="Price Check">
                      <div className="anomaly-price-context">
                        <strong>{money(sig.observed_price)}</strong>
                        {sig.reference_price != null && <small>Ref: {money(sig.reference_price)}</small>}
                        {sig.peer_median_price != null ? (
                          <small>Peer Med: {money(sig.peer_median_price)}</small>
                        ) : sig.cumulative_30d_change_percent != null ? (
                          <small>30d Δ: +{sig.cumulative_30d_change_percent.toFixed(1)}%</small>
                        ) : null}
                      </div>
                    </td>
                    <td data-label="Key Signals">
                      <div className="anomaly-detector-chips" title={allLabels}>
                        {visibleCodes.map((code) => (
                          <span key={code} className="anomaly-detector-chip">
                            {SIGNAL_LABELS[code] || code}
                          </span>
                        ))}
                        {extraCount > 0 && (
                          <span className="anomaly-detector-more">+{extraCount} more</span>
                        )}
                      </div>
                    </td>
                    <td data-label="Status">
                      <span className={`anomaly-triage-pill status-${sig.triage_status}`}>
                        {TRIAGE_LABELS[sig.triage_status]}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="admin-button secondary"
                        onClick={() => void openDetail(sig.id)}
                      >
                        <Eye size={15} aria-hidden="true" />
                        <span>Inspect</span>
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {pageMeta.last_page > 1 && (
        <nav className="admin-pagination field-monitor-pagination" aria-label="Anomaly table pagination">
          <span>Showing <strong>{pageMeta.from ?? 0}–{pageMeta.to ?? 0}</strong> of <strong>{pageMeta.total}</strong></span>
          <div>
            <button type="button" aria-label="Previous page" disabled={pageMeta.current_page <= 1} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft size={16} />
            </button>
            <strong>Page {pageMeta.current_page} of {pageMeta.last_page}</strong>
            <button type="button" aria-label="Next page" disabled={pageMeta.current_page >= pageMeta.last_page} onClick={() => setPage((p) => p + 1)}>
              <ChevronRight size={16} />
            </button>
          </div>
        </nav>
      )}
    </div>
  )
}
