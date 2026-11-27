import { representativeAuditDetails } from './representativeAudit'

export type AuditTone = 'info' | 'success' | 'warning' | 'danger' | 'neutral'

export type AuditCategory =
  | 'All'
  | 'Vendor & Establishments'
  | 'Legal Enforcement'
  | 'Price Freeze & Calamity'
  | 'Citizen Receipts'
  | 'Field Monitoring'
  | 'SRP Bulletins'
  | 'User & Security'
  | 'System'

export interface AuditActionInfo {
  label: string
  category: AuditCategory
  tone: AuditTone
}

export interface AuditSubjectInfo {
  label: string
  idText: string | null
}

export interface AuditPill {
  label: string
  value: string
}

export interface AuditDetailNarrative {
  summary: string
  pills: AuditPill[]
  rawJson: string
}

const ACTION_MAP: Record<string, AuditActionInfo> = {
  // Vendor & Establishments
  'vendor_registration.approved': {
    label: 'Vendor Registration Approved',
    category: 'Vendor & Establishments',
    tone: 'success',
  },
  'vendor_registration.rejected': {
    label: 'Registration Returned for Correction',
    category: 'Vendor & Establishments',
    tone: 'warning',
  },
  'vendor.registered': {
    label: 'Vendor Self-Registration Submitted',
    category: 'Vendor & Establishments',
    tone: 'info',
  },
  'vendor.resubmitted': {
    label: 'Registration Resubmitted',
    category: 'Vendor & Establishments',
    tone: 'info',
  },
  'invitation.created': {
    label: 'Vendor Invitation Created',
    category: 'Vendor & Establishments',
    tone: 'info',
  },
  'invitation.cancelled': {
    label: 'Vendor Invitation Cancelled',
    category: 'Vendor & Establishments',
    tone: 'warning',
  },
  'invitation.superseded': {
    label: 'Prior Invitation Replaced',
    category: 'Vendor & Establishments',
    tone: 'neutral',
  },
  'store.vendor_unlinked': {
    label: 'Vendor Unlinked from Store',
    category: 'Vendor & Establishments',
    tone: 'warning',
  },
  'store.representative_changed': {
    label: 'Representative Changed',
    category: 'Vendor & Establishments',
    tone: 'info',
  },
  'store.photo_imported': {
    label: 'Storefront Photo Imported',
    category: 'Vendor & Establishments',
    tone: 'info',
  },
  'store.created': {
    label: 'Store Profile Created',
    category: 'Vendor & Establishments',
    tone: 'info',
  },
  'store.updated': {
    label: 'Store Profile Updated',
    category: 'Vendor & Establishments',
    tone: 'info',
  },
  'vendor.message_sent': {
    label: 'Vendor Message Sent',
    category: 'Vendor & Establishments',
    tone: 'info',
  },
  'vendor.message_edited': {
    label: 'Vendor Message Edited',
    category: 'Vendor & Establishments',
    tone: 'neutral',
  },
  'vendor.message_deleted': {
    label: 'Vendor Message Deleted',
    category: 'Vendor & Establishments',
    tone: 'neutral',
  },
  'vendor.message_attachment_accessed': {
    label: 'Message Attachment Viewed',
    category: 'Vendor & Establishments',
    tone: 'neutral',
  },
  'vendor.notice_document_accessed': {
    label: 'Notice Downloaded by Vendor',
    category: 'Vendor & Establishments',
    tone: 'neutral',
  },
  'vendor.response_submitted': {
    label: 'Vendor Formal Response Filed',
    category: 'Legal Enforcement',
    tone: 'success',
  },

  // Legal Enforcement
  'legal.draft_created': {
    label: 'Notice Draft Created',
    category: 'Legal Enforcement',
    tone: 'info',
  },
  'legal.draft_saved': {
    label: 'Notice Draft Saved',
    category: 'Legal Enforcement',
    tone: 'neutral',
  },
  'legal.draft_previewed': {
    label: 'Notice Document Previewed',
    category: 'Legal Enforcement',
    tone: 'neutral',
  },
  'legal.notice_issued': {
    label: 'Legal Notice Issued',
    category: 'Legal Enforcement',
    tone: 'success',
  },
  'legal.delivery_recorded': {
    label: 'Notice Delivery Recorded',
    category: 'Legal Enforcement',
    tone: 'info',
  },
  'legal.document_accessed': {
    label: 'Official Notice Viewed',
    category: 'Legal Enforcement',
    tone: 'neutral',
  },
  'legal.attachment_added': {
    label: 'Notice Attachment Added',
    category: 'Legal Enforcement',
    tone: 'info',
  },
  'legal.attachment_accessed': {
    label: 'Notice Attachment Viewed',
    category: 'Legal Enforcement',
    tone: 'neutral',
  },
  'legal.attachment_deleted': {
    label: 'Notice Attachment Removed',
    category: 'Legal Enforcement',
    tone: 'warning',
  },
  'legal.notice_closed': {
    label: 'Legal Notice Case Closed',
    category: 'Legal Enforcement',
    tone: 'success',
  },
  'legal.notice_cancelled': {
    label: 'Legal Notice Cancelled',
    category: 'Legal Enforcement',
    tone: 'warning',
  },
  'legal.notice_escalated': {
    label: 'Escalated to Show Cause Order',
    category: 'Legal Enforcement',
    tone: 'warning',
  },
  'legal.offline_response_recorded': {
    label: 'Physical Response Logged',
    category: 'Legal Enforcement',
    tone: 'info',
  },
  'legal.reminder_sent': {
    label: 'Compliance Reminder Sent',
    category: 'Legal Enforcement',
    tone: 'info',
  },
  'legal.signatory_updated': {
    label: 'Legal Signatory Updated',
    category: 'Legal Enforcement',
    tone: 'info',
  },
  'legal.signature_uploaded': {
    label: 'Digital Signature Uploaded',
    category: 'Legal Enforcement',
    tone: 'info',
  },
  'legal.signature_removed': {
    label: 'Digital Signature Removed',
    category: 'Legal Enforcement',
    tone: 'warning',
  },

  // State of Calamity & Price Freeze
  'emergency.prepared': {
    label: 'Price Freeze Drafted',
    category: 'Price Freeze & Calamity',
    tone: 'info',
  },
  'emergency.confirmed': {
    label: 'Price Freeze Activated',
    category: 'Price Freeze & Calamity',
    tone: 'success',
  },
  'emergency.status_changed': {
    label: 'Price Freeze Status Changed',
    category: 'Price Freeze & Calamity',
    tone: 'warning',
  },
  'emergency.expired_lock_released': {
    label: 'Expired Freeze Lock Released',
    category: 'Price Freeze & Calamity',
    tone: 'neutral',
  },

  // Citizen Receipts
  'report.validated': {
    label: 'Consumer Report Validated',
    category: 'Citizen Receipts',
    tone: 'success',
  },
  'report.dismissed': {
    label: 'Consumer Report Dismissed',
    category: 'Citizen Receipts',
    tone: 'neutral',
  },
  'report.escalated': {
    label: 'Consumer Report Escalated',
    category: 'Citizen Receipts',
    tone: 'warning',
  },
  'report.automatically_assessed': {
    label: 'Automated OCR Scan Analysis',
    category: 'Citizen Receipts',
    tone: 'info',
  },

  // Field Monitoring
  'field_verification.requested': {
    label: 'Field Verification Requested',
    category: 'Field Monitoring',
    tone: 'info',
  },
  'field_verification.released': {
    label: 'Field Verification Released',
    category: 'Field Monitoring',
    tone: 'info',
  },
  'field_verification.completed': {
    label: 'Field Verification Completed',
    category: 'Field Monitoring',
    tone: 'success',
  },
  'monitoring_record.accepted': {
    label: 'Inspection Record Accepted',
    category: 'Field Monitoring',
    tone: 'success',
  },
  'gis.visit_locations_viewed': {
    label: 'GPS Location Data Accessed',
    category: 'Field Monitoring',
    tone: 'neutral',
  },

  // SRP Bulletins
  'srp.imported': {
    label: 'SRP Bulletin Imported',
    category: 'SRP Bulletins',
    tone: 'info',
  },
  'srp.revision_created': {
    label: 'SRP Revision Published',
    category: 'SRP Bulletins',
    tone: 'info',
  },

  // User & Security
  'user.created': {
    label: 'System User Account Created',
    category: 'User & Security',
    tone: 'info',
  },
  'user.updated': {
    label: 'User Account Updated',
    category: 'User & Security',
    tone: 'info',
  },
  'user.password_reset': {
    label: 'Password Reset Initiated',
    category: 'User & Security',
    tone: 'warning',
  },
  'auth.reauthenticated': {
    label: 'Officer Identity Re-verified',
    category: 'User & Security',
    tone: 'neutral',
  },

  // Anomaly Detection & Triage
  'anomaly.scan_completed': {
    label: 'Market Anomaly Scan Completed',
    category: 'Field Monitoring',
    tone: 'info',
  },
  'anomaly.triaged': {
    label: 'Anomaly Marked Under Review',
    category: 'Field Monitoring',
    tone: 'info',
  },
  'anomaly.dismissed': {
    label: 'Anomaly Signal Dismissed',
    category: 'Field Monitoring',
    tone: 'neutral',
  },
  'anomaly.verification_dispatched': {
    label: 'Verification Dispatched from Anomaly',
    category: 'Field Monitoring',
    tone: 'warning',
  },
  'anomaly.escalated': {
    label: 'Anomaly Escalated for Legal Review',
    category: 'Legal Enforcement',
    tone: 'warning',
  },
}

function titleCase(text: string): string {
  return text
    .replace(/[._]/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .trim()
}

function formatOutcome(outcome?: string): string {
  if (!outcome) return 'Resolved'
  const cleaned = outcome.toLowerCase().replace(/[_-]/g, ' ')
  if (cleaned.includes('explanation accepted')) return 'Vendor explanation accepted'
  if (cleaned.includes('dismissed')) return 'Dismissed without penalty'
  if (cleaned.includes('sanction')) return 'Administrative sanction recommended'
  if (cleaned.includes('escalated')) return 'Escalated to Show Cause Order'
  if (cleaned.includes('clerical error')) return 'Cancelled due to clerical correction'
  return titleCase(outcome)
}

function formatChannel(channel?: string): string {
  if (!channel) return 'Physical submission'
  if (channel === 'in_person') return 'In-person at DTI provincial office'
  if (channel === 'email') return 'Official provincial email'
  if (channel === 'postal' || channel === 'courier') return 'Courier / postal dispatch'
  return titleCase(channel)
}

export function humanizeAuditAction(action: string): AuditActionInfo {
  if (ACTION_MAP[action]) {
    return ACTION_MAP[action]
  }

  // Smart fallback for unknown or future actions
  const label = titleCase(action)
  let category: AuditCategory = 'System'
  let tone: AuditTone = 'neutral'

  if (action.startsWith('vendor') || action.startsWith('store') || action.startsWith('invitation')) {
    category = 'Vendor & Establishments'
    tone = 'info'
  } else if (action.startsWith('legal')) {
    category = 'Legal Enforcement'
    tone = 'info'
  } else if (action.startsWith('emergency')) {
    category = 'Price Freeze & Calamity'
    tone = 'warning'
  } else if (action.startsWith('report')) {
    category = 'Citizen Receipts'
    tone = 'info'
  } else if (action.startsWith('field') || action.startsWith('monitoring') || action.startsWith('gis')) {
    category = 'Field Monitoring'
    tone = 'info'
  } else if (action.startsWith('srp')) {
    category = 'SRP Bulletins'
    tone = 'info'
  } else if (action.startsWith('user') || action.startsWith('auth')) {
    category = 'User & Security'
    tone = 'neutral'
  }

  return { label, category, tone }
}

export function humanizeAuditSubject(subjectType?: string, subjectId?: number | null): AuditSubjectInfo {
  const idText = subjectId != null ? `ID #${subjectId}` : null

  if (!subjectType) {
    return { label: 'System Record', idText }
  }

  if (subjectType.includes('Store')) return { label: 'Store Registry', idText }
  if (subjectType.includes('LegalNotice')) return { label: 'Legal Notice', idText }
  if (subjectType.includes('ConsumerReport')) return { label: 'Citizen Receipt Report', idText }
  if (subjectType.includes('RegulatoryEmergency')) return { label: 'State of Calamity Price Freeze', idText }
  if (subjectType.includes('SrpBulletin') || subjectType.includes('SrpRevision')) return { label: 'SRP Bulletin', idText }
  if (subjectType.includes('TemporalInspection') || subjectType.includes('MonitoringRecord')) return { label: 'Field Inspection Record', idText }
  if (subjectType.includes('VendorRegistration')) return { label: 'Vendor Self-Registration', idText }
  if (subjectType.includes('VendorInvitation')) return { label: 'Vendor Invitation', idText }
  if (subjectType.includes('User')) return { label: 'System User Account', idText }
  if (subjectType.includes('FieldVerification')) return { label: 'Field Verification Request', idText }
  if (subjectType.includes('AnomalySignal')) return { label: 'Price Anomaly Signal', idText }
  if (subjectType.includes('AnomalyScanRun')) return { label: 'Anomaly Market Scan', idText }

  if (subjectType.startsWith('legal-signatory:')) {
    const signatoryType = subjectType.split(':')[1]?.toUpperCase() ?? 'Notice'
    return { label: `${signatoryType} Legal Signatory`, idText: null }
  }

  if (subjectType === 'gis_monitoring') return { label: 'GIS Location Monitoring', idText: null }
  if (subjectType === 'srp_import') return { label: 'SRP Import Batch', idText: null }

  const parts = subjectType.split('\\')
  const name = parts[parts.length - 1]
  const label = name.replace(/([A-Z])/g, ' $1').trim()
  return { label, idText }
}

export function humanizeAuditDetails(
  action: string,
  metadata: Record<string, unknown> | null | undefined,
  actorId?: number | null
): AuditDetailNarrative {
  const safeMeta = metadata ?? {}
  const rawJson = JSON.stringify(safeMeta, null, 2)
  const pills: AuditPill[] = []

  // Add actor pill if available
  if (actorId != null) {
    pills.push({ label: 'Officer Account', value: `#${actorId}` })
  }

  // 1. Vendor & Store Management
  if (action === 'vendor_registration.approved') {
    const storeName = typeof safeMeta.store_name === 'string' ? safeMeta.store_name : 'Establishment'
    const ownerName = typeof safeMeta.owner_name === 'string' ? safeMeta.owner_name : ''
    const vendorId = safeMeta.vendor_user_id ? `#${safeMeta.vendor_user_id}` : ''
    const summary = ownerName
      ? `Approved vendor registration for ${storeName} (Proprietor: ${ownerName}${vendorId ? ` · Account ${vendorId}` : ''})`
      : `Approved vendor registration for ${storeName}`

    if (safeMeta.store_id) pills.push({ label: 'Store Record', value: `#${safeMeta.store_id}` })
    if (safeMeta.vendor_user_id) pills.push({ label: 'Vendor User', value: `#${safeMeta.vendor_user_id}` })
    return { summary, pills, rawJson }
  }

  if (action === 'vendor_registration.rejected') {
    const email = typeof safeMeta.email === 'string' ? safeMeta.email : ''
    const reason = typeof safeMeta.rejection_reason === 'string' ? safeMeta.rejection_reason : ''
    const summary = reason
      ? `Returned vendor registration${email ? ` for ${email}` : ''} for correction. Note: "${reason}"`
      : `Returned vendor registration${email ? ` for ${email}` : ''} for correction`

    if (reason) pills.push({ label: 'Correction Note', value: reason })
    if (email) pills.push({ label: 'Applicant Email', value: email })
    return { summary, pills, rawJson }
  }

  if (action === 'vendor.registered' || action === 'vendor.resubmitted') {
    const storeName = typeof safeMeta.store_name === 'string' ? safeMeta.store_name : 'Establishment'
    const isResubmit = action === 'vendor.resubmitted'
    const summary = isResubmit
      ? `Updated establishment registration resubmitted for ${storeName} for DTI verification`
      : `New establishment self-registration submitted for ${storeName} awaiting DTI approval`

    if (safeMeta.owner_name) pills.push({ label: 'Representative', value: String(safeMeta.owner_name) })
    return { summary, pills, rawJson }
  }

  if (action === 'invitation.created') {
    const email = typeof safeMeta.email === 'string' ? safeMeta.email : 'vendor'
    const summary = `Generated registration invitation link for ${email}`
    if (email) pills.push({ label: 'Invited Email', value: email })
    if (safeMeta.expires_at) {
      pills.push({ label: 'Expires', value: new Date(String(safeMeta.expires_at)).toLocaleDateString() })
    }
    return { summary, pills, rawJson }
  }

  if (action === 'invitation.cancelled') {
    const email = typeof safeMeta.email === 'string' ? safeMeta.email : 'vendor'
    const reason = typeof safeMeta.reason === 'string' ? safeMeta.reason : ''
    const summary = reason
      ? `Cancelled registration invitation for ${email} (${titleCase(reason)})`
      : `Cancelled registration invitation for ${email}`

    if (email) pills.push({ label: 'Email', value: email })
    return { summary, pills, rawJson }
  }

  if (action === 'invitation.superseded') {
    const email = typeof safeMeta.email === 'string' ? safeMeta.email : 'vendor'
    const summary = `Prior registration invitation for ${email} was replaced with a new invitation link`
    return { summary, pills, rawJson }
  }

  if (action === 'store.vendor_unlinked') {
    const prevId = safeMeta.previous_vendor_user_id ? `#${safeMeta.previous_vendor_user_id}` : 'account'
    const summary = `Unlinked vendor user ${prevId} from establishment store profile`
    return { summary, pills, rawJson }
  }

  if (action === 'store.representative_changed') {
    const summary = representativeAuditDetails(safeMeta)
    if (safeMeta.store_name) pills.push({ label: 'Establishment', value: String(safeMeta.store_name) })
    return { summary, pills, rawJson }
  }

  if (action === 'store.photo_imported') {
    const summary = 'Imported verified exterior storefront photo for establishment registry'
    return { summary, pills, rawJson }
  }

  if (action === 'vendor.message_sent') {
    const hasAtt = Boolean(safeMeta.has_attachment)
    const summary = `Vendor sent an inquiry or compliance message${hasAtt ? ' with file attachment' : ''}`
    if (safeMeta.store_id) pills.push({ label: 'Store Record', value: `#${safeMeta.store_id}` })
    return { summary, pills, rawJson }
  }

  if (action === 'vendor.message_attachment_accessed') {
    const storeId = safeMeta.store_id ? `#${safeMeta.store_id}` : ''
    const summary = storeId
      ? `Accessed message attachment in establishment correspondence (Store ${storeId})`
      : 'Accessed message attachment from vendor correspondence'
    if (safeMeta.store_id) pills.push({ label: 'Store Record', value: `#${safeMeta.store_id}` })
    return { summary, pills, rawJson }
  }

  if (action === 'vendor.notice_document_accessed') {
    const ctrl = typeof safeMeta.control_number === 'string' ? safeMeta.control_number : ''
    const summary = ctrl
      ? `Vendor accessed official legal notice document (${ctrl}) via portal`
      : 'Vendor viewed official legal notice document in the vendor portal'
    if (ctrl) pills.push({ label: 'Control Number', value: ctrl })
    return { summary, pills, rawJson }
  }

  if (action === 'vendor.message_edited') {
    const storeId = safeMeta.store_id ? `#${safeMeta.store_id}` : ''
    const summary = storeId
      ? `Edited communication message for Store ${storeId}`
      : 'Edited message text in vendor correspondence'
    if (safeMeta.store_id) pills.push({ label: 'Store Record', value: `#${safeMeta.store_id}` })
    return { summary, pills, rawJson }
  }

  if (action === 'vendor.message_deleted') {
    const storeId = safeMeta.store_id ? `#${safeMeta.store_id}` : ''
    const summary = storeId
      ? `Removed communication message for Store ${storeId}`
      : 'Deleted message from vendor correspondence'
    if (safeMeta.store_id) pills.push({ label: 'Store Record', value: `#${safeMeta.store_id}` })
    return { summary, pills, rawJson }
  }

  if (action === 'store.created') {
    const storeName = typeof safeMeta.store_name === 'string' ? safeMeta.store_name : 'Establishment'
    const summary = `Created establishment profile for ${storeName}`
    if (safeMeta.store_name) pills.push({ label: 'Establishment', value: String(safeMeta.store_name) })
    return { summary, pills, rawJson }
  }

  if (action === 'store.updated') {
    const storeName = typeof safeMeta.store_name === 'string' ? safeMeta.store_name : 'Establishment'
    const summary = `Updated establishment profile details for ${storeName}`
    if (safeMeta.store_name) pills.push({ label: 'Establishment', value: String(safeMeta.store_name) })
    return { summary, pills, rawJson }
  }

  // 2. Legal Actions & Enforcement
  if (action === 'legal.notice_issued') {
    const ctrl = typeof safeMeta.control_number === 'string' ? safeMeta.control_number : ''
    const signed = Boolean(safeMeta.signature_applied)
    const summary = ctrl
      ? `Issued formal legal notice ${ctrl}${signed ? ' with verified digital signature' : ''}`
      : 'Issued formal legal notice to establishment'

    if (ctrl) pills.push({ label: 'Control Number', value: ctrl })
    pills.push({ label: 'Digital Signature', value: signed ? 'Applied' : 'None' })
    return { summary, pills, rawJson }
  }

  if (action === 'legal.draft_created') {
    const count = safeMeta.item_count ? Number(safeMeta.item_count) : 0
    const visitId = safeMeta.monitoring_record_id ? `#${safeMeta.monitoring_record_id}` : ''
    const isEscalation = Boolean(safeMeta.preceding_notice_id)
    const summary = isEscalation
      ? `Drafted Show Cause Order citing ${count} commodity price anomalies from inspection visit ${visitId} (escalated from LOI #${safeMeta.preceding_notice_id})`
      : `Drafted legal notice citing ${count} commodity price anomalies from inspection visit ${visitId}`

    if (visitId) pills.push({ label: 'Monitoring Visit', value: visitId })
    if (count > 0) pills.push({ label: 'Flagged Products', value: `${count} commodities` })
    return { summary, pills, rawJson }
  }

  if (action === 'legal.draft_saved') {
    return { summary: 'Saved updates to legal notice draft text and recipient information', pills, rawJson }
  }

  if (action === 'legal.draft_previewed') {
    return { summary: 'Evaluator previewed printable legal notice PDF draft', pills, rawJson }
  }

  if (action === 'legal.delivery_recorded') {
    const state = typeof safeMeta.state === 'string' ? safeMeta.state : 'delivered'
    const via = typeof safeMeta.via === 'string' ? formatChannel(safeMeta.via) : ''
    const summary = via
      ? `Notice delivery status updated: ${titleCase(state)} (${via})`
      : `Notice delivery status recorded as ${titleCase(state)}`

    pills.push({ label: 'Delivery Status', value: titleCase(state) })
    if (via) pills.push({ label: 'Channel', value: via })
    return { summary, pills, rawJson }
  }

  if (action === 'legal.notice_closed') {
    const outcome = typeof safeMeta.outcome === 'string' ? formatOutcome(safeMeta.outcome) : 'Resolved'
    const summary = `Legal notice closed: ${outcome}`
    pills.push({ label: 'Regulatory Resolution', value: outcome })
    return { summary, pills, rawJson }
  }

  if (action === 'legal.notice_cancelled') {
    const outcome = typeof safeMeta.outcome === 'string' ? formatOutcome(safeMeta.outcome) : 'Cancelled'
    const summary = `Legal notice cancelled: ${outcome}`
    pills.push({ label: 'Cancellation Outcome', value: outcome })
    return { summary, pills, rawJson }
  }

  if (action === 'legal.notice_escalated') {
    const scoId = safeMeta.sco_id ? `#${safeMeta.sco_id}` : ''
    const summary = `Escalated Letter of Inquiry to formal Show Cause Order${scoId ? ` (Notice ${scoId})` : ''}`
    if (scoId) pills.push({ label: 'Resulting SCO', value: scoId })
    return { summary, pills, rawJson }
  }

  if (action === 'legal.offline_response_recorded') {
    const channel = typeof safeMeta.channel === 'string' ? formatChannel(safeMeta.channel) : 'Physical delivery'
    const summary = `Recorded physical vendor explanation received via ${channel}`
    pills.push({ label: 'Submission Method', value: channel })
    return { summary, pills, rawJson }
  }

  if (action === 'legal.reminder_sent') {
    return { summary: 'Dispatched automated deadline reminder to vendor portal thread', pills, rawJson }
  }

  if (action === 'legal.signatory_updated') {
    const type = typeof safeMeta.type === 'string' ? safeMeta.type.toUpperCase() : 'Notice'
    const to = typeof safeMeta.to === 'string' ? safeMeta.to : 'signatory'
    const office = typeof safeMeta.office === 'string' ? safeMeta.office : ''
    const summary = `Updated authorized signatory for ${type} to ${to}${office ? ` (${office})` : ''}`
    pills.push({ label: 'Signatory', value: to })
    if (office) pills.push({ label: 'Office', value: office })
    return { summary, pills, rawJson }
  }

  if (action === 'legal.signature_uploaded') {
    const type = typeof safeMeta.type === 'string' ? safeMeta.type.toUpperCase() : 'Legal'
    return { summary: `Uploaded new authorized electronic signature image for ${type} documents`, pills, rawJson }
  }

  if (action === 'legal.signature_removed') {
    const type = typeof safeMeta.type === 'string' ? safeMeta.type.toUpperCase() : 'Legal'
    return { summary: `Removed electronic signature image for ${type} documents`, pills, rawJson }
  }

  if (action === 'legal.document_accessed') {
    const ctrl = typeof safeMeta.control_number === 'string' ? safeMeta.control_number : ''
    const summary = ctrl
      ? `Official legal notice PDF accessed (${ctrl})`
      : 'Official legal notice document accessed for review'
    if (ctrl) pills.push({ label: 'Control Number', value: ctrl })
    return { summary, pills, rawJson }
  }

  if (action === 'legal.attachment_accessed') {
    const attId = safeMeta.attachment_id ? `#${safeMeta.attachment_id}` : ''
    const summary = attId
      ? `Viewed evidence attachment ${attId} on legal notice`
      : 'Viewed evidence attachment on legal notice'
    if (attId) pills.push({ label: 'Attachment ID', value: attId })
    return { summary, pills, rawJson }
  }

  if (action === 'legal.attachment_added') {
    const attId = safeMeta.attachment_id ? `#${safeMeta.attachment_id}` : ''
    const summary = attId
      ? `Attached evidentiary document ${attId} to legal notice record`
      : 'Attached evidentiary document to legal notice record'
    if (attId) pills.push({ label: 'Attachment ID', value: attId })
    return { summary, pills, rawJson }
  }

  if (action === 'legal.attachment_deleted') {
    const attId = safeMeta.attachment_id ? `#${safeMeta.attachment_id}` : ''
    const summary = attId
      ? `Removed evidentiary document ${attId} from legal notice record`
      : 'Removed evidentiary document from legal notice record'
    if (attId) pills.push({ label: 'Attachment ID', value: attId })
    return { summary, pills, rawJson }
  }

  if (action === 'vendor.response_submitted') {
    const category = typeof safeMeta.reason_category === 'string' ? titleCase(safeMeta.reason_category) : 'Vendor explanation'
    const count = safeMeta.attachment_count ? Number(safeMeta.attachment_count) : 0
    const summary = `Vendor submitted formal explanation citing "${category}"${count > 0 ? ` with ${count} supporting evidence files` : ''}`
    pills.push({ label: 'Response Category', value: category })
    if (count > 0) pills.push({ label: 'Evidence Files', value: `${count} attachments` })
    return { summary, pills, rawJson }
  }

  // 3. State of Calamity & Price Freeze
  if (action === 'emergency.confirmed') {
    const decl = typeof safeMeta.declaration_reference === 'string' ? safeMeta.declaration_reference : 'Proclamation'
    const count = safeMeta.official_price_count ? Number(safeMeta.official_price_count) : 0
    const fallbackCount = safeMeta.srp_fallback_count ? Number(safeMeta.srp_fallback_count) : 0
    const summary = `Activated State of Calamity price freeze under ${decl} covering ${count} commodities${fallbackCount > 0 ? ` (${fallbackCount} using baseline SRP fallbacks)` : ''}`

    pills.push({ label: 'Proclamation', value: decl })
    if (count > 0) pills.push({ label: 'Frozen Commodities', value: `${count} items` })
    return { summary, pills, rawJson }
  }

  if (action === 'emergency.prepared') {
    const decl = typeof safeMeta.declaration_reference === 'string' ? safeMeta.declaration_reference : 'Proclamation'
    const summary = `Prepared draft emergency price freeze schedule under ${decl}`
    pills.push({ label: 'Declaration', value: decl })
    return { summary, pills, rawJson }
  }

  if (action === 'emergency.status_changed') {
    const prev = typeof safeMeta.previous_status === 'string' ? titleCase(safeMeta.previous_status) : 'Previous'
    const current = typeof safeMeta.status === 'string' ? titleCase(safeMeta.status) : 'Current'
    const endsOn = typeof safeMeta.ends_on === 'string' ? safeMeta.ends_on : ''
    const summary = `Price freeze state changed from ${prev} to ${current}${endsOn ? ` (Concluded on ${endsOn})` : ''}`

    pills.push({ label: 'Status', value: current })
    if (endsOn) pills.push({ label: 'Concluded On', value: endsOn })
    return { summary, pills, rawJson }
  }

  // 4. Citizen Receipts & Consumer Reports
  if (action === 'report.validated') {
    const reason = typeof safeMeta.reason === 'string' ? safeMeta.reason : ''
    const count = safeMeta.item_count ? Number(safeMeta.item_count) : 1
    const summary = reason
      ? `Citizen receipt confirmed as price violation (${count} ${count === 1 ? 'item' : 'items'}): "${reason}"`
      : `Citizen receipt confirmed as price violation (${count} ${count === 1 ? 'item' : 'items'})`

    pills.push({ label: 'Evaluation', value: 'Confirmed Violation' })
    if (reason) pills.push({ label: 'Findings', value: reason })
    return { summary, pills, rawJson }
  }

  if (action === 'report.dismissed') {
    const reason = typeof safeMeta.reason === 'string' ? safeMeta.reason : 'Within allowable price bounds'
    const summary = `Citizen receipt dismissed: "${reason}"`
    pills.push({ label: 'Evaluation', value: 'Dismissed' })
    if (reason) pills.push({ label: 'Reason', value: reason })
    return { summary, pills, rawJson }
  }

  if (action === 'report.escalated') {
    const reason = typeof safeMeta.reason === 'string' ? safeMeta.reason : ''
    const count = safeMeta.item_count ? Number(safeMeta.item_count) : 0
    const summary = reason
      ? `Citizen consumer receipt escalated for field monitoring: "${reason}"`
      : 'Citizen consumer receipt escalated for field monitoring investigation'

    pills.push({ label: 'Evaluation', value: 'Escalated' })
    if (count > 0) pills.push({ label: 'Flagged Items', value: `${count}` })
    return { summary, pills, rawJson }
  }

  if (action === 'report.automatically_assessed') {
    const category = typeof safeMeta.category === 'string' ? titleCase(safeMeta.category) : 'Receipt Scan'
    const count = safeMeta.item_count ? Number(safeMeta.item_count) : 0
    const summary = `Automated OCR receipt analysis classified submission as ${category}${count > 0 ? ` (${count} items scanned)` : ''}`
    pills.push({ label: 'Category', value: category })
    return { summary, pills, rawJson }
  }

  // 5. Field Inspections & Monitoring
  if (action === 'field_verification.requested') {
    const summary = 'Dispatched directive for on-site field officer verification visit'
    return { summary, pills, rawJson }
  }

  if (action === 'field_verification.released') {
    const summary = 'Assigned verification task released to field officer mobile application'
    return { summary, pills, rawJson }
  }

  if (action === 'field_verification.completed') {
    const recordId = safeMeta.monitoring_record_id ? `#${safeMeta.monitoring_record_id}` : ''
    const summary = `Field officer completed on-site inspection visit${recordId ? ` (Monitoring Record ${recordId})` : ''}`
    if (recordId) pills.push({ label: 'Monitoring Record', value: recordId })
    return { summary, pills, rawJson }
  }

  if (action === 'monitoring_record.accepted') {
    const summary = 'Field monitoring inspection visit accepted into official registry'
    return { summary, pills, rawJson }
  }

  if (action === 'gis.visit_locations_viewed') {
    const week = typeof safeMeta.week === 'string' ? safeMeta.week : ''
    const summary = week
      ? `Evaluator accessed GPS location tracking evidence for monitoring week ${week}`
      : 'Evaluator accessed field officer GPS location tracking data'

    if (week) pills.push({ label: 'Monitoring Week', value: week })
    return { summary, pills, rawJson }
  }

  // 6. SRP Bulletins
  if (action === 'srp.imported') {
    const count = safeMeta.inserted ? Number(safeMeta.inserted) : 0
    const date = typeof safeMeta.effective_date === 'string' ? safeMeta.effective_date : ''
    const src = typeof safeMeta.source_reference === 'string' ? safeMeta.source_reference : ''
    const summary = `Imported ${count} SRP bulletin commodity prices${date ? ` effective ${date}` : ''}${src ? ` (${src})` : ''}`

    if (count > 0) pills.push({ label: 'Imported Commodities', value: `${count} items` })
    if (date) pills.push({ label: 'Effective Date', value: date })
    if (src) pills.push({ label: 'Source Ref', value: src })
    return { summary, pills, rawJson }
  }

  if (action === 'srp.revision_created') {
    const src = typeof safeMeta.source_reference === 'string' ? safeMeta.source_reference : ''
    const date = typeof safeMeta.effective_date === 'string' ? safeMeta.effective_date : ''
    const summary = `Published revised SRP commodity bulletin${src ? ` (${src})` : ''}${date ? ` effective ${date}` : ''}`

    if (src) pills.push({ label: 'Source Order', value: src })
    if (date) pills.push({ label: 'Effective Date', value: date })
    return { summary, pills, rawJson }
  }

  // 7. User & Security
  if (action === 'user.created') {
    const role = typeof safeMeta.role === 'string' ? titleCase(safeMeta.role) : 'Officer'
    const active = safeMeta.is_active !== false
    const summary = `Created new system user account with role "${role}" (${active ? 'Active' : 'Pending'})`
    pills.push({ label: 'Role', value: role })
    pills.push({ label: 'Status', value: active ? 'Active' : 'Inactive' })
    return { summary, pills, rawJson }
  }

  if (action === 'user.updated') {
    const fields = Array.isArray(safeMeta.changed_fields)
      ? safeMeta.changed_fields.map((field) => titleCase(String(field))).join(', ')
      : ''
    const summary = fields
      ? `Updated user account profile: ${fields}`
      : 'Updated user account profile settings'

    if (fields) pills.push({ label: 'Modified Fields', value: fields })
    return { summary, pills, rawJson }
  }

  if (action === 'user.password_reset') {
    return { summary: 'Generated credential reset instructions for user account', pills, rawJson }
  }

  if (action === 'auth.reauthenticated') {
    return { summary: 'Officer confirmed identity with password re-check before sensitive action', pills, rawJson }
  }

  // Generic Smart Fallback: never show raw JSON as primary text!
  const keys = Object.keys(safeMeta)
  if (keys.length === 0) {
    return {
      summary: `Action completed successfully: ${titleCase(action)}`,
      pills,
      rawJson,
    }
  }

  // Build clean pills from simple key-value pairs
  for (const key of keys) {
    const val = safeMeta[key]
    if (val != null && typeof val !== 'object') {
      pills.push({ label: titleCase(key), value: String(val) })
    }
  }

  const summary = `${titleCase(action)} logged with ${keys.length} recorded ${keys.length === 1 ? 'parameter' : 'parameters'}`
  return { summary, pills, rawJson }
}
