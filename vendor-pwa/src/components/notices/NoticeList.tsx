import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Eye,
  FileText,
  Package,
  Search,
} from 'lucide-react';
import type { LegalNotice } from '../../app/types';
import {
  canRespond,
  cleanCommodityTitle,
  formatDate,
  formatPeso,
  formatVariance,
  isFinished,
  noticeStatusLabel,
  toNumber,
} from '../../app/rules';
import { CountdownBadge } from '../common/CountdownBadge';

interface NoticeListProps {
  notices: LegalNotice[];
  onViewNotice: (notice: LegalNotice) => void;
  onRespondNotice: (notice: LegalNotice) => void;
}

export const NoticeList: React.FC<NoticeListProps> = ({ notices, onViewNotice, onRespondNotice }) => {
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'RESOLVED'>('ALL');
  const [search, setSearch] = useState('');
  const [expandedNotices, setExpandedNotices] = useState<Set<number>>(new Set());

  const toggleExpand = (id: number) => {
    setExpandedNotices((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const allCount = notices.length;
  const activeCount = notices.filter((n) => !isFinished(n)).length;
  const resolvedCount = notices.filter((n) => isFinished(n)).length;

  const filtered = notices.filter((notice) => {
    if (filter === 'ACTIVE' && isFinished(notice)) return false;
    if (filter === 'RESOLVED' && !isFinished(notice)) return false;
    const query = search.trim().toLowerCase();
    if (!query) return true;
    return (
      (notice.control_number ?? '').toLowerCase().includes(query) ||
      notice.flagged_items.some((item) => (item.commodity_name ?? '').toLowerCase().includes(query))
    );
  });

  return (
    <div className="notices-view">
      {/* Top Toolbar: Search + Filter Tabs with Dynamic Counts */}
      <div className="notices-toolbar">
        <div className="notices-search-wrapper">
          <Search size={16} className="notices-search-icon" />
          <input
            type="search"
            aria-label="Search notices"
            className="form-control"
            placeholder="Search by notice ref or commodity..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        <div className="notices-filter-tabs">
          {(['ALL', 'ACTIVE', 'RESOLVED'] as const).map((tab) => {
            const count = tab === 'ALL' ? allCount : tab === 'ACTIVE' ? activeCount : resolvedCount;
            const label = tab === 'ALL' ? 'All Notices' : tab === 'ACTIVE' ? 'Open' : 'Closed';
            return (
              <button
                key={tab}
                type="button"
                className={`notices-filter-tab-btn ${filter === tab ? 'active' : ''}`}
                onClick={() => setFilter(tab)}
              >
                <span>{label}</span>
                <span className={`notices-tab-count ${filter === tab ? 'active' : ''}`}>{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Notices Feed - Field Monitoring Section Style Cards */}
      <div className="notices-cards-list">
        {filtered.length === 0 ? (
          <div className="field-active-work-card notices-empty-state">
            <CheckCircle2 size={36} color="var(--success-color)" style={{ margin: '0 auto 10px' }} />
            <p><strong>No notices match the selected criteria.</strong></p>
            <p className="notices-empty-hint">Notices issued by DTI Antique to this establishment appear here.</p>
          </div>
        ) : (
          filtered.map((notice) => {
            const isSco = notice.notice_type === 'SCO';
            const isClosed = isFinished(notice);
            const isExpanded = expandedNotices.has(notice.id);
            const itemCount = notice.flagged_items.length;
            const hasMultiple = itemCount > 1;

            // Find highest variance item for preview
            const sortedByVariance = [...notice.flagged_items].sort(
              (a, b) => (toNumber(b.variance_percent) ?? -Infinity) - (toNumber(a.variance_percent) ?? -Infinity)
            );
            const topVarianceItem = sortedByVariance[0];
            const topVarianceVal = topVarianceItem ? toNumber(topVarianceItem.variance_percent) : null;
            const hasSpike = topVarianceVal !== null && topVarianceVal > 10;

            const badgeTypeClass = isClosed ? 'badge-resolved' : isSco ? 'badge-sco' : 'badge-loi';
            const pulseClass = isClosed ? 'pulse-resolved' : isSco ? 'pulse-sco' : 'pulse-loi';
            const iconClass = isClosed ? 'icon-resolved' : isSco ? 'icon-sco' : 'icon-loi';

            return (
              <article
                key={notice.id}
                className={`field-active-work-card notice-active-card ${isClosed ? 'notice-card-resolved' : isSco ? 'notice-card-sco' : 'notice-card-loi'}`}
                aria-label={`Notice ${notice.control_number ?? notice.id}`}
              >
                {/* 1. Deep Navy Banner with Pulse Dot & Timestamp */}
                <div className="field-draft-banner notice-banner">
                  <span className={`field-draft-badge notice-badge ${badgeTypeClass}`}>
                    <span className={`field-draft-pulse ${pulseClass}`} />
                    {isClosed ? 'Resolved Notice' : isSco ? 'Show Cause Order' : 'Letter of Inquiry'}
                  </span>
                  <span className="field-draft-timestamp">
                    Issued {formatDate(notice.issued_at)} • Monitored {formatDate(notice.monitoring_date)}
                  </span>
                </div>

                {/* 2. Main Card Body */}
                <div className="field-draft-body notice-body">
                  {/* Identity Row: Squircle Icon + Reference Number + DTI Subtitle */}
                  <div className="field-draft-store-info notice-store-info">
                    <div className={`field-draft-store-icon notice-icon ${iconClass}`}>
                      <FileText size={22} />
                    </div>
                    <div>
                      <h2>{notice.control_number ?? `Notice #${notice.id}`}</h2>
                      <p>Department of Trade and Industry Antique Provincial Office • Official Regulatory Notice</p>
                    </div>
                  </div>

                  {/* 3. Inset 4-Column Stats Grid */}
                  <div className="field-draft-stats-grid notice-stats-grid">
                    <div className="field-draft-stat">
                      <small>Cited Commodities</small>
                      <strong>{itemCount} line{itemCount === 1 ? '' : 's'} flagged</strong>
                    </div>

                    <div className="field-draft-stat">
                      <small>Peak Deviation</small>
                      <strong className={hasSpike ? 'stat-warn' : 'stat-ok'}>
                        {topVarianceItem
                          ? `${formatVariance(topVarianceVal)} (${cleanCommodityTitle(topVarianceItem.commodity_name, topVarianceItem.unit)})`
                          : 'Within range'}
                      </strong>
                    </div>

                    <div className="field-draft-stat">
                      <small>Response Window</small>
                      <strong className="notice-stat-window">
                        {isClosed ? (
                          <span className="notice-stat-resolved-text">{noticeStatusLabel(notice)}</span>
                        ) : notice.status === 'issued' ? (
                          <CountdownBadge
                            dueAt={notice.due_date_timestamp}
                            portal={notice.intended_delivery_method === 'portal'}
                          />
                        ) : (
                          <span>{noticeStatusLabel(notice)}</span>
                        )}
                      </strong>
                    </div>

                    <div className="field-draft-stat">
                      <small>Service Method</small>
                      <strong>
                        {notice.intended_delivery_method === 'portal'
                          ? notice.delivery_state === 'received'
                            ? 'Portal (Received)'
                            : 'Portal (Pending Open)'
                          : 'Physical Service'}
                      </strong>
                    </div>
                  </div>

                  {/* 4. Commodities Breakdown Section */}
                  {itemCount === 1 && (
                    <div className="notice-single-commodity-box">
                      <div className="notice-single-commodity-info">
                        <Package size={14} className="notice-commodities-icon" />
                        <span className="notice-single-commodity-name">
                          {cleanCommodityTitle(notice.flagged_items[0].commodity_name, notice.flagged_items[0].unit)}
                        </span>
                      </div>
                      <div className="notice-single-commodity-pricing">
                        <span className="notice-pricing-metric">
                          <span className="metric-label">Reference</span>{' '}
                          <span className="metric-val text-muted">{formatPeso(notice.flagged_items[0].reference_value)}</span>
                        </span>
                        <span className="notice-pricing-divider">→</span>
                        <span className="notice-pricing-metric">
                          <span className="metric-label">Observed</span>{' '}
                          <strong className="metric-val">{formatPeso(notice.flagged_items[0].observed_price)}</strong>
                        </span>
                        <span
                          className={`notice-variance-pill ${(toNumber(notice.flagged_items[0].variance_percent) ?? 0) > 10 ? 'spike' : 'normal'}`}
                        >
                          {formatVariance(notice.flagged_items[0].variance_percent)}
                        </span>
                      </div>
                    </div>
                  )}

                  {hasMultiple && (
                    <div className="notice-commodities-box">
                      <div
                        className="notice-commodities-header"
                        role="button"
                        tabIndex={0}
                        onClick={() => toggleExpand(notice.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleExpand(notice.id);
                          }
                        }}
                        aria-expanded={isExpanded}
                        aria-controls={`commodities-table-${notice.id}`}
                      >
                        <div className="notice-commodities-header-title">
                          <Package size={15} className="notice-commodities-icon" />
                          <span className="notice-commodities-count">
                            Cited Commodities Breakdown ({itemCount} items)
                          </span>
                        </div>

                        <button
                          type="button"
                          className="notice-expand-toggle-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpand(notice.id);
                          }}
                          aria-label={isExpanded ? 'Hide commodity details' : `View detailed table for ${itemCount} commodities`}
                        >
                          <span>{isExpanded ? 'Hide Details' : `View Detailed Table (${itemCount})`}</span>
                          <ChevronDown size={14} className={`notice-expand-chevron ${isExpanded ? 'rotated' : ''}`} />
                        </button>
                      </div>

                      {isExpanded && (
                        <div
                          id={`commodities-table-${notice.id}`}
                          className="notice-commodities-table-wrapper"
                        >
                          <table className="notice-commodities-table">
                            <thead>
                              <tr>
                                <th>Commodity</th>
                                <th className="text-right">Reference SRP</th>
                                <th className="text-right">Shelf Price</th>
                                <th className="text-right">Variance</th>
                              </tr>
                            </thead>
                            <tbody>
                              {notice.flagged_items.map((item, index) => {
                                const variance = toNumber(item.variance_percent);
                                const isSpike = variance !== null && variance > 10;
                                return (
                                  <tr key={`${item.commodity_name}-${index}`}>
                                    <td className="notice-table-cell-commodity">
                                      <span className="notice-table-item-name">
                                        {cleanCommodityTitle(item.commodity_name, item.unit)}
                                      </span>
                                    </td>
                                    <td className="notice-table-cell-num text-right text-muted">
                                      {formatPeso(item.reference_value)}
                                    </td>
                                    <td className="notice-table-cell-num text-right font-semibold">
                                      {formatPeso(item.observed_price)}
                                    </td>
                                    <td className="notice-table-cell-variance text-right">
                                      <span className={`notice-variance-pill ${isSpike ? 'spike' : 'normal'}`}>
                                        {formatVariance(item.variance_percent)}
                                        {isSpike ? ' Spike' : ''}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 5. Bottom Actions Bar */}
                  <div className="field-draft-actions-bar notice-actions-bar">
                    {canRespond(notice) ? (
                      <button
                        type="button"
                        className="primary-button field-draft-resume notice-primary-action"
                        onClick={() => onRespondNotice(notice)}
                      >
                        <ArrowRight size={18} />
                        <span>Submit Explanation</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="primary-button field-draft-resume notice-primary-action"
                        onClick={() => onViewNotice(notice)}
                      >
                        <Eye size={18} />
                        <span>View Notice Document</span>
                      </button>
                    )}

                    {canRespond(notice) && (
                      <button
                        type="button"
                        className="secondary-button notice-secondary-action"
                        onClick={() => onViewNotice(notice)}
                      >
                        <Eye size={16} />
                        <span>View Notice Document</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
};
