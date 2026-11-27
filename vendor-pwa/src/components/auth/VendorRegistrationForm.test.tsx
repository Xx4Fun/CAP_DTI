// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  VendorRegistrationForm,
  formatFullName,
  parseFullName,
} from './VendorRegistrationForm';
import { vendorApi } from '../../services/vendorApi';

vi.mock('../../services/vendorApi', () => ({
  apiError: (_err: unknown, fallback: string) => fallback,
  vendorApi: {
    register: vi.fn(),
    resubmitRegistration: vi.fn(),
  },
}));

describe('VendorRegistrationForm helper functions', () => {
  it('formats full name correctly with and without middle name and suffix', () => {
    expect(formatFullName('Maria Clara', 'Dela Cruz', 'Santos', 'Jr.')).toBe('Maria Clara Dela Cruz Santos Jr.');
    expect(formatFullName('Juan', '', 'Dela Cruz', '')).toBe('Juan Dela Cruz');
    expect(formatFullName('Jose', null, 'Rizal', null)).toBe('Jose Rizal');
    expect(formatFullName('  Andres  ', '  Castro  ', '  Bonifacio  ', '  III  ')).toBe('Andres Castro Bonifacio III');
  });

  it('parses composite full names into Philippine regulatory components', () => {
    expect(parseFullName('')).toEqual({ firstName: '', middleName: '', lastName: '', suffix: '' });
    expect(parseFullName('Rizal')).toEqual({ firstName: 'Rizal', middleName: '', lastName: '', suffix: '' });
    expect(parseFullName('Juan Luna')).toEqual({ firstName: 'Juan', middleName: '', lastName: 'Luna', suffix: '' });
    expect(parseFullName('Juan Carlos Luna')).toEqual({
      firstName: 'Juan',
      middleName: 'Carlos',
      lastName: 'Luna',
      suffix: '',
    });
    expect(parseFullName('Juan Carlos Luna Jr.')).toEqual({
      firstName: 'Juan',
      middleName: 'Carlos',
      lastName: 'Luna',
      suffix: 'Jr.',
    });
    expect(parseFullName('Jose Protacio Rizal III')).toEqual({
      firstName: 'Jose',
      middleName: 'Protacio',
      lastName: 'Rizal',
      suffix: 'III',
    });
  });
});

describe('VendorRegistrationForm UI & Name Decomposition', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders modernized header with authority badge, eyebrow, and back button', () => {
    const onBack = vi.fn();
    render(<VendorRegistrationForm mode="register" onBack={onBack} />);

    // Back button in navigation row
    const backBtn = screen.getByRole('button', { name: 'Back to sign in' });
    expect(backBtn).toBeInTheDocument();
    fireEvent.click(backBtn);
    expect(onBack).toHaveBeenCalledTimes(1);

    // Official authority badge
    expect(screen.getByText(/Republic of the Philippines · DTI Antique/i)).toBeInTheDocument();

    // Eyebrow and heading
    expect(screen.getByText('Official Regulatory Accreditation')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Vendor Account & Establishment Registration' })).toBeInTheDocument();
  });

  it('renders decomposed applicant name fields in 2 rows (top: first and middle, bottom: last and suffix)', () => {
    const { container } = render(<VendorRegistrationForm mode="register" />);

    expect(screen.getByLabelText(/First name \*/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Middle name$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Last name \*/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Suffix$/i)).toBeInTheDocument();

    const nameStack = container.querySelector('.vendor-name-stack');
    expect(nameStack).toBeInTheDocument();
    const rows = nameStack?.querySelectorAll('.vendor-name-row');
    expect(rows?.length).toBe(2);

    // Top row contains First name and Middle name
    expect(rows?.[0].querySelector('#vendor-reg-first-name')).toBeInTheDocument();
    expect(rows?.[0].querySelector('#vendor-reg-middle-name')).toBeInTheDocument();

    // Bottom row contains Last name and Suffix
    expect(rows?.[1].querySelector('#vendor-reg-last-name')).toBeInTheDocument();
    expect(rows?.[1].querySelector('#vendor-reg-suffix')).toBeInTheDocument();
  });

  it('synchronizes owner with applicant when defaulting to Owner / Proprietor', () => {
    render(<VendorRegistrationForm mode="register" />);

    // Type applicant name
    fireEvent.change(screen.getByLabelText(/First name \*/i), { target: { value: 'Maria Clara' } });
    fireEvent.change(screen.getByLabelText(/^Middle name$/i), { target: { value: 'Dela Cruz' } });
    fireEvent.change(screen.getByLabelText(/Last name \*/i), { target: { value: 'Santos' } });

    // Section 2 should show owner synchronization note
    expect(
      screen.getByText((content) => content.includes('Registered owner matches applicant:'))
    ).toBeInTheDocument();
    expect(screen.getByText('Maria Clara Dela Cruz Santos')).toBeInTheDocument();

    // Manager owner inputs should NOT be visible when role is Owner
    expect(screen.queryByLabelText(/Owner first name \*/i)).not.toBeInTheDocument();
  });

  it('omits the establishment role toggle on registration and defaults to Owner', () => {
    render(<VendorRegistrationForm mode="register" />);

    // The "Your role at this establishment *" field has been removed
    expect(screen.queryByText(/Your role at this establishment/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: /Your role at this establishment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /Store Manager/i })).not.toBeInTheDocument();
  });

  it('submits registration with both canonical full name and decomposed components', async () => {
    const mockRegistered = vi.fn();
    vi.mocked(vendorApi.register).mockResolvedValue({
      token: 'test-token',
      expires_at: '2026-12-31T00:00:00Z',
      user: { id: 1, name: 'Maria Clara Dela Cruz Santos Jr.', email: 'owner@mart.ph' },
    });

    render(<VendorRegistrationForm mode="register" onRegistered={mockRegistered} />);

    // Fill in applicant details
    fireEvent.change(screen.getByLabelText(/First name \*/i), { target: { value: 'Maria Clara' } });
    fireEvent.change(screen.getByLabelText(/^Middle name$/i), { target: { value: 'Dela Cruz' } });
    fireEvent.change(screen.getByLabelText(/Last name \*/i), { target: { value: 'Santos' } });
    fireEvent.change(screen.getByLabelText(/^Suffix$/i), { target: { value: 'Jr.' } });

    fireEvent.change(screen.getByLabelText(/Business email address \*/i), { target: { value: 'owner@mart.ph' } });
    fireEvent.change(screen.getByLabelText(/^Password \*/i), { target: { value: 'SuperSecret123!' } });
    fireEvent.change(screen.getByLabelText(/^Confirm password \*/i), { target: { value: 'SuperSecret123!' } });

    // Fill in store details
    fireEvent.change(screen.getByLabelText(/Store \/ business name \*/i), { target: { value: 'Santos Mini Mart' } });
    fireEvent.change(screen.getByLabelText(/Business address \*/i), { target: { value: 'San Jose Port Road, San Jose, Antique' } });

    // Attach dummy image file
    const file = new File(['dummy-image'], 'storefront.jpg', { type: 'image/jpeg' });
    const fileInput = document.getElementById('vendor-reg-photo') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    // Submit form
    fireEvent.click(screen.getByRole('button', { name: 'Submit Registration for Review' }));

    await waitFor(() => {
      expect(vendorApi.register).toHaveBeenCalledTimes(1);
    });

    const passedFormData = vi.mocked(vendorApi.register).mock.calls[0][0] as FormData;
    expect(passedFormData.get('name')).toBe('Maria Clara Dela Cruz Santos Jr.');
    expect(passedFormData.get('first_name')).toBe('Maria Clara');
    expect(passedFormData.get('middle_name')).toBe('Dela Cruz');
    expect(passedFormData.get('last_name')).toBe('Santos');
    expect(passedFormData.get('suffix')).toBe('Jr.');

    expect(passedFormData.get('owner_name')).toBe('Maria Clara Dela Cruz Santos Jr.');
    expect(passedFormData.get('owner_first_name')).toBe('Maria Clara');
    expect(passedFormData.get('owner_last_name')).toBe('Santos');
    expect(passedFormData.get('representative_title')).toBe('Owner');
    expect(passedFormData.get('store_name')).toBe('Santos Mini Mart');
    expect(passedFormData.get('address')).toBe('San Jose Port Road, San Jose, Antique');
  });
});
