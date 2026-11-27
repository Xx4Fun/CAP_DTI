import React, { useEffect, useRef, useState } from 'react';
import { X, Download, Send, FileText, AlertTriangle, ExternalLink } from 'lucide-react';
import type { LegalNotice } from '../../app/types';
import { OUTCOME_LABELS, attachmentCategoryLabel, canRespond, formatDate, formatPeso, noticeStatusLabel, reasonLabel, responseBlockedReason, toNumber } from '../../app/rules';
import { CountdownBadge } from '../common/CountdownBadge';
import { trapTabKey } from '../common/focus';
import { apiError, vendorApi } from '../../services/vendorApi';

interface NoticeDetailModalProps {
  token: string;
  notice: LegalNotice | null;
  onClose: () => void;
  onStartRebuttal: (notice: LegalNotice) => void;
  onDocumentViewed?: () => void;
}

export const NoticeDetailModal: React.FC<NoticeDetailModalProps> = ({
  token,
  notice,
  onClose,
  onStartRebuttal,
  onDocumentViewed,
}) => {
  const [error, setError] = useState('');
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [activeTab, setActiveTab] = useState<'pdf' | 'summary'>('pdf');
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const blobUrlRef = useRef<string | null>(null);
  const noticeId = notice?.id ?? null;

  const replacePdfUrl = (nextUrl: string | null) => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
    }
    blobUrlRef.current = nextUrl;
    setPdfUrl(nextUrl);
  };

  // Keep keyboard focus in the dialog while it is open, and put it back somewhere useful when it closes.
  useEffect(() => {
    if (noticeId === null) return;
    const opener = document.activeElement as HTMLElement | null;
    const onKeyDown = (event: KeyboardEvent) => trapTabKey(event, dialogRef.current);
    document.addEventListener('keydown', onKeyDown);
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      // An alert row or a list on another tab no longer exists by now; fall back to the page content.
      if (opener && opener.isConnected && opener !== document.body) opener.focus();
      else document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
    };
  }, [noticeId]);

  // Load the official PDF document as soon as notice is opened
  useEffect(() => {
    if (!notice || !token) {
      replacePdfUrl(null);
      setLoadingPdf(false);
      setError('');
      return;
    }
    let active = true;
    setLoadingPdf(true);
    setError('');
    setActiveTab('pdf');

    const docPromise = vendorApi.document?.(token, notice.id);
    if (!docPromise || typeof docPromise.then !== 'function') {
      setLoadingPdf(false);
      return;
    }

    docPromise
      .then((blob) => {
        if (!active) return;
        const url = URL.createObjectURL(blob);
        replacePdfUrl(url);
        onDocumentViewed?.();
      })
      .catch((requestError) => {
        if (!active) return;
        setError(apiError(requestError, 'The official document could not be loaded.'));
      })
      .finally(() => {
        if (active) setLoadingPdf(false);
      });

    return () => {
      active = false;
      replacePdfUrl(null);
    };
  }, [notice?.id, token]);

  if (!notice) return null;

  const isSco = notice.notice_type === 'SCO';
  const blocked = responseBlockedReason(notice);

  const handleDownload = () => {
    if (!pdfUrl) return;
    const filename = `${notice.control_number ?? 'notice'}.pdf`;
    const anchor = document.createElement('a');
    anchor.href = pdfUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleFullscreen = () => {
    if (pdfUrl) {
      window.open(pdfUrl, '_blank');
    }
  };

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="notice-detail-title" onClick={onClose}>
      <div ref={dialogRef} className="modal-dialog notice-detail-dialog" onClick={(event) => event.stopPropagation()} style={{ maxWidth: '820px' }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileText size={20} color="var(--dti-navy)" />
            <h2 id="notice-detail-title">{isSco ? 'Show Cause Order' : 'Letter of Inquiry'}</h2>
          </div>
          <button ref={closeRef} type="button" className="modal-close-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            background: isSco ? '#FEF2F2' : '#FFFBEB',
            border: isSco ? '1px solid #FCA5A5' : '1px solid #FDE68A',
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            marginBottom: '14px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className={`badge ${isSco ? 'badge-danger' : 'badge-warning'}`}>{noticeStatusLabel(notice)}</span>
              <strong style={{ fontSize: '0.84rem' }}>{notice.control_number ?? `Notice #${notice.id}`}</strong>
            </div>
            {notice.status === 'issued' && <CountdownBadge dueAt={notice.due_date_timestamp} portal={notice.intended_delivery_method === 'portal'} />}
          </div>

          <div className="notice-modal-tabs">
            <button
              type="button"
              className={`notice-modal-tab-btn ${activeTab === 'pdf' ? 'active' : ''}`}
              onClick={() => setActiveTab('pdf')}
              aria-label="Official Document PDF"
            >
              <FileText size={15} />
              <span>Official Document (PDF)</span>
            </button>
            <button
              type="button"
              className={`notice-modal-tab-btn ${activeTab === 'summary' ? 'active' : ''}`}
              onClick={() => setActiveTab('summary')}
              aria-label="Violation Summary"
            >
              <span>Violation Summary</span>
              {notice.flagged_items.length > 0 && (
                <span className="notice-tab-badge">{notice.flagged_items.length}</span>
              )}
            </button>
          </div>

          {activeTab === 'pdf' ? (
            <div className="notice-pdf-container">
              {loadingPdf ? (
                <div className="notice-pdf-state loading" role="status">
                  <div className="spinner" />
                  <p>Loading official PDF document…</p>
                </div>
              ) : error ? (
                <div className="notice-pdf-state error" role="alert">
                  <AlertTriangle size={24} color="var(--danger-color)" />
                  <p>{error}</p>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setLoadingPdf(true);
                      setError('');
                      vendorApi.document(token, notice.id)
                        .then((blob) => {
                          replacePdfUrl(URL.createObjectURL(blob));
                          onDocumentViewed?.();
                        })
                        .catch((err) => setError(apiError(err, 'The official document could not be loaded.')))
                        .finally(() => setLoadingPdf(false));
                    }}
                  >
                    Retry
                  </button>
                </div>
              ) : pdfUrl ? (
                <iframe
                  src={`${pdfUrl}#toolbar=0&navpanes=0`}
                  title={notice.control_number ?? 'Official Notice Document'}
                  className="notice-pdf-frame"
                />
              ) : (
                <div className="notice-pdf-state">
                  <p>No document preview available.</p>
                </div>
              )}
            </div>
          ) : (
            <div className="dti-doc-container">
              <div className="vp-meta-grid" style={{ marginBottom: '18px', background: '#F8FAFC', padding: '16px', borderRadius: '12px', border: '1px solid #E2E8F0' }}>
                <div className="vp-meta-item">
                  <span className="vp-meta-label">Establishment</span>
                  <span className="vp-meta-value">{notice.store?.store_name ?? 'Not recorded'}</span>
                </div>
                <div className="vp-meta-item">
                  <span className="vp-meta-label">Address</span>
                  <span className="vp-meta-value">{notice.store?.address ?? 'Not recorded'}</span>
                </div>
                <div className="vp-meta-item">
                  <span className="vp-meta-label">Date Issued</span>
                  <span className="vp-meta-value">{formatDate(notice.issued_at, true)}</span>
                </div>
                <div className="vp-meta-item">
                  <span className="vp-meta-label">Delivery Status</span>
                  <span className="vp-meta-value">{notice.delivery_state === 'not_recorded' ? (notice.intended_delivery_method === 'portal' ? 'Not yet opened by you' : 'Not yet recorded') : `${notice.delivery_state} ${notice.delivered_at ? `on ${formatDate(notice.delivered_at, true)}` : ''}`}</span>
                </div>
                <div className="vp-meta-item vp-meta-item--full">
                  <span className="vp-meta-label">Response Deadline</span>
                  <span className="vp-meta-value" style={{ color: notice.due_date_timestamp ? 'var(--dti-navy)' : 'inherit' }}>
                    {notice.due_date_timestamp ? formatDate(notice.due_date_timestamp, true) : notice.intended_delivery_method === 'portal' ? 'Starts when you open the official document' : 'Starts after DTI records delivery'}
                  </span>
                </div>
                {notice.preceding_control_number && (
                  <div className="vp-meta-item vp-meta-item--full">
                    <span className="vp-meta-label">Preceding Notice</span>
                    <span className="vp-meta-value">Letter of Inquiry {notice.preceding_control_number}</span>
                  </div>
                )}
                {notice.reason && (
                  <div className="vp-meta-item vp-meta-item--full">
                    <span className="vp-meta-label">Official Reason</span>
                    <span className="vp-meta-value">{notice.reason}</span>
                  </div>
                )}
                {notice.legal_bases && notice.legal_bases.length > 0 && (
                  <div className="vp-meta-item vp-meta-item--full">
                    <span className="vp-meta-label">Legal Basis</span>
                    <span className="vp-meta-value">{notice.legal_bases.join('; ')}</span>
                  </div>
                )}
              </div>

              {notice.outcome && (
                <div className="notice-outcome" role="status">
                  <strong>{notice.outcome === 'withdrawn' ? 'Withdrawn by DTI' : `DTI decision: ${OUTCOME_LABELS[notice.outcome]}`}</strong>
                  {notice.outcome === 'escalated_to_sco' && <span>DTI followed this letter with a Show Cause Order, which appears as a separate notice.</span>}
                  {notice.outcome_reason && <span>{notice.outcome_reason}</span>}
                </div>
              )}

              <p style={{ marginBottom: '14px' }}>
                During price monitoring on <strong>{formatDate(notice.monitoring_date)}</strong>, the following commodities were recorded above the captured price reference. This summary is for convenience; the signed PDF is the official notice.
              </p>

              {notice.flagged_items.length > 0 && (
                <div className="v-table-wrap" style={{ marginBottom: '16px' }}>
                  <table className="v-table">
                    <caption className="sr-only">Observed commodities</caption>
                    <thead>
                      <tr>
                        <th>Commodity</th>
                        <th>Unit</th>
                        <th>Reference</th>
                        <th>Observed price</th>
                        <th>Variance</th>
                        {notice.flagged_items.some((item) => item.decision) && <th>DTI decision</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {notice.flagged_items.map((item, index) => {
                        const variance = toNumber(item.variance_percent);
                        return (
                          <tr key={`${item.commodity_name}-${index}`}>
                            <td>
                              <strong>{item.commodity_name ?? 'Commodity'}</strong>
                              {item.reference_label && <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{item.reference_label}</div>}
                            </td>
                            <td>{item.unit ?? '—'}</td>
                            <td>{formatPeso(item.reference_value)}</td>
                            <td style={{ color: 'var(--danger-color)', fontWeight: 700 }}>{formatPeso(item.observed_price)}</td>
                            <td>{variance !== null ? <span className="badge badge-danger">{variance > 0 ? '+' : ''}{variance.toFixed(1)}%</span> : '—'}</td>
                            {notice.flagged_items.some((entry) => entry.decision) && <td>{item.decision === 'confirmed' ? 'Confirmed' : item.decision === 'not_confirmed' ? 'Not confirmed' : '—'}</td>}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {notice.response_received_at && (
            <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: 'var(--radius-md)', border: '1px solid #CBD5E1', marginTop: '12px' }}>
              <p><strong>{notice.response_channel === 'email' || notice.response_channel === 'paper' ? `Your ${notice.response_channel} reply, as recorded by DTI` : 'Your response'}</strong> • received {formatDate(notice.response_received_at, true)}</p>
              {notice.response_reason_category && <p style={{ fontSize: '0.8rem', marginTop: '4px' }}>Reason: {reasonLabel(notice.response_reason_category)}</p>}
              {notice.response_text && <p style={{ fontSize: '0.82rem', marginTop: '6px', whiteSpace: 'pre-wrap' }}>{notice.response_text}</p>}
              {notice.attachments.length > 0 && (
                <p style={{ fontSize: '0.76rem', marginTop: '6px', color: 'var(--text-muted)' }}>
                  Attachments: {notice.attachments.map((attachment) => `${attachment.original_name} (${attachmentCategoryLabel(attachment.category)})`).join(', ')}
                </p>
              )}
            </div>
          )}

          {blocked && notice.status === 'issued' && <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '12px' }}>{blocked}</p>}
        </div>

        <div className="modal-footer" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleDownload}
              disabled={loadingPdf || !pdfUrl}
              title="Download official PDF to your device"
            >
              <Download size={15} />
              <span>{loadingPdf ? 'Loading PDF…' : 'Download official PDF'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleFullscreen}
              disabled={loadingPdf || !pdfUrl}
              title="Open PDF in a new tab"
            >
              <ExternalLink size={15} />
              <span>Fullscreen</span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {canRespond(notice) && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  onClose();
                  onStartRebuttal(notice);
                }}
              >
                <Send size={15} />
                <span>Start Response</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
