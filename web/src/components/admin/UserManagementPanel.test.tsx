import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminApi } from '../../services/adminApi'
import { UserManagementPanel } from './UserManagementPanel'
import adminCss from './admin.css?raw'
import { AdminToastHost } from './AdminToastHost'
import type { StoreRecord, VendorRegistrationRecord } from '../../types/admin'

vi.mock('../../services/adminApi', () => ({
  adminApi: {
    getManagedUsers: vi.fn(),
    createFieldOfficer: vi.fn(),
    updateManagedUser: vi.fn(),
    resetManagedUserPassword: vi.fn(),
    getStores: vi.fn(),
    getVendorRegistrations: vi.fn(),
    approveVendorRegistration: vi.fn(),
    rejectVendorRegistration: vi.fn(),
    unlinkStoreVendor: vi.fn(),
  },
}))

const usersPage = {
  records: [
    {
      id: 7,
      name: 'Maria Vendor',
      email: 'maria@example.test',
      role: 'vendor' as const,
      is_active: true,
      created_at: '2026-08-23T08:00:00Z',
      stores: [{ id: 4, store_name: 'Antique Market' }],
    },
  ],
  pagination: { current_page: 1, last_page: 3, per_page: 10, total: 21, from: 1, to: 10 },
  counts: { total: 21, field_officer: 8, vendor: 13, inactive: 2, pending_registrations: 1 },
}

const store = (overrides: Partial<StoreRecord>): StoreRecord => ({
  id: 1,
  store_name: 'Store',
  address: 'San Jose, Antique',
  latitude: 10,
  longitude: 121,
  is_active: true,
  is_verified: true,
  is_public: true,
  vendor_user_id: null,
  ...overrides,
})

const pendingRegistration = (overrides: Partial<VendorRegistrationRecord> = {}): VendorRegistrationRecord => ({
  id: 51,
  store_name: 'San Jose Fresh Mart',
  owner_name: 'Pedro Penduko',
  dti_sec_number: 'DTI-2026-88412',
  address: 'Tradetown, San Jose de Buenavista, Antique',
  latitude: 10.745123,
  longitude: 121.941456,
  image_path: 'https://assets.example.test/vendor-registrations/fresh-mart.webp',
  status: 'pending',
  review_reason: null,
  submitted_at: '2026-10-17T08:00:00Z',
  reviewed_at: null,
  user: { id: 41, name: 'Pedro Penduko', email: 'pedro@freshmart.test', is_active: false },
  reviewer: null,
  approved_store: null,
  ...overrides,
})

describe('User Management', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.history.replaceState({}, '', '/')
    vi.mocked(adminApi.getManagedUsers).mockResolvedValue(usersPage)
    vi.mocked(adminApi.getVendorRegistrations).mockResolvedValue([pendingRegistration()])
    vi.mocked(adminApi.getStores).mockResolvedValue([
      store({ id: 4, store_name: 'Antique Market', vendor_user_id: 7 }),
      store({ id: 9, store_name: 'Unlinked Grocery', address: 'Dalipe, San Jose, Antique' }),
    ])
  })

  it('renders a paginated user table, summary counts, and applies role filters', async () => {
    const user = userEvent.setup()
    render(<UserManagementPanel />)

    expect(await screen.findByRole('table', { name: 'Managed user accounts' })).toBeInTheDocument()
    expect(screen.getByText('Maria Vendor')).toBeInTheDocument()
    expect(screen.getByText('Antique Market')).toBeInTheDocument()
    expect(screen.getByText('Field officers').closest('span')).toHaveTextContent('8')
    expect(screen.getByText('Pending approvals').closest('span')).toHaveTextContent('1')

    await user.click(screen.getByRole('button', { name: 'DTI Field Monitoring' }))
    await waitFor(() =>
      expect(adminApi.getManagedUsers).toHaveBeenLastCalledWith(
        expect.objectContaining({
          role: 'field_officer',
          page: 1,
          per_page: 10,
        }),
      ),
    )
  })

  it('uses an accessible status filter without a visible label', async () => {
    render(
      <>
        <UserManagementPanel />
        <AdminToastHost />
      </>,
    )

    await screen.findByText('Maria Vendor')
    expect(screen.getByRole('combobox', { name: 'Filter users by status' })).toBeInTheDocument()
    expect(screen.queryByText('Status', { selector: '.user-status-filter > span' })).not.toBeInTheDocument()
  })

  it('uses one 48px height for each filter toolbar control', () => {
    expect(adminCss).toMatch(/\.user-management-command\s*\{[^}]*--user-toolbar-control-height:\s*48px;/s)
    expect(adminCss).toMatch(
      /\.user-management-command \.admin-search-field input\s*\{[^}]*height:\s*var\(--user-toolbar-control-height\);/s,
    )
    expect(adminCss).toMatch(/\.user-role-tabs\s*\{[^}]*height:\s*var\(--user-toolbar-control-height\);/s)
    expect(adminCss).toMatch(/\.user-status-filter select\s*\{[^}]*height:\s*var\(--user-toolbar-control-height\);/s)
  })

  it('lists pending vendor self-registrations with storefront photo fallback and approves as a new establishment', async () => {
    vi.mocked(adminApi.approveVendorRegistration).mockResolvedValue({
      registration: pendingRegistration({ status: 'approved' }),
      store: store({ id: 55, store_name: 'San Jose Fresh Mart', vendor_user_id: 41 }),
    })
    const user = userEvent.setup()
    render(
      <>
        <UserManagementPanel />
        <AdminToastHost />
      </>,
    )

    await user.click(screen.getByRole('button', { name: /Pending approvals/i }))
    const queue = await screen.findByRole('region', { name: 'Pending vendor registrations' })
    expect(within(queue).getByText('San Jose Fresh Mart')).toBeInTheDocument()
    expect(within(queue).getByText('pedro@freshmart.test')).toBeInTheDocument()
    expect(within(queue).getByText('DTI-2026-88412')).toBeInTheDocument()

    const thumb = queue.querySelector('img.vendor-reg-table-photo') as HTMLImageElement
    expect(thumb).toHaveAttribute('src', 'https://assets.example.test/vendor-registrations/fresh-mart.webp')
    fireEvent.error(thumb)
    expect(thumb).toHaveAttribute('src', '/stores/store.webp')

    await user.click(within(queue).getByRole('button', { name: 'Review registration for San Jose Fresh Mart' }))

    const modal = await screen.findByRole('dialog', { name: 'Review vendor registration' })
    expect(within(modal).getByText('10.745123, 121.941456')).toBeInTheDocument()

    await user.click(within(modal).getByRole('button', { name: /Approve & activate account/i }))

    expect(adminApi.approveVendorRegistration).toHaveBeenCalledWith(51, {
      mode: 'create_new',
    })
    expect(await screen.findByText('San Jose Fresh Mart approved and vendor account activated.')).toBeInTheDocument()
  })

  it('navigates to Vendor applications from the Add user dropdown menu and shows the queue', async () => {
    const user = userEvent.setup()
    render(
      <>
        <UserManagementPanel />
        <AdminToastHost />
      </>,
    )

    await user.click(screen.getByRole('button', { name: 'Add user' }))
    const appMenuItem = screen.getByRole('menuitem', { name: /Vendor applications/i })
    expect(appMenuItem).toBeInTheDocument()
    await user.click(appMenuItem)

    const queue = await screen.findByRole('region', { name: 'Pending vendor registrations' })
    expect(within(queue).getByText('San Jose Fresh Mart')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Managed user accounts' })).not.toBeInTheDocument()
  })

  it('returns a vendor registration with feedback and switches between Pending and Returned filters', async () => {
    vi.mocked(adminApi.rejectVendorRegistration).mockResolvedValue(
      pendingRegistration({ status: 'rejected', review_reason: 'Please upload a clearer photo of your storefront.' }),
    )
    const user = userEvent.setup()
    render(
      <>
        <UserManagementPanel />
        <AdminToastHost />
      </>,
    )

    await user.click(screen.getByRole('button', { name: /Pending approvals/i }))
    const queue = await screen.findByRole('region', { name: 'Pending vendor registrations' })
    await user.click(within(queue).getByRole('button', { name: 'Review registration for San Jose Fresh Mart' }))

    const modal = await screen.findByRole('dialog', { name: 'Review vendor registration' })
    await user.type(
      within(modal).getByLabelText(/Reason for returning registration/i),
      'Please upload a clearer photo of your storefront.',
    )
    await user.click(within(modal).getByRole('button', { name: /Return for correction/i }))

    expect(adminApi.rejectVendorRegistration).toHaveBeenCalledWith(
      51,
      'Please upload a clearer photo of your storefront.',
    )
    expect(
      await screen.findByText('Registration for San Jose Fresh Mart was returned with feedback.'),
    ).toBeInTheDocument()

    await user.click(within(queue).getByRole('button', { name: 'Returned' }))
    await waitFor(() => expect(adminApi.getVendorRegistrations).toHaveBeenCalledWith('rejected'))
  })

  it('reports queued and unavailable email delivery status in registration review toasts', async () => {
    vi.mocked(adminApi.approveVendorRegistration).mockResolvedValue({
      registration: pendingRegistration({ status: 'approved' }),
      store: store({ id: 55, store_name: 'San Jose Fresh Mart', vendor_user_id: 41 }),
      delivery_status: 'queued',
    })
    const user = userEvent.setup()
    render(
      <>
        <UserManagementPanel />
        <AdminToastHost />
      </>,
    )

    await user.click(screen.getByRole('button', { name: /Pending approvals/i }))
    const queue = await screen.findByRole('region', { name: 'Pending vendor registrations' })
    await user.click(within(queue).getByRole('button', { name: 'Review registration for San Jose Fresh Mart' }))

    const modal = await screen.findByRole('dialog', { name: 'Review vendor registration' })
    await user.click(within(modal).getByRole('button', { name: /Approve & activate account/i }))

    expect(
      await screen.findByText('San Jose Fresh Mart approved and vendor account activated. Notification email queued.'),
    ).toBeInTheDocument()

    vi.mocked(adminApi.rejectVendorRegistration).mockResolvedValue(
      Object.assign(
        pendingRegistration({ status: 'rejected', review_reason: 'Need clearer photo.' }),
        { delivery_status: 'unavailable' as const },
      ),
    )

    await user.click(within(queue).getByRole('button', { name: 'Review registration for San Jose Fresh Mart' }))
    const modal2 = await screen.findByRole('dialog', { name: 'Review vendor registration' })
    await user.type(within(modal2).getByLabelText(/Reason for returning registration/i), 'Need clearer photo.')
    await user.click(within(modal2).getByRole('button', { name: /Return for correction/i }))

    expect(
      await screen.findByText(
        'Registration for San Jose Fresh Mart was returned with feedback. Email could not be queued; the vendor can still sign in to view status.',
      ),
    ).toBeInTheDocument()
  })

  it('unlinks a vendor establishment after confirmation', async () => {
    vi.mocked(adminApi.unlinkStoreVendor).mockResolvedValue(store({ id: 4, store_name: 'Antique Market' }))
    const user = userEvent.setup()
    render(
      <>
        <UserManagementPanel />
        <AdminToastHost />
      </>,
    )

    await screen.findByText('Maria Vendor')
    await user.click(screen.getByRole('button', { name: 'Actions for Maria Vendor' }))
    await user.click(screen.getByRole('button', { name: 'Unlink Antique Market' }))
    await user.click(screen.getByRole('button', { name: 'Confirm unlink' }))

    expect(adminApi.unlinkStoreVendor).toHaveBeenCalledWith(4)
    expect(await screen.findByText('Antique Market was unlinked.')).toBeInTheDocument()
  })

  it('opens the dedicated officer page and creates a field officer with one-time PWA credential handoff', async () => {
    vi.mocked(adminApi.createFieldOfficer).mockResolvedValue({
      id: 22,
      name: 'Ana Officer',
      email: 'ana@dti.gov.ph',
      role: 'field_officer',
      is_active: true,
      created_at: '2026-08-24T08:00:00Z',
      stores: [],
    })
    const user = userEvent.setup()
    render(
      <>
        <UserManagementPanel />
        <AdminToastHost />
      </>,
    )

    await screen.findByText('Maria Vendor')
    await user.click(screen.getByRole('button', { name: 'Add user' }))
    await user.click(screen.getByRole('menuitem', { name: /Add field officer/i }))
    expect(screen.getByRole('heading', { name: 'Create field monitoring officer' })).toBeInTheDocument()

    await user.type(screen.getByLabelText('Full name'), 'Ana Officer')
    await user.type(screen.getByLabelText('DTI email address'), 'ana@dti.gov.ph')
    await user.type(screen.getByLabelText('Password'), 'permanent-password')
    await user.type(screen.getByLabelText('Confirm password'), 'permanent-password')
    await user.click(screen.getByRole('button', { name: 'Create field officer' }))

    expect(adminApi.createFieldOfficer).toHaveBeenCalledWith({
      name: 'Ana Officer',
      email: 'ana@dti.gov.ph',
      password: 'permanent-password',
      password_confirmation: 'permanent-password',
      is_active: true,
    })
    expect(await screen.findByRole('heading', { name: 'Field officer access is ready' })).toBeInTheDocument()
    expect(screen.getByText('ana@dti.gov.ph')).toBeInTheDocument()
    expect(screen.getByText('permanent-password')).toBeInTheDocument()
    expect(screen.getByText(/Admin-issued password/i)).toBeInTheDocument()
  })

  it('deactivates an account from its row actions', async () => {
    vi.mocked(adminApi.updateManagedUser).mockResolvedValue({ ...usersPage.records[0], is_active: false })
    const user = userEvent.setup()
    render(
      <>
        <UserManagementPanel />
        <AdminToastHost />
      </>,
    )

    await screen.findByText('Maria Vendor')
    await user.click(screen.getByRole('button', { name: 'Actions for Maria Vendor' }))
    await user.click(screen.getByRole('button', { name: 'Deactivate account' }))
    await user.click(screen.getByRole('button', { name: 'Confirm deactivation' }))

    expect(adminApi.updateManagedUser).toHaveBeenCalledWith(7, { is_active: false })
    const notice = await screen.findByText('Maria Vendor was deactivated.')
    expect(notice.closest('[data-sonner-toast]')).toBeInTheDocument()
  })

  it('shows a retryable error when vendor registrations fail to load', async () => {
    vi.mocked(adminApi.getVendorRegistrations)
      .mockRejectedValueOnce({ response: { status: 500, data: {} } })
      .mockResolvedValue([pendingRegistration()])
    const user = userEvent.setup()
    render(<UserManagementPanel />)

    await user.click(screen.getByRole('button', { name: /Pending approvals/i }))
    expect(await screen.findByText('Vendor registrations could not load.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry registrations' }))

    const section = await screen.findByRole('region', { name: 'Pending vendor registrations' })
    expect(within(section).getByText('San Jose Fresh Mart')).toBeInTheDocument()
    expect(screen.queryByText('Vendor registrations could not load.')).not.toBeInTheDocument()
  })

  it('does not show pending vendor registrations when filtering by Vendors', async () => {
    const user = userEvent.setup()
    render(<UserManagementPanel />)

    await user.click(screen.getByRole('button', { name: 'Vendors' }))

    expect(screen.queryByRole('region', { name: 'Pending vendor registrations' })).not.toBeInTheDocument()
    expect(await screen.findByRole('table', { name: 'Managed user accounts' })).toBeInTheDocument()
  })

  it('switches to Vendor applications tab and shows empty state when 0 registrations exist', async () => {
    vi.mocked(adminApi.getVendorRegistrations).mockResolvedValue([])
    vi.mocked(adminApi.getManagedUsers).mockResolvedValue({
      ...usersPage,
      counts: { ...usersPage.counts, pending_registrations: 0 },
    })
    const user = userEvent.setup()
    render(<UserManagementPanel />)

    await user.click(screen.getByRole('button', { name: 'Add user' }))
    await user.click(screen.getByRole('menuitem', { name: /Vendor applications/i }))

    const queue = await screen.findByRole('region', { name: 'Pending vendor registrations' })
    expect(within(queue).getByText('No pending vendor registrations')).toBeInTheDocument()
    expect(within(queue).getByText('New vendor account submissions from the Vendor Portal will appear here.')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Managed user accounts' })).not.toBeInTheDocument()
  })

  it('switches to Vendor applications view when clicking the Pending approvals KPI summary card', async () => {
    const user = userEvent.setup()
    render(<UserManagementPanel />)

    const pendingCard = await screen.findByRole('button', { name: /Pending approvals/i })
    await user.click(pendingCard)

    const queue = await screen.findByRole('region', { name: 'Pending vendor registrations' })
    expect(within(queue).getByText('San Jose Fresh Mart')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Managed user accounts' })).not.toBeInTheDocument()
  })

  it('contains Add field officer and Vendor applications in the Add user menu', async () => {
    const user = userEvent.setup()
    render(<UserManagementPanel />)

    await screen.findByText('Maria Vendor')
    await user.click(screen.getByRole('button', { name: 'Add user' }))

    expect(screen.getByRole('menuitem', { name: /Add field officer/i })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: /Vendor applications/i })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Register establishment & invite vendor/i })).not.toBeInTheDocument()
  })
})
