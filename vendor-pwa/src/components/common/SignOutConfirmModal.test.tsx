// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignOutConfirmModal } from './SignOutConfirmModal';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SignOutConfirmModal', () => {
  it('does not render anything when isOpen is false', () => {
    render(<SignOutConfirmModal isOpen={false} onClose={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders title, description, and action buttons when open', () => {
    render(<SignOutConfirmModal isOpen={true} onClose={vi.fn()} onConfirm={vi.fn()} />);

    expect(screen.getByRole('dialog', { name: 'Sign out of PRICE-Watch?' })).toBeInTheDocument();
    expect(screen.getByText(/Are you sure you want to sign out\?/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stay signed in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Yes, sign out' })).toBeInTheDocument();
  });

  it('calls onClose when "Stay signed in" is clicked', () => {
    const onClose = vi.fn();
    render(<SignOutConfirmModal isOpen={true} onClose={onClose} onConfirm={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Stay signed in' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onConfirm when "Yes, sign out" is clicked', () => {
    const onConfirm = vi.fn();
    render(<SignOutConfirmModal isOpen={true} onClose={vi.fn()} onConfirm={onConfirm} />);

    fireEvent.click(screen.getByRole('button', { name: 'Yes, sign out' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when Escape key is pressed', () => {
    const onClose = vi.fn();
    render(<SignOutConfirmModal isOpen={true} onClose={onClose} onConfirm={vi.fn()} />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when clicking the backdrop overlay outside the dialog', () => {
    const onClose = vi.fn();
    render(<SignOutConfirmModal isOpen={true} onClose={onClose} onConfirm={vi.fn()} />);

    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('disables buttons when loading is true', () => {
    render(<SignOutConfirmModal isOpen={true} onClose={vi.fn()} onConfirm={vi.fn()} loading={true} />);

    expect(screen.getByRole('button', { name: 'Stay signed in' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Signing out…' })).toBeDisabled();
  });
});
