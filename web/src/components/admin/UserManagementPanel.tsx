import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  MailPlus,
  MapPin,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Store,
  UserRoundCheck,
  Users,
  X,
} from 'lucide-react'
import { adminApi } from '../../services/adminApi'
import type { VendorInvitationDeliveryStatus } from '../../services/adminApi'
import type {
  ManagedUserPage,
  ManagedUserRecord,
  ManagedUserRole,
  StoreRecord,
  VendorRegistrationRecord,
} from '../../types/admin'
import { adminToast } from '../../services/adminToast'
import { VendorInviteForm } from './VendorInviteForm'

// Fallback only (the Admin shell passes renderRegistration); lazy so leaflet stays out of this chunk.
const StoreOnboarding = lazy(() => import('../StoreOnboarding').then((module) => ({ default: module.StoreOnboarding })))

const STORE_PLACEHOLDER_IMAGE = '/stores/store.webp'

type ManagementView = 'list' | 'field-officer' | 'vendor'
type RoleFilter = 'all' | ManagedUserRole | 'applications'
type StatusFilter = 'all' | 'active' | 'inactive'
type RegistrationStatusFilter = 'pending' | 'rejected'

export type VendorRegistrationRenderer = (controls: { onBack: () => void; onCreated: (store: StoreRecord) => void }) => ReactNode

const emptyPage: ManagedUserPage = {
  records: [],
  pagination: { current_page: 1, last_page: 1, per_page: 10, total: 0, from: null, to: null },
  counts: { total: 0, field_officer: 0, vendor: 0, inactive: 0, pending_registrations: 0 },
}

const fieldPwaUrl = (import.meta.env.VITE_FIELD_PWA_URL as string | undefined)?.trim()
const vendorPwaUrl = (import.meta.env.VITE_VENDOR_PWA_URL as string | undefined)?.trim()

function errorMessage(error: unknown, fallback: string): string {
  const response = (error as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response
  const fieldError = response?.data?.errors && Object.values(response.data.errors).flat()[0]
  return fieldError || response?.data?.message || fallback
}

export function UserManagementPanel({ vendorRegistration }: { vendorRegistration?: VendorRegistrationRenderer }) {
  const initialView = new URLSearchParams(window.location.search).get('view')
  const [view, setView] = useState<ManagementView>(
    initialView === 'create-field-officer' ? 'field-officer' : initialView === 'register-vendor' ? 'vendor' : 'list',
  )
  const [showAddMenu, setShowAddMenu] = useState(false)
  const [showMobileAddMenu, setShowMobileAddMenu] = useState(false)
  const addMenuRef = useRef<HTMLDivElement>(null)
  const mobileMenuRef = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState(emptyPage)
  const [pageNumber, setPageNumber] = useState(1)
  const [perPage, setPerPage] = useState<10 | 25 | 50>(10)
  const [role, setRole] = useState<RoleFilter>('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openActions, setOpenActions] = useState<number | null>(null)
  const [editing, setEditing] = useState<ManagedUserRecord | null>(null)
  const [resetting, setResetting] = useState<ManagedUserRecord | null>(null)
  const [deactivating, setDeactivating] = useState<ManagedUserRecord | null>(null)
  const [unlinking, setUnlinking] = useState<{ account: ManagedUserRecord; store: { id: number; store_name: string } } | null>(null)
  const [handoff, setHandoff] = useState<{ account: ManagedUserRecord; temporaryPassword: string } | null>(null)
  const [vendorHandoff, setVendorHandoff] = useState<{
    storeName: string
    email: string
    invitationUrl: string
    deliveryStatus: VendorInvitationDeliveryStatus
  } | null>(null)

  const [registrationFilter, setRegistrationFilter] = useState<RegistrationStatusFilter>('pending')
  const [registrations, setRegistrations] = useState<VendorRegistrationRecord[]>([])
  const [registrationsError, setRegistrationsError] = useState('')
  const [reviewingRegistration, setReviewingRegistration] = useState<VendorRegistrationRecord | null>(null)

  const changeView = (next: ManagementView) => {
    setView(next)
    setOpenActions(null)
    setShowAddMenu(false)
    setShowMobileAddMenu(false)
    const url = new URL(window.location.href)
    if (next === 'field-officer') url.searchParams.set('view', 'create-field-officer')
    else if (next === 'vendor') url.searchParams.set('view', 'register-vendor')
    else url.searchParams.delete('view')
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
  }

  useEffect(() => {
    if (!showAddMenu && !showMobileAddMenu) return
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node
      if (addMenuRef.current && !addMenuRef.current.contains(target)) {
        setShowAddMenu(false)
      }
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(target)) {
        setShowMobileAddMenu(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowAddMenu(false)
        setShowMobileAddMenu(false)
      }
    }
    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [showAddMenu, showMobileAddMenu])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim())
      setPageNumber(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [search])

  const loadUsers = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const queryRole = role === 'applications' ? 'all' : role
      setPage(
        await adminApi.getManagedUsers({
          search: debouncedSearch || undefined,
          role: queryRole,
          status,
          page: pageNumber,
          per_page: perPage,
        }),
      )
    } catch (requestError) {
      setError(errorMessage(requestError, 'User accounts could not load. Try again.'))
    } finally {
      setLoading(false)
    }
  }, [debouncedSearch, role, status, pageNumber, perPage])

  const loadRegistrations = useCallback(async () => {
    try {
      const items = await adminApi.getVendorRegistrations(registrationFilter)
      setRegistrations(items ?? [])
      setRegistrationsError('')
    } catch (requestError) {
      setRegistrationsError(errorMessage(requestError, 'Vendor registrations could not load.'))
    }
  }, [registrationFilter])

  useEffect(() => { void loadUsers() }, [loadUsers])
  useEffect(() => { if (view === 'list') void loadRegistrations() }, [view, loadRegistrations])

  if (view === 'vendor') {
    return (
      <VendorOnboarding
        renderRegistration={vendorRegistration}
        onBack={() => changeView('list')}
        onInvited={(store, email, invitationUrl, deliveryStatus) => {
          setVendorHandoff({ storeName: store.store_name, email, invitationUrl, deliveryStatus })
          changeView('list')
        }}
      />
    )
  }

  if (view === 'field-officer') {
    return (
      <CreateFieldOfficer
        onBack={() => changeView('list')}
        onCreated={(account, temporaryPassword) => {
          setHandoff({ account, temporaryPassword })
          setRole('all')
          setStatus('all')
          setPageNumber(1)
          changeView('list')
          void loadUsers()
        }}
      />
    )
  }

  const pendingRegistrationsCount =
    page.counts.pending_registrations ?? (registrationFilter === 'pending' ? registrations.length : 0)

  const roleTabs: Array<{ value: RoleFilter; label: string; count?: number }> = [
    { value: 'all', label: 'All users' },
    { value: 'field_officer', label: 'DTI Field Monitoring' },
    { value: 'vendor', label: 'Vendors' },
    // Transferred to the "+ Add user" menu past "Register establishment":
    // { value: 'applications', label: 'Vendor applications', count: pendingRegistrationsCount },
  ]

  const isApplicationsTab = role === 'applications'

  const showRegistrationQueue = isApplicationsTab

  return (
    <div className="user-management-workspace">
      <section className="user-account-summary" aria-label="User account summary">
        <AccountCount
          label="Field officers"
          value={page.counts.field_officer}
          icon={<ShieldCheck size={19} />}
          active={role === 'field_officer'}
          onClick={() => {
            setRole('field_officer')
            setStatus('all')
            setPageNumber(1)
          }}
        />
        <AccountCount
          label="Vendors"
          value={page.counts.vendor}
          icon={<Store size={19} />}
          active={role === 'vendor'}
          onClick={() => {
            setRole('vendor')
            setStatus('all')
            setPageNumber(1)
          }}
        />
        <AccountCount
          label="Pending approvals"
          value={pendingRegistrationsCount}
          icon={<Clock size={19} />}
          active={role === 'applications'}
          onClick={() => {
            setRole('applications')
            setRegistrationFilter('pending')
          }}
        />
        <AccountCount
          label="Inactive"
          value={page.counts.inactive}
          icon={<UserRoundCheck size={19} />}
          active={status === 'inactive'}
          onClick={() => {
            setStatus('inactive')
            if (role === 'applications') setRole('all')
            setPageNumber(1)
          }}
        />
      </section>

      <section className="user-management-command" aria-label="User management controls">
        <div className="admin-search-field">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search user accounts"
            placeholder="Search name, email, or establishment"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="admin-view-tabs user-role-tabs" aria-label="Filter users by account type">
          {roleTabs.map((tab) => (
            <button
              key={tab.value}
              type="button"
              className={role === tab.value ? 'active' : ''}
              onClick={() => {
                setRole(tab.value)
                setPageNumber(1)
              }}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span className="user-tab-badge" aria-label={`${tab.count} pending`}>
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="user-status-filter">
          <select
            aria-label="Filter users by status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as StatusFilter)
              setPageNumber(1)
            }}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        <div className="user-add-wrapper" ref={addMenuRef}>
          <button
            type="button"
            className="admin-button primary user-add-desktop user-add-button"
            onClick={() => setShowAddMenu((current) => !current)}
            aria-expanded={showAddMenu}
            aria-haspopup="menu"
          >
            <Plus size={17} aria-hidden="true" />
            <span>Add user</span>
            <ChevronDown size={15} className={`user-add-chevron ${showAddMenu ? 'open' : ''}`} aria-hidden="true" />
          </button>
          {showAddMenu && (
            <div className="user-add-dropdown" role="menu">
              <button
                type="button"
                className="user-add-dropdown-item"
                role="menuitem"
                onClick={() => changeView('field-officer')}
              >
                <div className="user-add-dropdown-icon officer">
                  <ShieldCheck size={19} />
                </div>
                <div className="user-add-dropdown-text">
                  <strong>Add field officer</strong>
                  <small>DTI monitoring staff with mobile offline access</small>
                </div>
                <ChevronRight size={16} className="user-add-dropdown-arrow" />
              </button>
              {/* Register establishment & invite vendor - hidden per user request
              <div className="user-add-dropdown-divider" />
              <button
                type="button"
                className="user-add-dropdown-item"
                role="menuitem"
                onClick={() => changeView('vendor')}
              >
                <div className="user-add-dropdown-icon vendor">
                  <Store size={19} />
                </div>
                <div className="user-add-dropdown-text">
                  <strong>Register establishment &amp; invite vendor</strong>
                  <small>Map GIS pin, establishment details, and send vendor portal invitation</small>
                </div>
                <ChevronRight size={16} className="user-add-dropdown-arrow" />
              </button>
              */}
              <div className="user-add-dropdown-divider" />
              <button
                type="button"
                className="user-add-dropdown-item"
                role="menuitem"
                onClick={() => {
                  setRole('applications')
                  setRegistrationFilter('pending')
                  setShowAddMenu(false)
                }}
              >
                <div className="user-add-dropdown-icon applications">
                  <ClipboardCheck size={19} />
                </div>
                <div className="user-add-dropdown-text">
                  <strong>Vendor applications</strong>
                  <small>Review self-registered store applications</small>
                </div>
                <div className="user-add-dropdown-end">
                  {pendingRegistrationsCount > 0 && (
                    <span className="user-tab-badge" aria-label={`${pendingRegistrationsCount} pending`}>
                      {pendingRegistrationsCount}
                    </span>
                  )}
                  <ChevronRight size={16} className="user-add-dropdown-arrow" />
                </div>
              </button>
            </div>
          )}
        </div>
      </section>

      {error && (
        <div className="admin-feedback error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => void loadUsers()}>
            Retry
          </button>
        </div>
      )}
      {isApplicationsTab && registrationsError && (
        <div className="admin-feedback error" role="alert">
          <span>{registrationsError}</span>
          <button type="button" onClick={() => void loadRegistrations()}>
            Retry registrations
          </button>
        </div>
      )}

      {showRegistrationQueue && (
        <PendingVendorRegistrations
          registrations={registrations}
          statusFilter={registrationFilter}
          pendingCount={pendingRegistrationsCount}
          onStatusFilterChange={setRegistrationFilter}
          onReview={(registration) => setReviewingRegistration(registration)}
        />
      )}

      {!isApplicationsTab && (
        <section className="admin-table-card user-table-card">
          <div className="admin-table-wrap">
            <table className="admin-data-table user-management-table">
              <caption className="sr-only">Managed user accounts</caption>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Account type</th>
                  <th>Assignment</th>
                <th>Status</th>
                <th>Date added</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {loading
                ? Array.from({ length: 5 }, (_, index) => (
                    <tr className="admin-skeleton-row" key={index}>
                      <td colSpan={6}>
                        <span />
                      </td>
                    </tr>
                  ))
                : page.records.map((account) => (
                    <tr key={account.id}>
                      <td data-label="User">
                        <div className="user-identity-cell">
                          <span className="user-initials" aria-hidden="true">
                            {account.name
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((part) => part[0])
                              .join('')
                              .toUpperCase()}
                          </span>
                          <span>
                            <strong>{account.name}</strong>
                            <small>{account.email}</small>
                          </span>
                        </div>
                      </td>
                      <td data-label="Account type">
                        <span className={`user-role-badge ${account.role}`}>
                          {account.role === 'field_officer' ? 'DTI Field Monitoring' : 'Vendor'}
                        </span>
                      </td>
                      <td data-label="Assignment">
                        <strong>
                          {account.role === 'field_officer'
                            ? 'Field Monitoring'
                            : account.stores.map((store) => store.store_name).join(', ') || 'No linked establishment'}
                        </strong>
                        <small>
                          {account.role === 'field_officer'
                            ? 'Mobile regulatory access'
                            : `${account.stores.length} linked establishment${account.stores.length === 1 ? '' : 's'}`}
                        </small>
                      </td>
                      <td data-label="Status">
                        <span className={`admin-status-badge ${account.is_active ? 'current' : 'history'}`}>
                          {account.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td data-label="Date added">
                        {new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium' }).format(new Date(account.created_at))}
                      </td>
                      <td data-label="Actions" className="user-actions-cell">
                        <button
                          type="button"
                          className="admin-icon-button"
                          aria-label={`Actions for ${account.name}`}
                          onClick={() => setOpenActions(openActions === account.id ? null : account.id)}
                        >
                          <MoreHorizontal size={18} />
                        </button>
                        {openActions === account.id && (
                          <div className="user-row-menu">
                            <button
                              type="button"
                              onClick={() => {
                                setEditing(account)
                                setOpenActions(null)
                              }}
                            >
                              Edit account
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetting(account)
                                setOpenActions(null)
                              }}
                            >
                              Set new password
                            </button>
                            {account.role === 'vendor' &&
                              account.stores.map((store) => (
                                <button
                                  type="button"
                                  key={store.id}
                                  onClick={() => {
                                    setUnlinking({ account, store })
                                    setOpenActions(null)
                                  }}
                                >
                                  Unlink {store.store_name}
                                </button>
                              ))}
                            <button
                              type="button"
                              onClick={() => {
                                if (account.is_active) setDeactivating(account)
                                else void toggleAccount(account)
                                setOpenActions(null)
                              }}
                            >
                              {account.is_active ? 'Deactivate account' : 'Reactivate account'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
          {!loading && page.records.length === 0 && (
            <div className="admin-empty-state">
              <Users size={28} />
              <strong>No matching users</strong>
              <span>Adjust the search or filters, or add the first account.</span>
            </div>
          )}
        </div>
        <Pagination
          page={page}
          perPage={perPage}
          onPerPage={(value) => {
            setPerPage(value)
            setPageNumber(1)
          }}
          onPage={setPageNumber}
        />
      </section>
      )}

      <div className="user-add-fab-wrap" ref={mobileMenuRef}>
        {showMobileAddMenu && (
          <div className="user-add-dropdown user-add-fab-dropdown" role="menu">
            <button
              type="button"
              className="user-add-dropdown-item"
              role="menuitem"
              onClick={() => {
                setShowMobileAddMenu(false)
                changeView('field-officer')
              }}
            >
              <div className="user-add-dropdown-icon officer">
                <ShieldCheck size={18} />
              </div>
              <div className="user-add-dropdown-text">
                <strong>Add field officer</strong>
                <small>Mobile monitoring access</small>
              </div>
            </button>
            {/* Register establishment & invite vendor - hidden per user request
            <div className="user-add-dropdown-divider" />
            <button
              type="button"
              className="user-add-dropdown-item"
              role="menuitem"
              onClick={() => {
                setShowMobileAddMenu(false)
                changeView('vendor')
              }}
            >
              <div className="user-add-dropdown-icon vendor">
                <Store size={18} />
              </div>
              <div className="user-add-dropdown-text">
                <strong>Register establishment &amp; invite vendor</strong>
                <small>GIS pin and vendor portal invitation</small>
              </div>
            </button>
            */}
            <div className="user-add-dropdown-divider" />
            <button
              type="button"
              className="user-add-dropdown-item"
              role="menuitem"
              onClick={() => {
                setShowMobileAddMenu(false)
                setRole('applications')
                setRegistrationFilter('pending')
              }}
            >
              <div className="user-add-dropdown-icon applications">
                <ClipboardCheck size={18} />
              </div>
              <div className="user-add-dropdown-text">
                <strong>Vendor applications</strong>
                <small>Review self-registered store applications</small>
              </div>
              <div className="user-add-dropdown-end">
                {pendingRegistrationsCount > 0 && (
                  <span className="user-tab-badge" aria-label={`${pendingRegistrationsCount} pending`}>
                    {pendingRegistrationsCount}
                  </span>
                )}
                <ChevronRight size={16} className="user-add-dropdown-arrow" />
              </div>
            </button>
          </div>
        )}
        <button
          type="button"
          className="user-add-fab"
          aria-label="Add user (mobile)"
          aria-expanded={showMobileAddMenu}
          onClick={() => setShowMobileAddMenu((current) => !current)}
        >
          <Plus size={24} />
        </button>
      </div>

      {editing && (
        <EditUserDialog
          account={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            adminToast.success('Account details updated.', { id: 'managed-user-updated' })
            void loadUsers()
          }}
        />
      )}
      {resetting && (
        <PasswordDialog
          account={resetting}
          onClose={() => setResetting(null)}
          onSaved={() => {
            setResetting(null)
            adminToast.success('Password updated and active sessions revoked.', { id: 'managed-user-password' })
          }}
        />
      )}
      {deactivating && (
        <ConfirmDialog
          title="Deactivate account?"
          message={`${deactivating.name} will be signed out and unable to log in until reactivated.`}
          confirmLabel="Confirm deactivation"
          onClose={() => setDeactivating(null)}
          onConfirm={async () => {
            await toggleAccount(deactivating)
            setDeactivating(null)
          }}
        />
      )}
      {unlinking && (
        <ConfirmDialog
          title="Unlink establishment?"
          message={`${unlinking.account.name} will lose Vendor Portal access to ${unlinking.store.store_name} and its notices.`}
          confirmLabel="Confirm unlink"
          onClose={() => setUnlinking(null)}
          onConfirm={async () => {
            await unlinkStore(unlinking.store)
            setUnlinking(null)
          }}
        />
      )}
      {handoff && (
        <FieldOfficerHandoff
          account={handoff.account}
          temporaryPassword={handoff.temporaryPassword}
          onClose={() => setHandoff(null)}
        />
      )}
      {vendorHandoff && (
        <VendorInvitationHandoff
          storeName={vendorHandoff.storeName}
          email={vendorHandoff.email}
          invitationUrl={vendorHandoff.invitationUrl}
          deliveryStatus={vendorHandoff.deliveryStatus}
          onClose={() => setVendorHandoff(null)}
        />
      )}
      {reviewingRegistration && (
        <VendorRegistrationReviewModal
          registration={reviewingRegistration}
          onClose={() => setReviewingRegistration(null)}
          onReviewed={async () => {
            setReviewingRegistration(null)
            await Promise.all([loadUsers(), loadRegistrations()])
          }}
        />
      )}
    </div>
  )

  async function toggleAccount(account: ManagedUserRecord) {
    try {
      await adminApi.updateManagedUser(account.id, { is_active: !account.is_active })
      adminToast.success(account.is_active ? `${account.name} was deactivated.` : `${account.name} was reactivated.`, {
        id: `managed-user-status-${account.id}`,
      })
      await loadUsers()
    } catch (requestError) {
      adminToast.error(
        errorMessage(requestError, 'The account status could not be changed. Confirm your Admin password and try again.'),
        { id: `managed-user-status-error-${account.id}` },
      )
    }
  }

  async function unlinkStore(store: { id: number; store_name: string }) {
    try {
      await adminApi.unlinkStoreVendor(store.id)
      adminToast.success(`${store.store_name} was unlinked.`, { id: `store-unlinked-${store.id}` })
      await Promise.all([loadUsers(), loadRegistrations()])
    } catch (requestError) {
      adminToast.error(
        errorMessage(requestError, 'The establishment could not be unlinked. Confirm your Admin password and try again.'),
        { id: `store-unlink-error-${store.id}` },
      )
    }
  }
}

function PendingVendorRegistrations({
  registrations,
  statusFilter,
  pendingCount,
  onStatusFilterChange,
  onReview,
}: {
  registrations: VendorRegistrationRecord[]
  statusFilter: RegistrationStatusFilter
  pendingCount: number
  onStatusFilterChange: (next: RegistrationStatusFilter) => void
  onReview: (registration: VendorRegistrationRecord) => void
}) {
  const formatter = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' })

  return (
    <section
      className="admin-table-card vendor-invitations-card vendor-registrations-card"
      aria-labelledby="pending-vendor-registrations-title"
    >
      <header className="vendor-invitations-header vendor-registrations-header">
        <div>
          <h3 id="pending-vendor-registrations-title">Pending vendor registrations</h3>
          <small>
            Vendors submit their establishment details and storefront photo on the Vendor Portal. Review and approve to
            activate their account.
          </small>
        </div>
        <div className="admin-view-tabs vendor-registration-tabs" role="group" aria-label="Filter vendor registrations">
          <button
            type="button"
            className={statusFilter === 'pending' ? 'active' : ''}
            onClick={() => onStatusFilterChange('pending')}
          >
            Pending review ({pendingCount})
          </button>
          <button
            type="button"
            className={statusFilter === 'rejected' ? 'active' : ''}
            onClick={() => onStatusFilterChange('rejected')}
          >
            Returned
          </button>
        </div>
      </header>
      <div className="admin-table-wrap">
        {registrations.length === 0 ? (
          <div className="admin-empty-state vendor-registrations-empty">
            <Store size={24} />
            <strong>
              {statusFilter === 'pending' ? 'No pending vendor registrations' : 'No returned vendor registrations'}
            </strong>
            <span>
              {statusFilter === 'pending'
                ? 'New vendor account submissions from the Vendor Portal will appear here.'
                : 'Registrations returned for correction will appear here until resubmitted.'}
            </span>
          </div>
        ) : (
          <table className="admin-data-table vendor-reg-table">
            <thead>
              <tr>
                <th className="vendor-reg-photo-col">
                  <span className="sr-only">Storefront photo</span>
                </th>
                <th>Establishment</th>
                <th>Owner &amp; Account</th>
                <th>DTI / SEC Reg. No.</th>
                <th>Submitted</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {registrations.map((registration) => (
                <tr key={registration.id}>
                  <td className="vendor-reg-photo-cell">
                    <div className="vendor-reg-table-photo-frame">
                      <img
                        className="vendor-reg-table-photo"
                        src={registration.image_path || STORE_PLACEHOLDER_IMAGE}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                          if (event.currentTarget.getAttribute('src') !== STORE_PLACEHOLDER_IMAGE) {
                            event.currentTarget.src = STORE_PLACEHOLDER_IMAGE
                          }
                        }}
                      />
                    </div>
                  </td>
                  <td data-label="Establishment">
                    <div className="vendor-reg-establishment-cell">
                      <strong>{registration.store_name}</strong>
                      <small>{registration.address}</small>
                    </div>
                  </td>
                  <td data-label="Owner & Account">
                    <div className="vendor-reg-owner-cell">
                      <strong>{registration.owner_name}</strong>
                      <small>{registration.user?.email ?? '—'}</small>
                    </div>
                  </td>
                  <td data-label="DTI / SEC Reg. No.">
                    <code className="vendor-reg-dti-code">{registration.dti_sec_number}</code>
                  </td>
                  <td data-label="Submitted">
                    <div className="vendor-reg-submitted-cell">
                      <span>
                        {registration.submitted_at ? formatter.format(new Date(registration.submitted_at)) : '—'}
                      </span>
                      <span
                        className={`admin-status-badge ${registration.status === 'rejected' ? 'history' : 'current'}`}
                      >
                        {registration.status === 'rejected' ? 'Returned' : 'Pending review'}
                      </span>
                    </div>
                  </td>
                  <td data-label="Actions" className="vendor-invitation-actions">
                    <button
                      type="button"
                      className="admin-button primary"
                      onClick={() => onReview(registration)}
                      aria-label={`Review registration for ${registration.store_name}`}
                    >
                      Review
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}

function emailDeliverySuffix(deliveryStatus?: 'queued' | 'unavailable'): string {
  if (deliveryStatus === 'queued') return ' Notification email queued.'
  if (deliveryStatus === 'unavailable') return ' Email could not be queued; the vendor can still sign in to view status.'
  return ''
}

function VendorRegistrationReviewModal({
  registration,
  onClose,
  onReviewed,
}: {
  registration: VendorRegistrationRecord
  onClose: () => void
  onReviewed: () => Promise<void>
}) {
  const [rejectReason, setRejectReason] = useState(registration.review_reason ?? '')
  const [submittingAction, setSubmittingAction] = useState<'approve' | 'reject' | null>(null)
  const [error, setError] = useState('')

  const handleApprove = async () => {
    setSubmittingAction('approve')
    setError('')
    try {
      const result = await adminApi.approveVendorRegistration(registration.id, {
        mode: 'create_new',
      })
      const storeName = result?.store?.store_name ?? registration.store_name
      adminToast.success(`${storeName} approved and vendor account activated.${emailDeliverySuffix(result?.delivery_status)}`, {
        id: `vendor-registration-approved-${registration.id}`,
      })
      await onReviewed()
    } catch (requestError) {
      setError(errorMessage(requestError, 'The vendor registration could not be approved.'))
    } finally {
      setSubmittingAction(null)
    }
  }

  const handleReject = async () => {
    const trimmed = rejectReason.trim()
    if (!trimmed) {
      setError('Provide a reason or feedback before returning this registration.')
      return
    }
    setSubmittingAction('reject')
    setError('')
    try {
      const rejected = await adminApi.rejectVendorRegistration(registration.id, trimmed)
      adminToast.success(`Registration for ${registration.store_name} was returned with feedback.${emailDeliverySuffix(rejected?.delivery_status)}`, {
        id: `vendor-registration-rejected-${registration.id}`,
      })
      await onReviewed()
    } catch (requestError) {
      setError(errorMessage(requestError, 'The vendor registration could not be returned.'))
    } finally {
      setSubmittingAction(null)
    }
  }

  const mapUrl = `https://www.openstreetmap.org/?mlat=${registration.latitude}&mlon=${registration.longitude}#map=18/${registration.latitude}/${registration.longitude}`

  return (
    <div className="admin-modal-backdrop">
      <section
        className="admin-modal vendor-registration-review-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="vendor-registration-review-title"
      >
        <header className="vendor-review-modal-header">
          <div>
            <h2 id="vendor-registration-review-title">Review vendor registration</h2>
            <p>Verify the submitted establishment details, storefront photo, and GIS coordinates before activating.</p>
          </div>
          <button type="button" className="admin-icon-button" aria-label="Close registration review" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <div className="vendor-review-modal-body">
          <div className="vendor-review-summary-grid">
            <div className="vendor-review-photo-frame">
              <a
                href={registration.image_path || STORE_PLACEHOLDER_IMAGE}
                target="_blank"
                rel="noreferrer"
                className="vendor-review-photo-link"
                title="Open full photo in new tab"
              >
                <img
                  src={registration.image_path || STORE_PLACEHOLDER_IMAGE}
                  alt={`Storefront of ${registration.store_name}`}
                  onError={(event) => {
                    if (event.currentTarget.getAttribute('src') !== STORE_PLACEHOLDER_IMAGE) {
                      event.currentTarget.src = STORE_PLACEHOLDER_IMAGE
                    }
                  }}
                />
                <span className="vendor-review-photo-badge">
                  <ExternalLink size={12} aria-hidden="true" />
                  <span>View full photo</span>
                </span>
              </a>
            </div>

            <dl className="vendor-review-details-list">
              <div>
                <dt>Store / Business Name</dt>
                <dd>
                  <strong>{registration.store_name}</strong>
                </dd>
              </div>
              <div>
                <dt>Registered Proprietor / Owner</dt>
                <dd>{registration.owner_name}</dd>
              </div>
              <div>
                <dt>DTI / SEC Registration No.</dt>
                <dd>
                  <code>{registration.dti_sec_number}</code>
                </dd>
              </div>
              <div>
                <dt>Applicant Account</dt>
                <dd>
                  {registration.user?.name ?? registration.owner_name} ({registration.user?.email ?? '—'})
                </dd>
              </div>
              <div className="vendor-review-full-span">
                <dt>Complete Business Address</dt>
                <dd>{registration.address}</dd>
              </div>
              <div className="vendor-review-full-span">
                <dt>Pinned GIS Coordinates</dt>
                <dd className="vendor-review-coords-row">
                  <span>
                    <MapPin size={14} aria-hidden="true" />
                    {Number(registration.latitude).toFixed(6)}, {Number(registration.longitude).toFixed(6)}
                  </span>
                  <a href={mapUrl} target="_blank" rel="noreferrer" className="vendor-review-map-link">
                    Open on Map <ExternalLink size={13} />
                  </a>
                </dd>
              </div>
            </dl>
          </div>

          <div className="vendor-review-feedback-box">
            <label htmlFor="vendor-registration-reject-reason">
              Reason for returning registration (required only when returning for correction)
            </label>
            <textarea
              id="vendor-registration-reject-reason"
              rows={2}
              placeholder="e.g. Storefront photo is blurry or DTI certificate number does not match..."
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value)}
            />
          </div>

          {error && (
            <p role="alert" className="admin-feedback error">
              {error}
            </p>
          )}
        </div>

        <footer className="vendor-review-modal-footer">
          <button type="button" className="admin-button secondary" onClick={onClose} disabled={submittingAction !== null}>
            Cancel
          </button>
          <div className="vendor-review-modal-actions">
            <button
              type="button"
              className="admin-button danger"
              disabled={submittingAction !== null}
              onClick={() => void handleReject()}
            >
              <RotateCcw size={15} />
              <span>{submittingAction === 'reject' ? 'Returning…' : 'Return for correction'}</span>
            </button>
            <button
              type="button"
              className="admin-button primary"
              disabled={submittingAction !== null}
              onClick={() => void handleApprove()}
            >
              <CheckCircle2 size={16} />
              <span>{submittingAction === 'approve' ? 'Approving…' : 'Approve & activate account'}</span>
            </button>
          </div>
        </footer>
      </section>
    </div>
  )
}

function AccountCount({
  label,
  value,
  icon,
  onClick,
  active,
}: {
  label: string
  value: number
  icon: ReactNode
  onClick?: () => void
  active?: boolean
}) {
  return (
    <div
      className={`user-account-count ${active ? 'active' : ''} ${onClick ? 'interactive' : ''}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onClick()
              }
            }
          : undefined
      }
    >
      <span className="user-account-count-icon">{icon}</span>
      <span>
        <strong>{value}</strong>
        <small>{label}</small>
      </span>
    </div>
  )
}

function CreateFieldOfficer({
  onBack,
  onCreated,
}: {
  onBack: () => void
  onCreated: (account: ManagedUserRecord, temporaryPassword: string) => void
}) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [visible, setVisible] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (password.length < 12 || password !== confirmation) {
      setError(
        password.length < 12 ? 'Password must contain at least 12 characters.' : 'Password confirmation does not match.',
      )
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const created = await adminApi.createFieldOfficer({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        password_confirmation: confirmation,
        is_active: true,
      })
      onCreated(created, password)
    } catch (requestError) {
      setError(errorMessage(requestError, 'The field officer account could not be created.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="field-officer-create-page">
      <header className="admin-form-header-bar">
        <button
          type="button"
          className="admin-header-back-button"
          aria-label="Back to User Management"
          title="Back to User Management"
          onClick={onBack}
        >
          <ArrowLeft size={18} strokeWidth={2.5} aria-hidden="true" />
        </button>
        <h2 className="admin-form-page-title">Create field monitoring officer</h2>
      </header>

      <form className="field-officer-create-card" onSubmit={submit}>
        <div className="field-officer-card-body">
          {/* Left Column: Identity */}
          <div className="field-officer-section">
            <div className="field-officer-section-header">
              <div className="field-section-icon">
                <Users size={22} />
              </div>
              <div>
                <h3>Officer identity</h3>
                <p>Official profile details and authorized DTI email address</p>
              </div>
            </div>
            <div className="field-officer-fields">
              <div className="admin-field-group">
                <label htmlFor="field-officer-fullname" className="required-field">
                  Full name
                </label>
                <input
                  id="field-officer-fullname"
                  required
                  autoFocus
                  autoComplete="name"
                  placeholder="e.g. Juan Dela Cruz"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              <div className="admin-field-group">
                <label htmlFor="field-officer-email" className="required-field">
                  DTI email address
                </label>
                <input
                  id="field-officer-email"
                  required
                  type="email"
                  autoComplete="email"
                  placeholder="e.g. officer@dti.gov.ph"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
                <small className="field-helper-text">Official government-issued @dti.gov.ph address.</small>
              </div>
            </div>
          </div>

          {/* Right Column: Credentials */}
          <div className="field-officer-section">
            <div className="field-officer-section-header">
              <div className="field-section-icon">
                <KeyRound size={22} />
              </div>
              <div>
                <h3>Admin-issued login credentials</h3>
                <p>Final account password for the first online sign-in</p>
              </div>
            </div>
            <div className="field-officer-fields">
              <div className="admin-field-group">
                <label htmlFor="field-officer-password" className="required-field">
                  Password
                </label>
                <span className="password-field">
                  <input
                    id="field-officer-password"
                    required
                    type={visible ? 'text' : 'password'}
                    minLength={12}
                    autoComplete="new-password"
                    placeholder="••••••••••••"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={visible ? 'Hide password' : 'Show password'}
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </span>
                <small className="field-helper-text">At least 12 characters. Replaced upon first sign-in.</small>
              </div>
              <div className="admin-field-group">
                <label htmlFor="field-officer-confirm" className="required-field">
                  Confirm password
                </label>
                <span className="password-field">
                  <input
                    id="field-officer-confirm"
                    required
                    type={visible ? 'text' : 'password'}
                    minLength={12}
                    autoComplete="new-password"
                    placeholder="••••••••••••"
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={visible ? 'Hide confirm password' : 'Show confirm password'}
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </span>
                <small className="field-helper-text">Must match the password entered above.</small>
              </div>
            </div>
          </div>
        </div>

        {error && (
          <p className="admin-feedback error" role="alert">
            {error}
          </p>
        )}

        <footer className="field-officer-card-footer">
          <div className="field-officer-card-notice">
            <ShieldCheck size={18} />
            <span>Account activates immediately with full cryptographic offline vault access.</span>
          </div>
          <div className="field-officer-card-actions">
            <button type="button" className="admin-button secondary" onClick={onBack}>
              Cancel
            </button>
            <button type="submit" className="admin-button primary" disabled={submitting}>
              {submitting ? 'Creating account…' : 'Create field officer'}
            </button>
          </div>
        </footer>
      </form>
    </div>
  )
}

function FieldOfficerHandoff({
  account,
  temporaryPassword,
  onClose,
}: {
  account: ManagedUserRecord
  temporaryPassword: string
  onClose: () => void
}) {
  const copy = (value: string) => void navigator.clipboard?.writeText(value)
  return (
    <div className="admin-modal-backdrop">
      <section
        className="admin-modal field-officer-handoff"
        role="dialog"
        aria-modal="true"
        aria-labelledby="field-officer-handoff-title"
      >
        <header>
          <div>
            <h2 id="field-officer-handoff-title">Field officer access is ready</h2>
            <p>Copy these details now. This password is not stored for later display.</p>
          </div>
          <button type="button" className="admin-icon-button" aria-label="Close access handoff" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="handoff-person">
          <ShieldCheck size={20} />
          <span>
            <strong>{account.name}</strong>
            <small>Active Field Monitoring account</small>
          </span>
        </div>
        <dl>
          <div>
            <dt>Email</dt>
            <dd>
              <span>{account.email}</span>
              <button type="button" aria-label="Copy officer email" onClick={() => copy(account.email)}>
                <Copy size={16} />
                Copy
              </button>
            </dd>
          </div>
          <div>
            <dt>Admin-issued password</dt>
            <dd>
              <code>{temporaryPassword}</code>
              <button type="button" aria-label="Copy Admin-issued password" onClick={() => copy(temporaryPassword)}>
                <Copy size={16} />
                Copy
              </button>
            </dd>
          </div>
          {fieldPwaUrl && (
            <div>
              <dt>Application</dt>
              <dd>
                <span>{fieldPwaUrl}</span>
                <button type="button" aria-label="Copy Field Monitoring PWA link" onClick={() => copy(fieldPwaUrl)}>
                  <Copy size={16} />
                  Copy
                </button>
              </dd>
            </div>
          )}
        </dl>
        <div className="handoff-warning">
          <KeyRound size={18} />
          <span>
            <strong>First sign-in must be online</strong>
            <small>
              This password remains the officer's account credential. After sign-in, the officer creates a four-digit
              device PIN and may enable biometric unlock.
            </small>
          </span>
        </div>
        {!fieldPwaUrl && (
          <p role="alert">
            Field Monitoring PWA address is not configured. Add VITE_FIELD_PWA_URL before sharing an application link.
          </p>
        )}
        <footer>
          <button type="button" className="admin-button secondary" onClick={onClose}>
            Done
          </button>
          {fieldPwaUrl && (
            <a className="admin-button primary" href={fieldPwaUrl} target="_blank" rel="noreferrer">
              Open Field Monitoring PWA
              <ExternalLink size={16} />
            </a>
          )}
        </footer>
      </section>
    </div>
  )
}

function VendorOnboarding({
  renderRegistration,
  onBack,
  onInvited,
}: {
  renderRegistration?: VendorRegistrationRenderer
  onBack: () => void
  onInvited: (store: StoreRecord, email: string, invitationUrl: string, deliveryStatus: VendorInvitationDeliveryStatus) => void
}) {
  const [registering, setRegistering] = useState(false)
  const [stores, setStores] = useState<StoreRecord[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<StoreRecord | null>(null)

  useEffect(() => {
    adminApi
      .getStores()
      .then((loaded) =>
        setStores((current) => (current ? [...current, ...loaded.filter((s) => !current.some((c) => c.id === s.id))] : loaded)),
      )
      .catch((requestError) => setLoadError(errorMessage(requestError, 'Establishments could not load. Try again.')))
  }, [])

  const unlinked = useMemo(() => {
    const term = query.trim().toLowerCase()
    return (stores ?? [])
      .filter((store) => !store.vendor_user_id)
      .filter((store) => !term || store.store_name.toLowerCase().includes(term) || store.address.toLowerCase().includes(term))
      .slice(0, 50)
  }, [stores, query])

  if (registering) {
    const controls = {
      onBack: () => setRegistering(false),
      onCreated: (store: StoreRecord) => {
        setStores((current) => [store, ...(current ?? [])])
        setQuery('')
        setSelected(store)
        setRegistering(false)
      },
    }
    return (
      <div className="user-management-workspace">
        {renderRegistration ? (
          renderRegistration(controls)
        ) : (
          <Suspense fallback={<div className="admin-loading-state">Loading registration map…</div>}>
            <StoreOnboarding onBack={controls.onBack} onCreated={controls.onCreated} />
          </Suspense>
        )}
      </div>
    )
  }

  return (
    <div className="user-management-workspace vendor-onboarding">
      <header className="admin-form-header-bar">
        <button
          type="button"
          className="admin-header-back-button"
          aria-label="Back to User Management"
          title="Back to User Management"
          onClick={onBack}
        >
          <ArrowLeft size={18} strokeWidth={2.5} aria-hidden="true" />
        </button>
        <h2 className="admin-form-page-title">Register establishment &amp; invite vendor</h2>
      </header>

      <section className="field-officer-create-card vendor-onboarding-card">
        <div className="field-officer-card-body">
          <div className="field-officer-section">
            <div className="field-officer-section-header">
              <div className="field-section-icon">
                <Store size={22} />
              </div>
              <div>
                <h3>1. Establishment</h3>
                <p>Select an unlinked establishment or map a new pin to onboard a store.</p>
              </div>
            </div>
            <div className="field-officer-fields">
              <div className="admin-search-field">
                <Search size={17} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search establishments"
                  placeholder="Search establishment name or address"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              {loadError && <p role="alert" className="admin-feedback error">{loadError}</p>}
              {stores === null && !loadError && <p role="status">Loading establishments…</p>}
              {stores !== null && (
                <fieldset className="vendor-store-options">
                  <legend className="sr-only">Establishment to invite a vendor for</legend>
                  {unlinked.map((store) => (
                    <label key={store.id} className={selected?.id === store.id ? 'selected' : ''}>
                      <input
                        type="radio"
                        name="vendor-store"
                        checked={selected?.id === store.id}
                        onChange={() => setSelected(store)}
                      />
                      <img
                        className="vendor-store-thumb"
                        src={store.image_path || STORE_PLACEHOLDER_IMAGE}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                          if (event.currentTarget.getAttribute('src') !== STORE_PLACEHOLDER_IMAGE) {
                            event.currentTarget.src = STORE_PLACEHOLDER_IMAGE
                          }
                        }}
                      />
                      <span>
                        <strong>{store.store_name}</strong>
                        <small>{store.address}</small>
                      </span>
                    </label>
                  ))}
                  {unlinked.length === 0 && (
                    <p className="field-helper-text">No unlinked establishment matches. Register a new one below.</p>
                  )}
                </fieldset>
              )}
              <button type="button" className="admin-button secondary" onClick={() => setRegistering(true)}>
                <Plus size={16} />
                Register new establishment on map
              </button>
            </div>
          </div>

          <div className="field-officer-section">
            <div className="field-officer-section-header">
              <div className="field-section-icon">
                <MailPlus size={22} />
              </div>
              <div>
                <h3>2. Vendor portal invitation</h3>
                <p>{selected ? `Invite the representative for ${selected.store_name}.` : 'Choose or register an establishment first.'}</p>
              </div>
            </div>
            <div className="field-officer-fields">
              {selected ? (
                <VendorInviteForm
                  key={selected.id}
                  store={selected}
                  onCancel={() => setSelected(null)}
                  onInvited={(url, email, deliveryStatus) => onInvited(selected, email, url, deliveryStatus)}
                />
              ) : (
                <p className="field-helper-text">
                  The invitation link allows the vendor to securely set their password on the Vendor Portal and access this establishment's notices and advisories.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

function VendorInvitationHandoff({
  storeName,
  email,
  invitationUrl,
  deliveryStatus,
  onClose,
}: {
  storeName: string
  email: string
  invitationUrl: string
  deliveryStatus: VendorInvitationDeliveryStatus
  onClose: () => void
}) {
  const copy = (value: string) => void navigator.clipboard?.writeText(value)
  return (
    <div className="admin-modal-backdrop">
      <section
        className="admin-modal field-officer-handoff"
        role="dialog"
        aria-modal="true"
        aria-labelledby="vendor-invitation-handoff-title"
      >
        <header>
          <div>
            <h2 id="vendor-invitation-handoff-title">Vendor invitation created</h2>
            <p>
              {deliveryStatus === 'queued'
                ? 'Email accepted by the queue; delivery is not confirmed.'
                : 'Email could not be queued.'}{' '}
              Copy the one-time link to share it directly with the vendor. Valid for 24 hours.
            </p>
          </div>
          <button type="button" className="admin-icon-button" aria-label="Close invitation handoff" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="handoff-person">
          <Store size={20} />
          <span>
            <strong>{storeName}</strong>
            <small>{email}</small>
          </span>
        </div>
        <dl>
          <div>
            <dt>Invitation link</dt>
            <dd>
              <code>{invitationUrl}</code>
              <button type="button" aria-label="Copy vendor invitation link" onClick={() => copy(invitationUrl)}>
                <Copy size={16} />
                Copy
              </button>
            </dd>
          </div>
          {vendorPwaUrl && (
            <div>
              <dt>Vendor Portal</dt>
              <dd>
                <span>{vendorPwaUrl}</span>
                <button type="button" aria-label="Copy Vendor Portal link" onClick={() => copy(vendorPwaUrl)}>
                  <Copy size={16} />
                  Copy
                </button>
              </dd>
            </div>
          )}
        </dl>
        <div className="handoff-warning">
          <KeyRound size={18} />
          <span>
            <strong>The vendor sets their own password</strong>
            <small>DTI never sees or stores it. Generating a new link cancels any previous unaccepted invitation.</small>
          </span>
        </div>
        <footer>
          <button type="button" className="admin-button primary" onClick={onClose}>
            Done
          </button>
        </footer>
      </section>
    </div>
  )
}

function Pagination({
  page,
  perPage,
  onPerPage,
  onPage,
}: {
  page: ManagedUserPage
  perPage: 10 | 25 | 50
  onPerPage: (value: 10 | 25 | 50) => void
  onPage: (value: number) => void
}) {
  const pages = useMemo(() => {
    const start = Math.max(1, Math.min(page.pagination.current_page - 2, page.pagination.last_page - 4))
    return Array.from({ length: Math.min(5, page.pagination.last_page) }, (_, index) => start + index)
  }, [page.pagination.current_page, page.pagination.last_page])
  return (
    <nav className="admin-pagination user-pagination" aria-label="User pagination">
      <span>
        Showing <strong>{page.pagination.from ?? 0}–{page.pagination.to ?? 0}</strong> of{' '}
        <strong>{page.pagination.total}</strong>
      </span>
      <div>
        <label>
          Rows per page
          <select value={perPage} onChange={(event) => onPerPage(Number(event.target.value) as 10 | 25 | 50)}>
            <option value="10">10</option>
            <option value="25">25</option>
            <option value="50">50</option>
          </select>
        </label>
        <button
          type="button"
          aria-label="Previous page"
          disabled={page.pagination.current_page <= 1}
          onClick={() => onPage(page.pagination.current_page - 1)}
        >
          <ChevronLeft size={16} />
        </button>
        {pages.map((number) => (
          <button
            type="button"
            key={number}
            className={number === page.pagination.current_page ? 'active' : ''}
            aria-current={number === page.pagination.current_page ? 'page' : undefined}
            onClick={() => onPage(number)}
          >
            {number}
          </button>
        ))}
        <button
          type="button"
          aria-label="Next page"
          disabled={page.pagination.current_page >= page.pagination.last_page}
          onClick={() => onPage(page.pagination.current_page + 1)}
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </nav>
  )
}

function EditUserDialog({
  account,
  onClose,
  onSaved,
}: {
  account: ManagedUserRecord
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(account.name)
  const [email, setEmail] = useState(account.email)
  const [error, setError] = useState('')
  return (
    <div className="admin-modal-backdrop">
      <form
        className="admin-modal user-action-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-user-title"
        onSubmit={async (event) => {
          event.preventDefault()
          try {
            await adminApi.updateManagedUser(account.id, { name: name.trim(), email: email.trim().toLowerCase() })
            onSaved()
          } catch (requestError) {
            setError(errorMessage(requestError, 'Account details could not be updated.'))
          }
        }}
      >
        <header>
          <h2 id="edit-user-title">Edit account</h2>
        </header>
        <label>
          Full name
          <input required value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          Email address
          <input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        {error && (
          <p role="alert" className="admin-feedback error">
            {error}
          </p>
        )}
        <footer>
          <button type="button" className="admin-button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="admin-button primary">
            Save changes
          </button>
        </footer>
      </form>
    </div>
  )
}

function PasswordDialog({
  account,
  onClose,
  onSaved,
}: {
  account: ManagedUserRecord
  onClose: () => void
  onSaved: () => void
}) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  return (
    <div className="admin-modal-backdrop">
      <form
        className="admin-modal user-action-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-user-title"
        onSubmit={async (event) => {
          event.preventDefault()
          if (password.length < 12 || password !== confirmation) {
            setError(
              password.length < 12
                ? 'Password must contain at least 12 characters.'
                : 'Password confirmation does not match.',
            )
            return
          }
          try {
            await adminApi.resetManagedUserPassword(account.id, { password, password_confirmation: confirmation })
            onSaved()
          } catch (requestError) {
            setError(
              errorMessage(requestError, 'Password could not be updated. Confirm your Admin password and try again.'),
            )
          }
        }}
      >
        <header>
          <h2 id="reset-user-title">Set a new password</h2>
          <p>This signs {account.name} out of every active session.</p>
        </header>
        <label>
          New password
          <input required type="password" minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <label>
          Confirm new password
          <input
            required
            type="password"
            minLength={12}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="admin-feedback error">
            {error}
          </p>
        )}
        <footer>
          <button type="button" className="admin-button secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="admin-button primary">
            Update password
          </button>
        </footer>
      </form>
    </div>
  )
}

function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onClose,
  onConfirm,
}: {
  title: string
  message: string
  confirmLabel: string
  onClose: () => void
  onConfirm: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="admin-modal-backdrop">
      <section
        className="admin-modal user-action-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-user-action-title"
      >
        <header>
          <h2 id="confirm-user-action-title">{title}</h2>
          <p>{message}</p>
        </header>
        <footer>
          <button type="button" className="admin-button secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="admin-button danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await onConfirm()
              setBusy(false)
            }}
          >
            {busy ? 'Updating…' : confirmLabel}
          </button>
        </footer>
      </section>
    </div>
  )
}

