import React, { useEffect, useState } from 'react';
import {
  FileText,
  BookOpen,
  MessageSquare,
  ChevronRight,
  CalendarCheck2,
  MapPin,
  Building2,
  PhoneCall,
  UserCheck,
} from 'lucide-react';
import type { ActiveTab, EmergencyInfo, LegalNotice, VendorStore } from '../../app/types';
import { formatDate } from '../../app/rules';
import { resolveStoreImage, getStoreInitials } from '../../app/storeImage';
import { ActiveNoticeBanner } from './ActiveNoticeBanner';
import { GoodStandingBanner } from './GoodStandingBanner';

interface ComplianceScorecardProps {
  store: VendorStore;
  emergency: EmergencyInfo | null;
  activeNoticeCount: number;
  onNavigateTab: (tab: ActiveTab) => void;
  activeNotice: LegalNotice | null;
  onViewNotice: (notice: LegalNotice) => void;
  onRespondNotice: (notice: LegalNotice) => void;
  recentNotices?: LegalNotice[];
  unreadMessagesCount?: number;
}

const STATUS_LABELS: Record<VendorStore['compliance_status'], string> = {
  IN_GOOD_STANDING: 'No open notices',
  UNDER_INQUIRY: 'Letter of Inquiry open',
  SHOW_CAUSE_ISSUED: 'Show Cause Order open',
};

export const ComplianceScorecard: React.FC<ComplianceScorecardProps> = ({
  store,
  emergency,
  activeNoticeCount,
  onNavigateTab,
  activeNotice,
  onViewNotice,
  onRespondNotice,
  unreadMessagesCount = 0,
}) => {
  const recidivism = store.recidivism_index ?? 0;

  const [imageFailed, setImageFailed] = useState(false);
  const imageUrl = resolveStoreImage(store);
  const initials = getStoreInitials(store.store_name);

  useEffect(() => {
    setImageFailed(false);
  }, [imageUrl]);

  return (
    <div className="dashboard-page">
      {/* 1. Store Facade Hero Banner with Framed Spacings on the Sides */}
      <section className="dashboard-hero" aria-label="Establishment Profile">
        <div className="dashboard-hero-media" aria-hidden="true">
          {imageUrl && !imageFailed ? (
            <img
              src={imageUrl}
              alt=""
              className="dashboard-hero-photo"
              loading="eager"
              decoding="async"
              onError={() => setImageFailed(true)}
            />
          ) : (
            <div className="dashboard-hero-fallback">
              <Building2 size={42} className="dashboard-hero-fallback-icon" />
              <span className="dashboard-hero-fallback-initials">{initials}</span>
            </div>
          )}
          <div className="dashboard-hero-shade" />
        </div>

        <div className="dashboard-hero-inner">
          <div className="dashboard-hero-left">
            <div className="dashboard-hero-avatar" aria-hidden="true">
              {imageUrl && !imageFailed ? (
                <img
                  src={imageUrl}
                  alt=""
                  className="dashboard-hero-avatar-img"
                  onError={() => setImageFailed(true)}
                />
              ) : (
                <span className="dashboard-hero-avatar-fallback">{initials}</span>
              )}
            </div>

            <div className="dashboard-hero-content">
              <div className="dashboard-hero-status-row">
                <span className={`hero-status-pill ${emergency ? 'pill-calamity' : 'pill-normal'}`}>
                  <span className="hero-status-dot" />
                  <span>{emergency ? 'Emergency price references in effect' : 'Standard price monitoring'}</span>
                </span>
                <span className="hero-dti-badge">
                  <span>DTI Antique Jurisdiction</span>
                </span>
              </div>

              <h1 className="dashboard-store-name">{store.store_name}</h1>

              <div className="dashboard-store-meta-group">
                <span className="dashboard-store-address">
                  <MapPin size={14} className="dashboard-store-pin" aria-hidden="true" />
                  <span>{store.address}</span>
                </span>
                {store.dti_sec_number && (
                  <span className="dashboard-store-sec">
                    <span className="dashboard-sec-bullet">•</span>
                    <span>Registration no. <strong>{store.dti_sec_number}</strong></span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="dashboard-hero-side-badge">
            <div className="hero-inspection-chip">
              <CalendarCheck2 size={16} aria-hidden="true" />
              <div className="hero-inspection-chip-copy">
                <small>Monitoring Status</small>
                <strong>{store.last_inspected_at ? `Monitored: ${formatDate(store.last_inspected_at)}` : 'Pending initial inspection'}</strong>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Quick Actions: Bento-KPI Grid (Harmonized with DTI Admin & Field PWA) */}
      <section className="dashboard-quick-actions-row" aria-label="Vendor Quick Actions">
        {/* 1. Legal Notices */}
        <button
          type="button"
          className={`service-card card-legal ${activeNoticeCount > 0 ? 'has-alert' : ''}`}
          onClick={() => onNavigateTab('notices')}
          title="Open Legal Notices"
        >
          <div className="service-top">
            <div className={`service-icon-wrap bento-icon-wrap ${activeNoticeCount > 0 ? 'bento-icon-amber' : 'bento-icon-blue'}`}>
              <FileText size={20} aria-hidden="true" />
            </div>
            {activeNoticeCount > 0 ? (
              <span className="badge-pill badge-amber">
                <span className="badge-dot" />
                {activeNoticeCount} Action Needed
              </span>
            ) : (
              <span className="badge-pill badge-green">
                <span className="badge-dot" />
                All Clear
              </span>
            )}
          </div>
          <div className="service-body">
            <span className="service-eyebrow">
              {activeNoticeCount > 0 ? 'Action Required' : 'Regulatory Notices'}
            </span>
            <div className="service-title-row">
              <strong>Legal Notices</strong>
              <ChevronRight size={15} className="service-chevron" aria-hidden="true" />
            </div>
            <span className="service-subtext">LOI &amp; Show Cause Orders</span>
          </div>
        </button>

        {/* 2. Communications */}
        <button
          type="button"
          className={`service-card card-comms ${unreadMessagesCount > 0 ? 'has-alert' : ''}`}
          onClick={() => onNavigateTab('messages')}
          title="Open Communications"
        >
          <div className="service-top">
            <div className="service-icon-wrap bento-icon-wrap bento-icon-indigo">
              <MessageSquare size={20} aria-hidden="true" />
            </div>
            {unreadMessagesCount > 0 ? (
              <span className="badge-pill badge-indigo">
                <span className="badge-dot" />
                {unreadMessagesCount} Unread
              </span>
            ) : (
              <span className="badge-pill badge-blue">
                <span className="badge-dot" />
                Connected
              </span>
            )}
          </div>
          <div className="service-body">
            <span className="service-eyebrow">Direct Desk</span>
            <div className="service-title-row">
              <strong>Communications</strong>
              <ChevronRight size={15} className="service-chevron" aria-hidden="true" />
            </div>
            <span className="service-subtext">Direct chat with DTI Evaluator</span>
          </div>
        </button>

        {/* 3. Official DTI SRP */}
        <button
          type="button"
          className="service-card card-srp"
          onClick={() => onNavigateTab('srp')}
          title="Open Official SRP Catalog"
        >
          <div className="service-top">
            <div className="service-icon-wrap bento-icon-wrap bento-icon-emerald">
              <BookOpen size={20} aria-hidden="true" />
            </div>
            <span className="badge-pill badge-green">
              <span className="badge-dot" />
              Official
            </span>
          </div>
          <div className="service-body">
            <span className="service-eyebrow">Price Compliance</span>
            <div className="service-title-row">
              <strong>Official DTI SRP</strong>
              <ChevronRight size={15} className="service-chevron" aria-hidden="true" />
            </div>
            <span className="service-subtext">Current price references</span>
          </div>
        </button>

        {/* 4. Business Profile */}
        <button
          type="button"
          className="service-card card-profile"
          onClick={() => onNavigateTab('profile')}
          title="Open Profile Settings"
        >
          <div className="service-top">
            <div className="service-icon-wrap bento-icon-wrap bento-icon-slate">
              <Building2 size={20} aria-hidden="true" />
            </div>
            <span className="badge-pill badge-slate">
              <span className="badge-dot" />
              Verified
            </span>
          </div>
          <div className="service-body">
            <span className="service-eyebrow">Store Credentials</span>
            <div className="service-title-row">
              <strong>Business Profile</strong>
              <ChevronRight size={15} className="service-chevron" aria-hidden="true" />
            </div>
            <span className="service-subtext">Authorized reps &amp; details</span>
          </div>
        </button>
      </section>

      {/* 3. Full-Length Current Issued LOI/SCO or Good Standing Banner */}
      <section className="dashboard-notice-full-width" aria-label="Regulatory Notice Status">
        {activeNotice ? (
          <ActiveNoticeBanner
            notice={activeNotice}
            onViewNotice={onViewNotice}
            onRespondNotice={onRespondNotice}
          />
        ) : (
          <GoodStandingBanner onNavigateTab={onNavigateTab} />
        )}
      </section>

      {/* 4. Side-by-Side Lower Intelligence Row: Regulatory Profile & DTI Antique Assistance */}
      <section className="dashboard-bottom-grid" aria-label="Establishment Regulatory Intelligence & Support">
        {/* Left: Regulatory Profile */}
        <div className="v-card establishment-profile-card">
          <div className="profile-card-header">
            <div className="profile-header-icon-wrap">
              <Building2 size={18} aria-hidden="true" />
            </div>
            <div className="profile-header-titles">
              <h3>Regulatory Profile</h3>
              <span className="profile-header-sub">Monitored Establishment</span>
            </div>
          </div>

          <div className="profile-details-list">
            <div className="profile-detail-item">
              <span className="profile-detail-label">Establishment</span>
              <strong className="profile-detail-value">{store.store_name}</strong>
            </div>
            <div className="profile-detail-item">
              <span className="profile-detail-label">Registration</span>
              <span className="profile-detail-value">{store.dti_sec_number ?? 'Registered with DTI Antique'}</span>
            </div>
            <div className="profile-detail-item">
              <span className="profile-detail-label">Representative</span>
              <span className="profile-detail-value flex-align">
                <UserCheck size={13} className="text-muted" aria-hidden="true" />
                <span>{store.current_representative?.name ? `${store.current_representative.name} (${store.current_representative.title})` : 'Designated Representative'}</span>
              </span>
            </div>
            <div className="profile-detail-item">
              <span className="profile-detail-label">Jurisdiction</span>
              <span className="profile-detail-value">{store.address}</span>
            </div>
            <div className="profile-detail-item">
              <span className="profile-detail-label">Notice Status</span>
              <span className="profile-detail-value">{STATUS_LABELS[store.compliance_status]}</span>
            </div>
            <div className="profile-detail-item">
              <span className="profile-detail-label">Confirmed cases</span>
              <span className="profile-detail-value">{recidivism === 0 ? '0 recorded' : `${recidivism} logged`}</span>
            </div>
          </div>
        </div>

        {/* Right: DTI Antique Assistance */}
        <div className="v-card dti-support-card">
          <div className="support-card-header">
            <div className="support-header-icon-wrap">
              <PhoneCall size={17} aria-hidden="true" />
            </div>
            <div className="support-header-titles">
              <h3>DTI Antique Assistance</h3>
              <span>Consumer Protection Division</span>
            </div>
          </div>

          <div className="support-contacts-list">
            <div className="support-contact-item">
              <span className="support-contact-label">Hotline:</span>
              <a href="tel:1384" className="support-contact-val">1-DTI (1-384)</a>
            </div>
            <div className="support-contact-item">
              <span className="support-contact-label">Desk:</span>
              <span className="support-contact-val">antique@dti.gov.ph</span>
            </div>
            <div className="support-contact-item">
              <span className="support-contact-label">Hours:</span>
              <span className="support-contact-val">Mon – Fri · 8:00 AM – 5:00 PM</span>
            </div>
            <div className="support-contact-item">
              <span className="support-contact-label">Authority:</span>
              <span className="support-contact-val">Republic Act No. 7581 (Price Act)</span>
            </div>
            <div className="support-contact-item">
              <span className="support-contact-label">Office:</span>
              <span className="support-contact-val">San Jose de Buenavista, Antique</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
