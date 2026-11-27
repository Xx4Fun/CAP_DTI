import React from 'react';
import { ShieldCheck, BookOpen, FileText, ChevronRight } from 'lucide-react';
import type { ActiveTab } from '../../app/types';

interface GoodStandingBannerProps {
  onNavigateTab: (tab: ActiveTab) => void;
}

export const GoodStandingBanner: React.FC<GoodStandingBannerProps> = ({ onNavigateTab }) => {
  return (
    <section className="good-standing-banner" aria-label="Compliance status confirmation">
      <div className="good-standing-content">
        <div className="good-standing-icon-wrap" aria-hidden="true">
          <ShieldCheck size={22} className="good-standing-icon" />
        </div>
        <div className="good-standing-text">
          <div className="good-standing-badge">
            <span className="good-standing-dot" />
            <span>All Clear · No Open Notices</span>
          </div>
          <h2 className="good-standing-title">Establishment in Good Standing</h2>
        </div>
      </div>

      <div className="good-standing-actions">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onNavigateTab('srp')}
        >
          <BookOpen size={14} aria-hidden="true" />
          <span>Check SRP Catalog</span>
          <ChevronRight size={13} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onNavigateTab('notices')}
        >
          <FileText size={14} aria-hidden="true" />
          <span>Notice Archives</span>
        </button>
      </div>
    </section>
  );
};
