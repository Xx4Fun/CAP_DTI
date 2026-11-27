import { useEffect, useMemo, useState } from 'react'
import { Filter, Search, ShieldAlert, User, Cpu } from 'lucide-react'
import { adminApi } from '../../services/adminApi'
import type { AuditRecord } from '../../types/admin'
import {
  type AuditCategory,
  humanizeAuditAction,
  humanizeAuditDetails,
  humanizeAuditSubject,
} from '../../utils/auditHumanizer'

const CATEGORIES: AuditCategory[] = [
  'All',
  'Vendor & Establishments',
  'Legal Enforcement',
  'Price Freeze & Calamity',
  'Citizen Receipts',
  'Field Monitoring',
  'SRP Bulletins',
  'User & Security',
]

export function AuditPanel() {
  const [events, setEvents] = useState<AuditRecord[]>([])
  const [error, setError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<AuditCategory>('All')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    setLoading(true)

    void adminApi
      .getAuditEvents()
      .then((data) => {
        if (active) {
          setEvents(data)
          setLoading(false)
        }
      })
      .catch((requestError: unknown) => {
        if (!active) return
        setLoading(false)
        const status = (requestError as { response?: { data?: { status?: string } } })
          .response?.data?.status
        setError(
          status === 'AUDIT_TRAIL_UNAVAILABLE'
            ? 'AUDIT_TRAIL_UNAVAILABLE — Audit storage requires the approved Admin migration before this read-only trail can be used.'
            : 'The audit trail could not be loaded. Refresh or try again later.'
        )
      })

    return () => {
      active = false
    }
  }, [])

  const processedEvents = useMemo(() => {
    return events.map((event) => {
      const actionInfo = humanizeAuditAction(event.action)
      const subjectInfo = humanizeAuditSubject(event.subject_type, event.subject_id)
      const narrative = humanizeAuditDetails(event.action, event.metadata, event.actor_id)
      return {
        event,
        actionInfo,
        subjectInfo,
        narrative,
      }
    })
  }, [events])

  const filteredEvents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()

    return processedEvents.filter(({ event, actionInfo, subjectInfo, narrative }) => {
      // Category filter
      if (selectedCategory !== 'All' && actionInfo.category !== selectedCategory) {
        return false
      }

      // Keyword search
      if (!query) return true

      const matchNarrative = narrative.summary.toLowerCase().includes(query)
      const matchAction = actionInfo.label.toLowerCase().includes(query)
      const matchSubject = subjectInfo.label.toLowerCase().includes(query)
      const matchSubjectId = subjectInfo.idText?.toLowerCase().includes(query) ?? false
      const matchActor = event.actor_id != null && String(event.actor_id).includes(query)
      const matchPills = narrative.pills.some(
        (p) => p.label.toLowerCase().includes(query) || p.value.toLowerCase().includes(query)
      )
      const matchRaw = narrative.rawJson.toLowerCase().includes(query)

      return matchNarrative || matchAction || matchSubject || matchSubjectId || matchActor || matchPills || matchRaw
    })
  }, [processedEvents, selectedCategory, searchQuery])

  if (error) {
    return <p role="alert" className="admin-inline-alert">{error}</p>
  }

  return (
    <div className="admin-table-card admin-audit-card">
      <div className="admin-audit-toolbar">
        <div className="admin-audit-toolbar-left">
          <div className="admin-audit-search-wrap">
            <Search size={15} className="admin-audit-search-icon" aria-hidden="true" />
            <input
              type="search"
              className="admin-audit-search-input"
              placeholder="Search audit records or references..."
              aria-label="Search audit records"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="admin-audit-filter-wrap">
            <Filter size={15} className="admin-audit-filter-icon" aria-hidden="true" />
            <select
              className="admin-audit-filter-select"
              aria-label="Filter by audit category"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as AuditCategory)}
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'All Audit Categories' : cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="admin-audit-count-badge">
          {filteredEvents.length === events.length
            ? `${events.length} total ${events.length === 1 ? 'event' : 'events'}`
            : `Showing ${filteredEvents.length} of ${events.length} events`}
        </div>
      </div>

      <div className="admin-table-wrap">
        <table className="admin-data-table admin-audit-table">
          <caption className="sr-only">Audit trail log records</caption>
          <thead>
            <tr>
              <th style={{ width: '150px' }}>Date &amp; Time</th>
              <th style={{ width: '200px' }}>Regulatory Action</th>
              <th style={{ width: '160px' }}>Subject Entity</th>
              <th style={{ width: '140px' }}>Initiated By</th>
              <th>Regulatory Plain English Details</th>
            </tr>
          </thead>
          <tbody>
            {loading && events.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                  Loading official regulatory audit trail…
                </td>
              </tr>
            ) : filteredEvents.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                    <ShieldAlert size={28} style={{ color: '#94a3b8' }} />
                    <strong>No audit records match the selected criteria.</strong>
                    {(searchQuery || selectedCategory !== 'All') && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ marginTop: '6px' }}
                        onClick={() => {
                          setSearchQuery('')
                          setSelectedCategory('All')
                        }}
                      >
                        Reset filters
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              filteredEvents.map(({ event, actionInfo, subjectInfo, narrative }) => (
                <tr key={event.id}>
                  <td>
                    <div className="admin-audit-date-cell">
                      <span className="admin-audit-date">
                        {new Date(event.created_at).toLocaleDateString()}
                      </span>
                      <span className="admin-audit-time">
                        {new Date(event.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </span>
                    </div>
                  </td>
                  <td>
                    <span className={`admin-audit-action-badge tone-${actionInfo.tone}`}>
                      {actionInfo.label}
                    </span>
                  </td>
                  <td>
                    <div className="admin-audit-subject-wrap">
                      <span className="admin-audit-subject-label">{subjectInfo.label}</span>
                    </div>
                  </td>
                  <td>
                    {event.actor_id != null ? (
                      <span className="admin-audit-actor-pill" title={`Staff Account #${event.actor_id}`}>
                        <User size={13} style={{ color: '#2563eb' }} />
                        <span>Officer #{event.actor_id}</span>
                      </span>
                    ) : (
                      <span className="admin-audit-actor-pill admin-audit-actor-system" title="Automated System Process">
                        <Cpu size={13} style={{ color: '#64748b' }} />
                        <span>System</span>
                      </span>
                    )}
                  </td>
                  <td>
                    <div className="admin-audit-details-cell">
                      <div className="admin-audit-narrative">{narrative.summary}</div>

                      {narrative.pills.length > 0 && (
                        <div className="admin-audit-pills">
                          {narrative.pills.map((pill, idx) => (
                            <span key={idx} className="admin-audit-pill-tag">
                              <span className="admin-audit-pill-label">{pill.label}:</span>
                              <span className="admin-audit-pill-value">{pill.value}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
