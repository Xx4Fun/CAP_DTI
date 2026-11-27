import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Edit3,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Store,
} from 'lucide-react';
import type { VendorRegistrationStatusPayload, VendorSession } from '../../app/types';
import { apiError, isSessionInvalid, vendorApi } from '../../services/vendorApi';
import { VendorRegistrationForm } from './VendorRegistrationForm';
import { SignOutConfirmModal } from '../common/SignOutConfirmModal';

interface VendorRegistrationStatusProps {
  session: VendorSession;
  onSessionUpdated: (next: VendorSession) => void | Promise<void>;
  onSignOut: (notice: string | null) => void | Promise<void>;
}

export const VendorRegistrationStatus: React.FC<VendorRegistrationStatusProps> = ({
  session,
  onSessionUpdated,
  onSignOut,
}) => {
  const [editing, setEditing] = useState(session.account_state === 'rejected');
  const [checking, setChecking] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);
  const [signoutModalOpen, setSignoutModalOpen] = useState(false);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const registration = session.registration;
  const isRejected = session.account_state === 'rejected' || registration?.status === 'rejected';

  const applyPayload = useCallback(
    async (payload: VendorRegistrationStatusPayload) => {
      const current = sessionRef.current;
      if (payload.account_state === 'active') {
        await onSessionUpdated({
          token: payload.token ?? current.token,
          expires_at: payload.expires_at ?? current.expires_at,
          user: payload.user ?? current.user,
          account_state: 'active',
          registration: payload.registration,
        });
        return;
      }

      await onSessionUpdated({
        ...current,
        user: payload.user ?? current.user,
        account_state: payload.account_state,
        registration: payload.registration ?? current.registration,
      });
    },
    [onSessionUpdated]
  );

  const checkStatus = useCallback(
    async (manual = false) => {
      if (manual) setChecking(true);
      setStatusError('');
      try {
        const payload = await vendorApi.registrationStatus(session.token);
        await applyPayload(payload);
        if (manual && payload.account_state !== 'active') {
          setFeedbackToast(
            payload.account_state === 'rejected'
              ? 'DTI Antique returned feedback on your registration.'
              : 'Your registration is still awaiting DTI Antique review.'
          );
          window.setTimeout(() => setFeedbackToast(null), 4000);
        }
      } catch (error) {
        if (isSessionInvalid(error)) {
          await onSignOut('Your session ended. Sign in again to check your registration.');
          return;
        }
        if (manual) {
          setStatusError(apiError(error, 'Could not refresh registration status. Check your connection and try again.'));
        }
      } finally {
        if (manual) setChecking(false);
      }
    },
    [applyPayload, onSignOut, session.token]
  );

  useEffect(() => {
    void checkStatus(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine && !editing) {
        void checkStatus(false);
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [checkStatus, editing]);

  const handleLogout = async () => {
    void vendorApi.logout(session.token).catch(() => {});
    await onSignOut('You have signed out.');
  };

  if (editing && registration) {
    return (
      <VendorRegistrationForm
        mode="resubmit"
        token={session.token}
        initialUser={session.user}
        initialRegistration={registration}
        onBack={isRejected ? undefined : () => setEditing(false)}
        onResubmitted={async (payload) => {
          setEditing(false);
          await applyPayload(payload);
          setFeedbackToast('Registration updated and resubmitted for DTI Antique review.');
          window.setTimeout(() => setFeedbackToast(null), 4000);
        }}
      />
    );
  }

  return (
    <main className="vendor-register-shell">
      <div className="vendor-register-container" style={{ maxWidth: '760px' }}>
        <header className="vendor-register-topbar" style={{ justifyContent: 'space-between' }}>
          <div className="vendor-register-brand">
            <img src="/branding/dti-logo.png" alt="DTI Official Logo" className="vendor-register-logo" />
            <div>
              <h1>DTI Vendor Registration Status</h1>
              <p>Signed in as {session.user.name} ({session.user.email})</p>
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSignoutModalOpen(true)}>
            <LogOut size={15} />
            <span>Sign out</span>
          </button>
        </header>

        {feedbackToast && (
          <div role="status" className="login-notice-badge" style={{ marginBottom: '16px' }}>
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
            <span>{feedbackToast}</span>
          </div>
        )}

        {statusError && (
          <div role="alert" className="login-error-badge" style={{ marginBottom: '16px' }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{statusError}</span>
          </div>
        )}

        <section className="vendor-register-card" style={{ padding: '28px 24px' }}>
          {isRejected ? (
            <div role="alert" className="vendor-status-banner rejected">
              <AlertCircle size={24} style={{ flexShrink: 0 }} />
              <div>
                <h2>Registration Returned for Correction</h2>
                <p>
                  {registration?.rejection_reason ||
                    'DTI Antique requested updates to your establishment submission before activating your account.'}
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ marginTop: '12px' }}
                  onClick={() => setEditing(true)}
                >
                  <Edit3 size={15} />
                  <span>Update &amp; Resubmit Application</span>
                </button>
              </div>
            </div>
          ) : (
            <div role="status" className="vendor-status-banner pending">
              <Clock size={24} style={{ flexShrink: 0 }} />
              <div>
                <h2>Application Pending DTI Admin Approval</h2>
                <p>
                  Your vendor account and establishment details have been submitted to DTI Antique Provincial Office. Once an administrator reviews your submission, we will send an update to <strong>{session.user.email}</strong> and unlock your Vendor Portal dashboard upon approval.
                </p>
              </div>
            </div>
          )}

          {registration && (
            <div className="vendor-submitted-summary">
              <div className="vendor-submitted-header">
                <h3>
                  <Store size={18} />
                  <span>Submitted Establishment Profile</span>
                </h3>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setEditing(true)}
                  >
                    <Edit3 size={14} />
                    <span>Edit submission</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void checkStatus(true)}
                    disabled={checking}
                  >
                    <RefreshCw size={14} className={checking ? 'login-button-spinner' : ''} />
                    <span>{checking ? 'Checking…' : 'Check approval status'}</span>
                  </button>
                </div>
              </div>

              <div className="vendor-submitted-body">
                {registration.image_path && (
                  <div className="vendor-submitted-photo">
                    <img src={registration.image_path} alt={registration.store_name} />
                  </div>
                )}
                <dl className="vendor-submitted-dl">
                  <div>
                    <dt>Store / Business Name</dt>
                    <dd>{registration.store_name}</dd>
                  </div>
                  <div>
                    <dt>Registered Proprietor / Representative</dt>
                    <dd>
                      {registration.owner_name} ({registration.representative_title})
                    </dd>
                  </div>
                  <div>
                    <dt>SEC / DTI Registration No.</dt>
                    <dd>{registration.dti_sec_number || 'Not provided'}</dd>
                  </div>
                  <div>
                    <dt>Business Address</dt>
                    <dd>{registration.address}</dd>
                  </div>
                  <div>
                    <dt>Pinned GIS Coordinates</dt>
                    <dd>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <MapPin size={14} />
                        {registration.latitude.toFixed(6)}, {registration.longitude.toFixed(6)}
                      </span>
                    </dd>
                  </div>
                  {registration.submitted_at && (
                    <div>
                      <dt>Submitted</dt>
                      <dd>{new Date(registration.submitted_at).toLocaleString()}</dd>
                    </div>
                  )}
                </dl>
              </div>
            </div>
          )}

          <div className="vendor-register-notice" style={{ marginTop: '20px' }}>
            <ShieldCheck size={18} />
            <span>
              DTI Antique will send email updates to <strong>{session.user.email}</strong> when your application is approved or returned. You can also sign in anytime to check your status.
            </span>
          </div>
        </section>
      </div>

      <SignOutConfirmModal
        isOpen={signoutModalOpen}
        onClose={() => setSignoutModalOpen(false)}
        onConfirm={() => {
          setSignoutModalOpen(false);
          void handleLogout();
        }}
      />
    </main>
  );
};
