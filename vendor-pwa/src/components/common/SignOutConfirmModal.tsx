import React, { useEffect, useRef } from 'react';
import { LogOut } from 'lucide-react';

interface SignOutConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  loading?: boolean;
}

export const SignOutConfirmModal: React.FC<SignOutConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  loading = false,
}) => {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    // Focus the "Stay signed in" button by default when modal opens
    cancelBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="signout-modal-title"
      onClick={onClose}
    >
      <div
        className="modal-dialog signout-confirm-dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="signout-dialog-icon-wrap" aria-hidden="true">
          <LogOut size={26} />
        </div>

        <h2 id="signout-modal-title" className="signout-dialog-title">
          Sign out of PRICE-Watch?
        </h2>

        <p className="signout-dialog-desc">
          Are you sure you want to sign out? You will need your credentials to sign in again.
        </p>

        <div className="signout-dialog-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            disabled={loading}
          >
            Stay signed in
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? 'Signing out…' : 'Yes, sign out'}
          </button>
        </div>
      </div>
    </div>
  );
};
