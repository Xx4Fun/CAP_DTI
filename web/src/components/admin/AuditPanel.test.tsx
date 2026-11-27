import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminApi } from '../../services/adminApi'
import type { AuditRecord } from '../../types/admin'
import { AuditPanel } from './AuditPanel'

vi.mock('../../services/adminApi', () => ({
  adminApi: {
    getAuditEvents: vi.fn(),
  },
}))

const MOCK_EVENTS: AuditRecord[] = [
  {
    id: 101,
    actor_id: 7,
    action: 'vendor_registration.approved',
    subject_type: 'App\\Models\\VendorRegistration',
    subject_id: 15,
    metadata: {
      store_name: 'Antique Quality Grocers',
      owner_name: 'Maria Clara Santos',
      vendor_user_id: 42,
      store_id: 8,
    },
    created_at: '2026-10-23T10:30:00Z',
  },
  {
    id: 102,
    actor_id: 7,
    action: 'legal.notice_issued',
    subject_type: 'App\\Models\\LegalNotice',
    subject_id: 4,
    metadata: {
      control_number: 'LOI-2026-0089',
      signature_applied: true,
      policy_version: 1,
    },
    created_at: '2026-10-23T11:15:00Z',
  },
  {
    id: 103,
    actor_id: null,
    action: 'emergency.confirmed',
    subject_type: 'App\\Models\\RegulatoryEmergency',
    subject_id: 2,
    metadata: {
      declaration_reference: 'PROC-2026-08',
      official_price_count: 14,
      srp_fallback_count: 2,
    },
    created_at: '2026-10-23T12:00:00Z',
  },
  {
    id: 104,
    actor_id: 3,
    action: 'report.validated',
    subject_type: 'App\\Models\\ConsumerReport',
    subject_id: 25,
    metadata: {
      reason: '22% price discrepancy over SRP',
      item_count: 1,
      regulatory_finding: 'confirmed_violation',
    },
    created_at: '2026-10-23T13:20:00Z',
  },
]

describe('AuditPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows a safe schema-unavailable state when audit storage is unavailable', async () => {
    vi.mocked(adminApi.getAuditEvents).mockRejectedValue({
      response: { data: { status: 'AUDIT_TRAIL_UNAVAILABLE' } },
    })

    render(<AuditPanel />)

    expect(await screen.findByRole('alert')).toHaveTextContent('AUDIT_TRAIL_UNAVAILABLE')
    expect(screen.getByRole('alert')).toHaveTextContent(/approved Admin migration/i)
  })

  it('renders plain English narratives, humanized action badges, and actor attribution instead of raw JSON', async () => {
    vi.mocked(adminApi.getAuditEvents).mockResolvedValue(MOCK_EVENTS)

    render(<AuditPanel />)

    // Verify plain English narrative summaries are present
    expect(
      await screen.findByText(/Approved vendor registration for Antique Quality Grocers/i)
    ).toBeInTheDocument()
    expect(screen.getByText(/Issued formal legal notice LOI-2026-0089/i)).toBeInTheDocument()
    expect(
      screen.getByText(/Activated State of Calamity price freeze under PROC-2026-08/i)
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Citizen receipt confirmed as price violation/i)
    ).toBeInTheDocument()

    // Verify humanized action labels
    expect(screen.getByText('Vendor Registration Approved')).toBeInTheDocument()
    expect(screen.getByText('Legal Notice Issued')).toBeInTheDocument()
    expect(screen.getByText('Price Freeze Activated')).toBeInTheDocument()
    expect(screen.getByText('Consumer Report Validated')).toBeInTheDocument()

    // Verify actor attribution
    expect(screen.getAllByText('Officer #7').length).toBe(2)
    expect(screen.getByText('System')).toBeInTheDocument()

    // Verify structured attribute pills
    expect(screen.getByText('Control Number:')).toBeInTheDocument()
    expect(screen.getByText('LOI-2026-0089')).toBeInTheDocument()
    expect(screen.getByText('Proclamation:')).toBeInTheDocument()
    expect(screen.getByText('PROC-2026-08')).toBeInTheDocument()

    // Verify technical JSON details toggle was removed for clean non-technical presentation
    expect(screen.queryByText('View technical details (JSON)')).not.toBeInTheDocument()
  })

  it('filters audit records by category dropdown', async () => {
    vi.mocked(adminApi.getAuditEvents).mockResolvedValue(MOCK_EVENTS)
    const user = userEvent.setup()

    render(<AuditPanel />)

    await screen.findByText(/Approved vendor registration for Antique Quality Grocers/i)

    const categorySelect = screen.getByRole('combobox', { name: /filter by audit category/i })

    // Filter to Legal Enforcement
    await user.selectOptions(categorySelect, 'Legal Enforcement')

    expect(screen.getByText(/Issued formal legal notice LOI-2026-0089/i)).toBeInTheDocument()
    expect(
      screen.queryByText(/Approved vendor registration for Antique Quality Grocers/i)
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Activated State of Calamity price freeze/i)).not.toBeInTheDocument()

    // Count badge reflects filtered rows
    expect(screen.getByText('Showing 1 of 4 events')).toBeInTheDocument()
  })

  it('filters audit records by keyword search', async () => {
    vi.mocked(adminApi.getAuditEvents).mockResolvedValue(MOCK_EVENTS)
    const user = userEvent.setup()

    render(<AuditPanel />)

    await screen.findByText(/Approved vendor registration for Antique Quality Grocers/i)

    const searchInput = screen.getByRole('searchbox', { name: /search audit records/i })

    // Search by proclamation reference
    await user.type(searchInput, 'PROC-2026-08')

    expect(
      screen.getByText(/Activated State of Calamity price freeze under PROC-2026-08/i)
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/Approved vendor registration for Antique Quality Grocers/i)
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Issued formal legal notice/i)).not.toBeInTheDocument()

    // Clear search using reset
    await user.clear(searchInput)
    await waitFor(() => {
      expect(
        screen.getByText(/Approved vendor registration for Antique Quality Grocers/i)
      ).toBeInTheDocument()
    })
  })

  it('shows an empty state with a reset button when no records match', async () => {
    vi.mocked(adminApi.getAuditEvents).mockResolvedValue(MOCK_EVENTS)
    const user = userEvent.setup()

    render(<AuditPanel />)

    await screen.findByText(/Approved vendor registration for Antique Quality Grocers/i)

    const searchInput = screen.getByRole('searchbox', { name: /search audit records/i })
    await user.type(searchInput, 'NonExistentStore12345')

    expect(
      screen.getByText(/No audit records match the selected criteria/i)
    ).toBeInTheDocument()

    // Click reset filters button
    await user.click(screen.getByRole('button', { name: /reset filters/i }))

    expect(
      await screen.findByText(/Approved vendor registration for Antique Quality Grocers/i)
    ).toBeInTheDocument()
  })
})
