import { lazy, Suspense, useEffect, useState } from 'react'
import { adminApi } from '../../services/adminApi'
import { regulatoryRefresh } from '../../services/regulatoryRefresh'
import { representativeAuditDetails } from '../../utils/representativeAudit'
import type { AdminOverviewRecord, AuditRecord, ConsumerReportRecord, LegalNoticeRecord, MonitoringRecordRecord, StoreRecord } from '../../types/admin'
import type { AdminUser } from '../../types/admin'

const StoreManager = lazy(() => import('./StoreManager').then((module) => ({ default: module.StoreManager })))
const StoreOnboarding = lazy(() => import('../StoreOnboarding').then((module) => ({ default: module.StoreOnboarding })))
const CitizenTipReview = lazy(() => import('./CitizenTipReview').then((module) => ({ default: module.CitizenTipReview })))
const StoreCommunications = lazy(() => import('./StoreCommunications').then((module) => ({ default: module.StoreCommunications })))
const LegalNoticeManager = lazy(() => import('./LegalNoticeManager').then((module) => ({ default: module.LegalNoticeManager })))
const EmergencyToggle = lazy(() => import('./EmergencyToggle').then((module) => ({ default: module.EmergencyToggle })))
const LazySrpManagementPanel = lazy(() => import('./SrpManagementPanel').then((module) => ({ default: module.SrpManagementPanel })))
const SettingsPanel = lazy(() => import('./SettingsPanel').then((module) => ({ default: module.SettingsPanel })))
const UserManagementPanel = lazy(() => import('./UserManagementPanel').then((module) => ({ default: module.UserManagementPanel })))
const FieldMonitoringRecords = lazy(() => import('./FieldMonitoringRecords').then((module) => ({ default: module.FieldMonitoringRecords })))
const LazyAnomalyDetectionPanel = lazy(() => import('./AnomalyDetectionPanel').then((module) => ({ default: module.AnomalyDetectionPanel })))

const PanelLoader = () => (
  <div className="admin-dashboard-workspace" role="status" aria-label="Loading Admin module">
    <span className="sr-only">Loading Admin module...</span>
    <div className="admin-metric-grid-4">
      {Array.from({ length: 4 }, (_, index) => <div key={index} className="admin-skeleton-block" style={{ height: '116px' }} />)}
    </div>
    <div className="admin-skeleton-block" style={{ height: '420px' }} />
  </div>
)

export function SettingsPanelWrapper(props: { user: AdminUser; onUserUpdate?: (user: Partial<AdminUser>) => void }) {
  return <Suspense fallback={<PanelLoader />}><SettingsPanel user={props.user} onUserUpdate={props.onUserUpdate} /></Suspense>
}

import type { ModuleId, NavigateTo } from './AdminShell'

/** Open notice states the dashboard lists; `view` is the Legal Actions list a notice of that state opens in. */
const LEGAL_STATES = [
  { status: 'draft', label: 'Draft', badge: 'info', view: 'queue' },
  { status: 'issued', label: 'Awaiting response', badge: 'warning', view: 'issued' },
  { status: 'response_received', label: 'Response received', badge: 'success', view: 'issued' },
]
type LegalGroup = typeof LEGAL_STATES[number] & { total: number; rows: LegalNoticeRecord[] }
const DASHBOARD_ROWS = 5
const cardHeading = { fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', margin: 0 }
const cardLink = { background: 'none', border: 'none', color: '#0052cc', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', padding: 0 }
const cardNotice = { padding: '1rem', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0', color: '#475569' }

function formatSubjectType(type?: string): string {
  if (!type) return 'System Record'
  if (type.includes('ConsumerReport')) return 'Receipt Review'
  if (type.includes('Store')) return 'Store Registry'
  if (type.includes('SrpBulletin')) return 'SRP Bulletin'
  if (type.includes('TemporalInspection')) return 'Field Inspection'
  if (type.includes('LegalNotice')) return 'Legal Notice'
  if (type.includes('User')) return 'System User'

  const parts = type.split('\\')
  const name = parts[parts.length - 1]
  return name.replace(/([A-Z])/g, ' $1').trim()
}

export function OverviewPanel(props: { onNavigate?: NavigateTo }) {
  const [summary, setSummary] = useState<AdminOverviewRecord | null>(null)
  const [reportsList, setReportsList] = useState<ConsumerReportRecord[]>([])
  const [error, setError] = useState(false)
  // First-page rows per open state from the Legal Actions list endpoint; null while loading, 'unavailable' if it cannot be read.
  const [legalNotices, setLegalNotices] = useState<LegalGroup[] | null | 'unavailable'>(null)
  // Latest accepted visits from the Field Monitoring list endpoint; same loading and unavailable states.
  const [visits, setVisits] = useState<MonitoringRecordRecord[] | null | 'unavailable'>(null)

  useEffect(() => {
    void adminApi.getReportPage?.({ page: 1, per_page: 4 }).then((page) => setReportsList(page?.data ?? [])).catch(() => {})
    if (!adminApi.getMonitoringRecords) setVisits('unavailable')
    else void adminApi.getMonitoringRecords({ per_page: 10 }).then((page) => setVisits(page.data.slice(0, DASHBOARD_ROWS))).catch(() => setVisits('unavailable'))
    if (!adminApi.getLegalNotices) { setLegalNotices('unavailable'); return }
    void Promise.all(LEGAL_STATES.map(async (item) => {
      const page = await adminApi.getLegalNotices({ status: item.status, page: 1 })
      return { ...item, total: page.total, rows: page.data }
    })).then(setLegalNotices).catch(() => setLegalNotices('unavailable'))
  }, [])

  useEffect(() => {
    let request = 0
    const refresh = () => {
      const current = ++request
      void adminApi.getOverview().then((value) => { if (current === request) { setSummary(value); setError(false) } })
        .catch(() => { if (current === request) setError(true) })
    }
    refresh()
    const stop = regulatoryRefresh(refresh)
    return () => { request++; stop() }
  }, [])

  if (error) return <p role="alert" className="admin-inline-alert">The regulatory overview could not load. Refresh or try again later.</p>

  if (!summary) {
    return (
      <div className="admin-dashboard-workspace" role="status" aria-label="Loading regulatory overview">
        <span className="sr-only">Loading regulatory overview...</span>
        <div className="admin-metric-grid-4">
          <div className="admin-skeleton-block" style={{ height: '116px' }} />
          <div className="admin-skeleton-block" style={{ height: '116px' }} />
          <div className="admin-skeleton-block" style={{ height: '116px' }} />
          <div className="admin-skeleton-block" style={{ height: '116px' }} />
        </div>
        <div className="dashboard-grid-50-50">
          <div className="admin-skeleton-block" style={{ height: '310px' }} />
          <div className="admin-skeleton-block" style={{ height: '310px' }} />
        </div>
        <div className="admin-skeleton-block" style={{ height: '320px' }} />
        <div className="admin-skeleton-block" style={{ height: '320px' }} />
      </div>
    )
  }

  const storesList = summary.recent_stores ?? []
  const srpCount = summary.active_srp_bulletins
  const legalRows = Array.isArray(legalNotices)
    ? legalNotices.flatMap((group) => group.rows.map((notice) => ({ notice, group })))
      .sort((a, b) => b.notice.updated_at.localeCompare(a.notice.updated_at)).slice(0, DASHBOARD_ROWS)
    : []
  const openNotices = Array.isArray(legalNotices) ? legalNotices.reduce((sum, group) => sum + group.total, 0) : null

  return (
    <div className="admin-dashboard-workspace">
      {/* 4-Card Top KPI Metric Grid matching mockup */}
      <div className="admin-metric-grid-4">
        <article className="kpi-card horizontal blue">
          <div className="kpi-circle-icon blue">
            <i className="fa-solid fa-store" aria-hidden="true" />
          </div>
          <div className="kpi-card-content">
            <span className="kpi-card-title">REGISTERED STORES</span>
            <strong className="kpi-card-val blue">{summary.stores}</strong>
            <span className="kpi-card-sub">{summary.stores > 0 ? `${summary.stores} registered stores` : 'No records yet'}</span>
          </div>
        </article>

        <article className="kpi-card horizontal amber">
          <div className="kpi-circle-icon amber">
            <i className="fa-solid fa-file-lines" aria-hidden="true" />
          </div>
          <div className="kpi-card-content">
            <span className="kpi-card-title">REPORTS AWAITING DECISION</span>
            <strong className="kpi-card-val amber">{summary.pending_reports}</strong>
            <span className="kpi-card-sub">{summary.pending_reports > 0 ? 'Awaiting evaluator decision' : 'Nothing awaiting decision'}</span>
          </div>
        </article>

        <article className="kpi-card horizontal purple">
          <div className="kpi-circle-icon purple">
            <i className="fa-solid fa-file-contract" aria-hidden="true" />
          </div>
          <div className="kpi-card-content">
            <span className="kpi-card-title">ACTIVE SRP BULLETINS</span>
            <strong className="kpi-card-val purple">{srpCount ?? 'Unavailable'}</strong>
            <span className="kpi-card-sub">{srpCount === undefined ? 'Bulletin count unavailable' : srpCount > 0 ? 'Current price references' : 'No bulletins in effect'}</span>
          </div>
        </article>

        <article className="kpi-card horizontal red">
          <div className="kpi-circle-icon red">
            <i className="fa-solid fa-scale-balanced" aria-hidden="true" />
          </div>
          <div className="kpi-card-content">
            <span className="kpi-card-title">ACTIVE LEGAL ACTIONS</span>
            <strong className="kpi-card-val red">{legalNotices === null ? '—' : openNotices ?? 'Unavailable'}</strong>
            <span className="kpi-card-sub">{legalNotices === null ? 'Loading notices' : openNotices === null ? 'Legal notices unavailable' : openNotices > 0 ? 'Open notices' : 'No open notices'}</span>
          </div>
        </article>
      </div>

      {/* Row 2: Consumer Reports and Store Registry */}
      <div className="dashboard-grid-50-50">
        {/* Consumer Reports Card */}
        <div className="dashboard-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <i className="fa-solid fa-file-lines" style={{ color: '#0052cc', fontSize: '1.2rem' }} aria-hidden="true" />
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', margin: 0 }}>Consumer Reports</h3>
            </div>
            <button
              type="button"
              onClick={() => props.onNavigate?.('consumer_reports')}
              style={{ background: 'none', border: 'none', color: '#0052cc', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', padding: 0 }}
            >
              View all
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 2.4fr 1.2fr 0.9fr', gap: '0.5rem', padding: '0.55rem 0', borderTop: '1px solid #f1f5f9', borderBottom: '1px solid #e2e8f0', fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
            <span>Reference</span>
            <span>Store Name</span>
            <span>Submitted Date</span>
            <span style={{ textAlign: 'right' }}>Status</span>
          </div>

          {reportsList.length === 0 ? (
            <div style={{ padding: '1.75rem 0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1.75rem' }}>
              <div style={{ width: '82px', height: '82px', borderRadius: '50%', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <i className="fa-solid fa-file-lines" style={{ fontSize: '2.2rem', color: '#94a3b8' }} aria-hidden="true" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.35rem' }}>
                <strong style={{ fontSize: '1rem', color: '#0f172a', fontWeight: 700 }}>No receipt reviews pending</strong>
                <p style={{ margin: 0, fontSize: '0.83rem', color: '#64748b', lineHeight: 1.35, maxWidth: '280px' }}>
                  Submitted citizen receipts and OCR scans will appear here for audit.
                </p>
                <button
                  type="button"
                  onClick={() => props.onNavigate?.('consumer_reports')}
                  style={{ marginTop: '0.4rem', background: '#0052cc', color: '#ffffff', border: 'none', padding: '0.5rem 1.15rem', borderRadius: '8px', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer' }}
                >
                  View receipt queue
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {reportsList.map((report) => (
                <div key={report.id} style={{ display: 'grid', gridTemplateColumns: '1.5fr 2.4fr 1.2fr 0.9fr', gap: '0.5rem', padding: '0.65rem 0', borderBottom: '1px solid #f1f5f9', alignItems: 'center', fontSize: '0.83rem' }}>
                  <span style={{ fontWeight: 700, color: '#0f172a', wordBreak: 'break-word' }}>{report.report_reference}</span>
                  <span style={{ color: '#64748b', wordBreak: 'break-word', lineHeight: 1.35 }}>{report.store_name || 'Commercial Store'}</span>
                  <span style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{new Date(report.submitted_at).toLocaleDateString()}</span>
                  <span style={{ textAlign: 'right' }}>
                    <span className={`kpi-badge ${['Resolved', 'Closed'].includes(report.status) ? 'success' : 'warning'}`}>
                      {report.status}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Store Registry Card */}
        <div className="dashboard-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <i className="fa-solid fa-store" style={{ color: '#0052cc', fontSize: '1.2rem' }} aria-hidden="true" />
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', margin: 0 }}>Store Registry</h3>
            </div>
            <button
              type="button"
              onClick={() => props.onNavigate?.('establishments_access')}
              style={{ background: 'none', border: 'none', color: '#0052cc', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', padding: 0 }}
            >
              View all
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1.8fr 2.2fr 0.9fr', gap: '0.5rem', padding: '0.55rem 0', borderTop: '1px solid #f1f5f9', borderBottom: '1px solid #e2e8f0', fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
            <span>Store Name</span>
            <span>SEC Number</span>
            <span>Address</span>
            <span style={{ textAlign: 'right' }}>Status</span>
          </div>

          {storesList.length === 0 ? (
            <div style={{ padding: '1.75rem 0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1.75rem' }}>
              <div style={{ width: '82px', height: '82px', borderRadius: '50%', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <i className="fa-solid fa-store" style={{ fontSize: '2.2rem', color: '#94a3b8' }} aria-hidden="true" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.35rem' }}>
                <strong style={{ fontSize: '1rem', color: '#0f172a', fontWeight: 700 }}>No stores registered yet</strong>
                <p style={{ margin: 0, fontSize: '0.83rem', color: '#64748b', lineHeight: 1.35, maxWidth: '280px' }}>
                  Register your first store to start monitoring and validating prices.
                </p>
                <button
                  type="button"
                  onClick={() => props.onNavigate?.('establishments_access')}
                  style={{ marginTop: '0.4rem', background: '#0052cc', color: '#ffffff', border: 'none', padding: '0.5rem 1.15rem', borderRadius: '8px', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer' }}
                >
                  Add first store
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {storesList.map((store) => (
                <div key={store.id} style={{ display: 'grid', gridTemplateColumns: '1.5fr 1.8fr 2.2fr 0.9fr', gap: '0.5rem', padding: '0.65rem 0', borderBottom: '1px solid #f1f5f9', alignItems: 'center', fontSize: '0.83rem' }}>
                  <span style={{ fontWeight: 700, color: '#0f172a', wordBreak: 'break-word', lineHeight: 1.35 }}>{store.store_name}</span>
                  <span style={{ color: '#64748b', wordBreak: 'break-word', lineHeight: 1.35 }}>{store.dti_sec_number || 'DTI Registered'}</span>
                  <span style={{ color: '#64748b', wordBreak: 'break-word', lineHeight: 1.35 }}>{store.address}</span>
                  <span style={{ textAlign: 'right' }}>
                    <span className={`kpi-badge ${store.is_active ? 'success' : 'warning'}`}>
                      {store.is_active ? 'Active' : 'Pending'}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Field Monitoring, latest accepted visits */}
      <div className="dashboard-card" style={{ gap: '0.85rem', height: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <i className="fa-solid fa-clipboard-check" style={{ color: '#0052cc', fontSize: '1.2rem' }} aria-hidden="true" />
            <h3 style={cardHeading}>Field Monitoring</h3>
          </div>
          <button type="button" onClick={() => props.onNavigate?.('field_monitoring', { monitor_tab: 'records' })} style={cardLink}>View all</button>
        </div>

        {visits === null ? <div className="admin-skeleton-block" style={{ height: '200px' }} role="status" aria-label="Loading field monitoring visits" />
          : visits === 'unavailable' ? <div role="status" style={cardNotice}>Field monitoring visits could not be loaded. Open Field Monitoring to review visits.</div>
          : visits.length === 0 ? <div role="status" style={cardNotice}>No accepted monitoring visits yet. Visits finalized by field officers will appear here.</div>
          : <div className="admin-table-wrap">
            <table className="admin-data-table">
              <caption className="sr-only">Latest accepted field monitoring visits</caption>
              <thead><tr><th>Establishment</th><th>Location</th><th>Field officer</th><th>Visit date</th><th>Protocol</th><th>Items monitored</th><th>Result</th></tr></thead>
              <tbody>
                {visits.map((visit) => <tr key={visit.id}>
                  <td><strong>{visit.store.store_name}</strong></td>
                  <td>{visit.store.address}</td>
                  <td>{visit.officer?.name ?? 'Officer unavailable'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{new Date(visit.finalized_at).toLocaleDateString()}</td>
                  <td><span className={`kpi-badge ${visit.protocol_mode === 'emergency' ? 'danger' : 'info'}`}>{visit.protocol_mode === 'emergency' ? 'Emergency' : 'Standard'}</span></td>
                  <td>{visit.items_count ?? 0}</td>
                  <td><span className={`kpi-badge ${visit.anomaly_count > 0 ? 'danger' : 'success'}`}>{visit.anomaly_count > 0 ? `${visit.anomaly_count} flagged` : 'No findings'}</span></td>
                </tr>)}
              </tbody>
            </table>
          </div>}
      </div>

      {/* Row 4: Active Legal Actions, open notices */}
      <div className="dashboard-card" style={{ gap: '0.85rem', height: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <i className="fa-solid fa-scale-balanced" style={{ color: '#0052cc', fontSize: '1.2rem' }} aria-hidden="true" />
            <h3 style={cardHeading}>Active Legal Actions</h3>
          </div>
          <button type="button" onClick={() => props.onNavigate?.('legal_actions')} style={cardLink}>Open Legal Actions</button>
        </div>

        {legalNotices === null ? <div className="admin-skeleton-block" style={{ height: '200px' }} role="status" aria-label="Loading legal notices" />
          : legalNotices === 'unavailable' ? <div role="status" style={cardNotice}>Legal notices could not be loaded. Open Legal Actions to review them.</div>
          : legalRows.length === 0 ? <div role="status" style={cardNotice}>No open notices. Drafted and issued notices will appear here.</div>
          : <div className="admin-table-wrap">
            <table className="admin-data-table">
              <caption className="sr-only">Most recently updated open legal notices</caption>
              <thead><tr><th>Notice</th><th>Establishment</th><th>Location</th><th>Items flagged</th><th>Issued</th><th>Response due</th><th>Status</th></tr></thead>
              <tbody>
                {legalRows.map(({ notice, group }) => {
                  const store = notice.store ?? notice.source_snapshot?.store
                  const due = notice.due_date_timestamp ? new Date(notice.due_date_timestamp) : null
                  return <tr key={notice.id}>
                    <td><button type="button" onClick={() => props.onNavigate?.('legal_actions', { view: group.view, source_notice: notice.id })} style={{ ...cardLink, textAlign: 'left' }}>{notice.notice_type} {notice.control_number ?? 'draft'}</button></td>
                    <td><strong>{store?.store_name ?? 'Establishment unavailable'}</strong></td>
                    <td>{store?.address ?? '—'}</td>
                    <td>{notice.source_snapshot?.items?.length ?? 0}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{notice.issued_at ? new Date(notice.issued_at).toLocaleDateString() : 'Not issued'}</td>
                    <td style={{ whiteSpace: 'nowrap', ...(due && notice.status === 'issued' && due < new Date() ? { color: '#b91c1c', fontWeight: 700 } : {}) }}>{due ? due.toLocaleDateString() : '—'}</td>
                    <td><span className={`kpi-badge ${group.badge}`}>{group.label}</span></td>
                  </tr>
                })}
              </tbody>
            </table>
          </div>}
      </div>
    </div>
  )
}

export function StoreRegistrationPanel(props: { onNavigate?: (module: ModuleId) => void; onBack?: () => void; onCreated?: (store: StoreRecord) => void }) {
  return (
    <Suspense fallback={<PanelLoader />}>
    <StoreOnboarding
      onBack={props.onBack}
      onCreated={(store) => {
        // Callers continuing a flow (vendor invitation) take the new store; ordinary registration opens the GIS map.
        if (props.onCreated) {
          props.onCreated(store)
          return
        }
        if (props.onNavigate) {
          props.onNavigate('gis_monitoring')
        }
      }}
    />
    </Suspense>
  )
}

export function StoreMonitoringPanel(props: { onNavigate?: NavigateTo }) {
  return <Suspense fallback={<PanelLoader />}><StoreManager onNavigate={props.onNavigate} /></Suspense>
}

export function EstablishmentsAccessPanel(props: { onNavigate?: (module: ModuleId) => void }) {
  return <Suspense fallback={<PanelLoader />}><UserManagementPanel vendorRegistration={({ onBack, onCreated }) => <StoreRegistrationPanel onNavigate={props.onNavigate} onBack={onBack} onCreated={onCreated} />} /></Suspense>
}

export function CommunicationsPanel(props: { onNavigate?: NavigateTo }) {
  return <Suspense fallback={<PanelLoader />}><StoreCommunications onNavigate={props.onNavigate} /></Suspense>
}

export function SrpManagementPanel() {
  return <Suspense fallback={<PanelLoader />}><LazySrpManagementPanel /></Suspense>
}

export function ReportReviewPanel() {
  return <Suspense fallback={<PanelLoader />}><CitizenTipReview /></Suspense>
}

export function EmergencyPanel() {
  return <Suspense fallback={<PanelLoader />}><EmergencyToggle /></Suspense>
}

export function LegalDraftPanel(props: { onNavigate?: NavigateTo }) {
  return <Suspense fallback={<PanelLoader />}><LegalNoticeManager onNavigate={props.onNavigate} /></Suspense>
}

export function AuditPanel() {
  const [events, setEvents] = useState<AuditRecord[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void adminApi.getAuditEvents().then(setEvents).catch((requestError: unknown) => {
      const status = (requestError as { response?: { data?: { status?: string } } })
        .response?.data?.status
      setError(status === 'AUDIT_TRAIL_UNAVAILABLE'
        ? 'AUDIT_TRAIL_UNAVAILABLE — Audit storage requires the approved Admin migration before this read-only trail can be used.'
        : 'The audit trail could not be loaded. Refresh or try again later.')
    })
  }, [])

  if (error) {
    return <p role='alert' className='admin-inline-alert'>{error}</p>
  }

  return (
    <div className="admin-table-card">
      <div className="admin-table-wrap">
        <table className="admin-data-table">
          <caption className="sr-only">Audit trail log records</caption>
          <thead>
            <tr>
              <th>Time</th>
              <th>Action</th>
              <th>Subject</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td style={{ whiteSpace: 'nowrap', color: '#64748b', fontSize: '0.82rem' }}>
                  {new Date(event.created_at).toLocaleString()}
                </td>
                <td>
                  <span className="admin-audit-action-badge">
                    {event.action === 'store.representative_changed' ? 'Representative changed' : event.action}
                  </span>
                </td>
                <td>
                  <strong>{formatSubjectType(event.subject_type)}</strong>
                  {event.subject_id != null && <small>ID #{event.subject_id}</small>}
                </td>
                <td>
                  {event.action === 'store.representative_changed' ? (
                    <span>Account #{event.actor_id ?? 'unknown'} · {representativeAuditDetails(event.metadata)}</span>
                  ) : (
                    <code className="admin-audit-code">{JSON.stringify(event.metadata)}</code>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function FieldMonitoringPanel(props: { onNavigate?: NavigateTo }) {
  return <Suspense fallback={<PanelLoader />}><FieldMonitoringRecords onNavigate={props.onNavigate} /></Suspense>
}

export function AnomalyDetectionPanel(props: { onNavigate?: NavigateTo }) {
  return (
    <Suspense fallback={<PanelLoader />}>
      <LazyAnomalyDetectionPanel onNavigate={props.onNavigate} />
    </Suspense>
  )
}
