export type AdminRole = 'super_admin' | 'dti_evaluator' | 'field_officer'

export interface AdminUser {
  id: number
  name: string
  email: string
  role: AdminRole
}

export interface AdminOverviewRecord {
  stores: number
  pending_reports: number
  /** Absent on a backend that predates the count; the dashboard then shows it as unavailable. */
  active_srp_bulletins?: number
  active_emergencies: number | null
  recent_stores?: Array<Pick<StoreRecord, 'id' | 'store_name' | 'dti_sec_number' | 'address' | 'is_active'>>
  availability?: {
    regulatory_emergencies: boolean
  }
}

export interface CurrentRepresentative { name: string; title: 'Owner' | 'Manager'; updated_at: string }

export interface StoreRecord {
  current_representative?: CurrentRepresentative | null
  id: number
  dti_sec_number?: string | null
  store_name: string
  owner_name?: string | null
  address: string
  latitude: number
  longitude: number
  is_active: boolean
  is_verified: boolean
  is_public: boolean
  recidivism_index?: number
  vendor_user_id?: number | null
  image_path?: string | null
}

/** An accepted visit in the selected monitoring week. Coordinates are present only when the payload says `locations`. */
export interface GisVisit {
  id: number
  finalized_at: string
  officer_name: string | null
  is_routine: boolean
  protocol_mode: string | null
  latitude?: number
  longitude?: number
  accuracy_meters?: number
}

/** A commodity's price at one store in the selected week, with the reference captured on that visit. */
export interface GisPrice {
  commodity: string
  commodity_name: string
  unit: string | null
  monitoring_record_id: number
  recorded_price: number
  reference_value: number | null
  reference_type: string | null
  reference_status: string | null
  variance_percent: number | null
  is_anomaly: boolean
  finding_basis?: 'standard_srp' | 'emergency_ceiling' | 'previous_price_spike' | null
}

export interface GisAnomalySummary {
  open_count: number
  max_risk_score: number
  highest_severity: 'critical' | 'high' | 'medium' | 'low' | null
  signal_types: string[]
  in_spatial_cluster: boolean
}

export interface AnomalyCluster {
  id: number
  commodity_name: string | null
  unit: string | null
  risk_score: number
  severity: 'critical' | 'high' | 'medium' | 'low'
  center_lat: number | null
  center_lng: number | null
  radius_meters: number
  member_store_ids: number[]
  member_store_names: string[]
  average_flagged_price: number | null
  summary_reason: string
}

export interface GisStoreRecord extends StoreRecord {
  has_prior_routine_visit: boolean
  verification_required: boolean
  visits: GisVisit[]
  prices: GisPrice[]
  anomaly_summary?: GisAnomalySummary
}

export interface GisMonitoringPayload {
  /** `key` is the week's Manila Monday and `ends_on` its Sunday, both YYYY-MM-DD; compare and label weeks by these. */
  week: { key: string; ends_on: string; starts_at: string; ends_at: string; timezone: string; is_current: boolean }
  locations: boolean
  weeks: string[]
  stores: GisStoreRecord[]
  anomaly_clusters?: AnomalyCluster[]
}

export type ManagedUserRole = 'field_officer' | 'vendor'

export interface ManagedUserRecord {
  id: number
  name: string
  email: string
  role: ManagedUserRole
  is_active: boolean
  created_at: string
  stores: Array<{ id: number; store_name: string }>
}

export interface ManagedUserPage {
  records: ManagedUserRecord[]
  pagination: {
    current_page: number
    last_page: number
    per_page: number
    total: number
    from: number | null
    to: number | null
  }
  counts: {
    total: number
    field_officer: number
    vendor: number
    inactive: number
    pending_registrations?: number
  }
}

export interface MonitoringRecordItem {
  id: number
  srp_id: number
  recorded_price: number | string
  baseline_price: number | string
  previous_price?: number | string | null
  variance_percent: number | null
  is_anomaly: boolean
  previous_price_variance_percent?: number | null
  is_previous_price_spike?: boolean
  finding_basis?: 'standard_srp' | 'emergency_ceiling' | 'previous_price_spike' | null
  reference_status?: string | null
  reference_type?: string | null
  reference_label?: string | null
  reference_value?: number | string | null
  reference_source?: string | null
  reference_effective_date?: string | null
  bulletin?: { id: number; commodity_name: string; unit: string | null; baseline_price: number | string }
  /** Detail only: DTI's decision on this product (no action, or a notice closure). */
  finding?: ItemFinding | null
}

export interface MonitoringRecordRecord {
  id: number
  client_uuid: string
  status: string
  finalized_at: string
  received_at: string
  started_at?: string
  protocol_mode?: 'standard' | 'emergency' | null
  protocol_reference?: string | null
  client_version?: string | null
  field_verification_request_id?: number | null
  representative_name: string
  representative_title?: string | null
  sync_source: 'online' | 'offline_queue'
  latitude?: number | string | null
  longitude?: number | string | null
  location_accuracy_meters?: number | string | null
  location_captured_at?: string | null
  items_count?: number
  anomaly_count: number
  unavailable_reference_count?: number
  officer: { id: number; name: string; email: string }
  store: { id: number; store_name: string; address: string; dti_sec_number?: string | null; owner_name?: string | null; vendor_user_id?: number | null }
  items: MonitoringRecordItem[]
  /** Flagged products with an available reference that DTI has not decided yet. */
  undecided_item_ids?: number[]
  /** The visit's draft, issued, or answered notice, if any (one at a time). */
  open_notice?: NoticeSummary | null
  /** Detail only: notices from this visit that left DTI or are still open. */
  notices?: NoticeSummary[]
  verification_request?: {
    id: number
    status: string
    report?: { id: number; report_reference: string; status: string } | null
  } | null
}

export interface MonitoringRecordPage {
  data: MonitoringRecordRecord[]
  current_page: number
  last_page: number
  per_page: number
  total: number
  from: number | null
  to: number | null
}

export interface MonitoringEstablishmentSummary {
  id: number
  dti_sec_number?: string | null
  store_name: string
  owner_name?: string | null
  address: string
  is_active: boolean
  is_verified: boolean
  completed_records_count: number
  records_with_observations_count: number
  open_verification_requests_count: number
  routine_status?: 'due' | 'completed'
  weekly_routine_status: 'not_yet_monitored' | 'monitored_this_week'
  has_prior_routine_monitoring: boolean
  latest_routine_monitoring_at: string | null
  verification_task_status: 'none' | 'open' | 'claimed'
  verification_claimant: { id: number; name: string; email: string } | null
  latest_monitoring_at: string | null
  latest_record_id: number | null
  latest_protocol_mode: 'standard' | 'emergency' | null
  latest_officer?: { id: number; name: string; email: string } | null
  latest_result: 'with_observations' | 'reference_unavailable' | 'no_observations' | 'never_monitored'
  image_path?: string | null
}

export interface MonitoringWorkspace {
  monitoring_week: { timezone: 'Asia/Manila'; starts_at: string; ends_at: string }
  monitoring_period?: { cadence: 'weekly' | 'daily'; timezone: 'Asia/Manila'; starts_at: string; ends_at: string; protocol_mode: 'standard' | 'emergency'; declaration_reference: string | null }
  weekly_summary: {
    total_establishments: number
    not_yet_monitored: number
    monitored_this_week: number
    verification_required: number
  }
  routine_summary?: {
    total_establishments: number
    due: number
    completed: number
    additional_visits: number
  }
  establishments: {
    data: MonitoringEstablishmentSummary[]
    current_page: number
    last_page: number
    per_page: number
    total: number
    from: number | null
    to: number | null
  }
}

export interface MonitoringEstablishmentProfile {
  store: StoreRecord
  completed_records_count: number
  records_with_observations_count: number
  open_verification_requests_count: number
  monitoring_week: MonitoringWorkspace['monitoring_week']
  monitoring_period?: { cadence: 'weekly' | 'daily'; timezone: 'Asia/Manila'; starts_at: string; ends_at: string; protocol_mode: 'standard' | 'emergency'; declaration_reference: string | null }
  weekly_routine_status: MonitoringEstablishmentSummary['weekly_routine_status']
  routine_status?: 'due' | 'completed'
  has_prior_routine_monitoring: boolean
  latest_routine_monitoring_at: string | null
  latest_routine_record: MonitoringRecordRecord | null
  verification_task_status: 'none' | 'open' | 'claimed'
  verification_claimant: { id: number; name: string; email: string } | null
  latest_record: MonitoringRecordRecord | null
  period_completed_records_count?: number
  period_records_with_observations_count?: number
  /** Items captured with no available reference in the selected period (never flagged). */
  period_unavailable_reference_count?: number
  period_commodities_count?: number
  monitored_commodities: Array<{
    selector: `key:${string}` | `srp:${number}`
    commodity_name: string
    unit: string | null
  }>
}

export interface MonitoringPriceHistoryRow {
  id: number
  monitoring_record_id: number
  monitoring_date: string
  protocol_mode?: 'standard' | 'emergency' | null
  protocol_reference?: string | null
  commodity_name?: string | null
  unit?: string | null
  reference_status?: string | null
  reference_type?: string | null
  reference_label?: string | null
  reference_value?: number | string | null
  reference_source?: string | null
  reference_effective_date?: string | null
  recorded_price: number | string
  difference: number | string | null
  variance_percent: number | null
  is_anomaly: boolean
  previous_price?: number | string | null
  previous_price_variance_percent?: number | null
  is_previous_price_spike?: boolean
  finding_basis?: 'standard_srp' | 'emergency_ceiling' | 'previous_price_spike' | null
}

export interface MonitoringPriceHistoryPage {
  data: MonitoringPriceHistoryRow[]
  current_page: number
  last_page: number
  per_page: number
  total: number
  from: number | null
  to: number | null
}

export type MonitoringPeriodPreset = 'this_week' | 'last_4_weeks' | 'this_month' | 'last_month' | 'all_time' | 'custom'

export interface MonitoringPeriodFilter {
  period?: MonitoringPeriodPreset
  date_from?: string
  date_to?: string
}

export interface MonitoringFindingItem {
  id: number
  monitoring_record_id: number
  finalized_at: string
  officer_name: string
  commodity_name: string
  unit: string | null
  recorded_price: number | string
  reference_value: number | string | null
  difference: number | string | null
  variance_percent: number | null
  is_anomaly?: boolean
  previous_price?: number | string | null
  previous_price_variance_percent?: number | null
  is_previous_price_spike?: boolean
  finding_basis?: 'standard_srp' | 'emergency_ceiling' | 'previous_price_spike' | null
  protocol_mode?: 'standard' | 'emergency' | null
  reference_label?: string | null
  reference_source?: string | null
  /** DTI's decision on this product, if any. */
  decision?: 'no_action' | ItemDecision | null
  decision_reason?: string | null
  decided_by_name?: string | null
  decided_at?: string | null
  /** The newest notice citing this product that left DTI or is open. */
  notice?: NoticeSummary | null
}

export interface MonitoringFindingsPage {
  data: MonitoringFindingItem[]
  current_page: number
  last_page: number
  per_page: number
  total: number
  from: number | null
  to: number | null
}

export interface FieldVerificationRequestRecord {
  id: number
  source_type?: 'complaint' | 'supervisor_directive'
  status: 'open' | 'claimed' | 'completed' | 'cancelled'
  reason: string
  requested_at: string
  claimed_at?: string | null
  completed_at?: string | null
  cancelled_at?: string | null
  store: { id: number; store_name: string; address: string; dti_sec_number?: string | null; owner_name?: string | null; vendor_user_id?: number | null }
  report?: { id: number; report_reference: string; status: string } | null
  claimant?: { id: number; name: string; email: string } | null
  monitoring_record?: { id: number } | null
}

export interface FieldVerificationRequestPage {
  data: FieldVerificationRequestRecord[]
  current_page: number
  last_page: number
  per_page: number
  total: number
  from: number | null
  to: number | null
}

export interface FieldVerificationRequestActionRecord {
  id: number
  source_type?: 'complaint' | 'supervisor_directive'
  status: 'open' | 'claimed' | 'completed' | 'cancelled'
  reason: string
  store_id: number
  claimed_by: number | null
  requested_at: string
  claimed_at: string | null
  completed_at: string | null
  cancelled_at: string | null
  report_state?: { status: string; category: ConsumerReportFilter } | null
}

/**
 * Backend-owned categories separate automatic detection from confirmed DTI findings.
 */
export type ConsumerReportFilter = 'all' | 'to_review' | 'with_officer' | 'violations' | 'confirmed_findings' | 'no_violation' | 'rejected'

export interface ConsumerReportRecord {
  id: number
  report_reference: string
  status: string
  category?: ConsumerReportFilter
  automatic_assessment_json?: {
    category: 'violations' | 'no_violation' | 'to_review'
    assessed_at: string
    reasons: string[]
    items: Array<{ item_id: number; reliable: boolean; reasons: string[]; reference: ItemPriceReference }>
  } | null
  store_name?: string
  submitted_at: string
  has_consumer_edits?: boolean
  consumer_confirmed_json?: Record<string, unknown> | null
  raw_ocr_json: Record<string, unknown> | null
  evaluator_confirmed_json: Record<string, unknown> | null
  evidence_available: boolean
  /** false on queue rows, whose stored files were not checked; detail and decision responses verify. */
  evidence_verified?: boolean
  evidence_summary?: {
    capture_mode: string
    processing_status: string
    asset_count: number
    continuity?: string | null
    merchant?: string | null
  } | null
  items?: ConsumerReportItemRecord[]
  /** The receipt's own transaction date, which governs which reference applies. */
  observed_at?: string | null
  protocol?: { mode: 'standard' | 'emergency'; reference?: string | null }
  above_reference_count?: number
  verification_request?: {
    id: number
    status: 'open' | 'claimed' | 'completed' | 'cancelled'
    reason: string
    store_id: number
    claimed_by: number | null
    requested_at: string
    claimed_at: string | null
    completed_at: string | null
    cancelled_at: string | null
  } | null
}

export interface ConsumerReportItemRecord {
  id: number
  sequence: number
  raw_text?: string | null
  item_name?: string | null
  quantity?: string | null
  unit?: string | null
  observed_price?: string | number | null
  unit_price?: string | number | null
  line_total?: string | number | null
  uncertain_fields?: string[] | null
  section?: number | null
  possible_duplicate_of?: number | null
  ocr_confidence?: number | null
  srp_id?: number | null
  commodity_key?: string | null
  commodity_name?: string | null
  evaluator_decision_json?: Record<string, unknown> | null
  consumer_correction?: {
    original: Record<string, unknown>
    edited: Record<string, unknown>
    fields_changed: string[]
    edited_at: string
  } | null
  is_consumer_edited?: boolean
  reference?: ItemPriceReference
}

/**
 * The regulatory reference that applied to one receipt line on the purchase date, and the arithmetic
 * comparison against it. `is_above_reference` is a computed fact, not a finding: a DTI evaluator
 * still decides whether a violation occurred.
 */
export interface ItemPriceReference {
  status: 'available' | 'unavailable'
  type?: 'standard_srp' | 'emergency_ceiling' | null
  label?: string | null
  value?: number | null
  source?: string | null
  effective_date?: string | null
  version?: string | null
  commodity_key?: string | null
  commodity_name?: string | null
  receipt_unit_price?: number | null
  peso_difference?: number | null
  percent_difference?: number | null
  /** null when either side is unknown — never a false "within reference". */
  is_above_reference?: boolean | null
  auto_matched?: boolean
  /**
   * Ranked alternatives when the automatic match was not confident.
   * `commodity_key` is nullable because `srp_bulletins.commodity_key` is: a keyless candidate
   * cannot resolve a regulatory reference, so the selector must not offer it as choosable.
   */
  match_candidates?: Array<{
    id: number
    commodity_key: string | null
    commodity_name: string
    package_size?: string
    match_score: number
    match_level?: string
  }>
}

export interface ReceiptEvidenceAssetRecord {
  id: number
  kind: string
  sequence: number
  mime_type: string
  size_bytes: number
  sha256: string
  metadata: Record<string, unknown> | null
  attempt_number?: number
  is_current?: boolean
}

export interface ReceiptExtractionItemResult {
  sequence: number
  item_name?: string | null
  raw_text?: string | null
  quantity?: number | null
  unit_price?: number | null
  line_total?: number | null
  uncertain_fields?: string[] | null
  section?: number | null
  possible_duplicate_of?: number | null
}

export interface ReceiptExtractionAmountLine {
  description?: string | null
  kind?: string
  direction?: 'add' | 'subtract'
  amount?: string | null
  source_line?: string | null
  uncertain?: boolean
}

/** Validated structured extraction stored in `processing_result_json` (Admin-only; every value read-only). */
export interface ReceiptExtractionResult {
  status?: string
  reason_code?: string | null
  items?: ReceiptExtractionItemResult[]
  /** Per-item validator reasons, e.g. `{ line_total: 'inconsistent_source' }`; an empty list when there are none. */
  item_flags?: Array<Record<string, string> | unknown[]>
  rejected_item_lines?: string[]
  transaction_date?: string | null
  receipt_number?: string | null
  subtotal?: string | null
  subtotal_uncertain?: boolean
  discounts?: ReceiptExtractionAmountLine[]
  adjustments?: ReceiptExtractionAmountLine[]
  total?: string | null
  total_uncertain?: boolean
  reconciliation?: { status?: string; checks?: Record<string, string>; items_sum?: string | null; duplicates_are_likely_genuine?: boolean } | null
  evidence_assessment?: { legibility?: string; is_receipt?: boolean; problems?: string[]; total_region_visible?: boolean | null } | null
  merchant?: { status?: string; display_name?: string | null; uncertain?: boolean } | null
  warnings?: Array<{ code: string; message: string }>
  engine?: { provider?: string; model?: string; route?: string; thinking_level?: string; image_resolution?: string; duration_ms?: number } | null
  [key: string]: unknown
}

export interface ReceiptEvidenceManifest {
  capture_mode: string
  processing_status: string
  continuity: Record<string, unknown> | null
  merchant: Record<string, unknown> | null
  processing_result?: Record<string, unknown> | null
  assets: ReceiptEvidenceAssetRecord[]
}

export interface AuditRecord {
  id: number
  actor_id?: number | null
  action: string
  subject_type: string
  subject_id?: number
  metadata: Record<string, unknown>
  created_at: string
}

export interface RegulatoryEmergencyCandidateObservation {
  item_id: number
  store_name: string
  finalized_at: string
  recorded_price: number
  monitoring_record_id: number
}

export interface RegulatoryEmergencyCandidate {
  id: number
  commodity_key: string
  minimum_price: number
  maximum_price: number
  observed_average_price: number
  computed_apc_price: number
  observation_count: number
  establishment_count: number
  /** The candidate's own source week (inclusive Manila dates); it may be earlier than the declaration's cutoff week. */
  source_week?: { starts_on: string; ends_on: string } | null
  source_observations?: RegulatoryEmergencyCandidateObservation[]
}

/** A covered product with no usable routine observation: its SRP is held as the Price Freeze ceiling. */
export interface RegulatoryEmergencySrpFallback {
  commodity_key: string
  commodity_name: string
  unit: string | null
  srp_id: number
  srp_price: number
}

export interface OfficialPriceRecord {
  id: number
  regulatory_emergency_id?: number
  commodity_key: string
  price_type: string
  authoritative_price: number
  effective_from: string
  effective_until?: string | null
  source_reference: string
}

export interface RegulatoryEmergencyRecord {
  id: number
  location: string
  declaration_reference: string
  starts_on: string
  ends_on: string | null
  ended_at?: string | null
  status: 'draft' | 'active' | 'ended' | 'cancelled'
  effective_state: 'draft' | 'in_effect' | 'ended' | 'cancelled' | string
  activation_lock_held?: boolean
  can_release_expired_lock?: boolean
  preparation_hash?: string | null
  source_week: {
    timezone: string
    starts_at: string
    ends_at: string
    starts_on?: string
    ends_on?: string
  }
  candidates: RegulatoryEmergencyCandidate[]
  srp_fallbacks?: RegulatoryEmergencySrpFallback[]
  official_prices?: OfficialPriceRecord[]
}

export type RegulatoryEmergencySummary = Pick<RegulatoryEmergencyRecord,
  'id' | 'location' | 'declaration_reference' | 'starts_on' | 'ends_on' | 'ended_at'
  | 'status' | 'effective_state' | 'preparation_hash' | 'official_prices' | 'activation_lock_held' | 'can_release_expired_lock'>

export interface SrpRecord {
  id: number
  commodity_name: string
  image_path?: string | null
  unit: string | null
  baseline_price: number
  effective_date: string
  source_reference: string | null
}

export type LegalNoticeState = 'draft' | 'issued' | 'response_received' | 'closed' | 'cancelled'
export interface LegalNoticeRecord {
  id: number
  monitoring_record_id: number
  notice_type: 'LOI' | 'SCO'
  status: LegalNoticeState
  control_number?: string | null
  delivery_state: 'not_recorded' | 'received' | 'refused' | 'failed'
  due_date_timestamp?: string | null
  issued_at?: string | null
  updated_at: string
  intended_delivery_method?: 'portal' | 'email_and_hand_copy' | 'hand_copy' | null
  internal_justification?: string | null
  source_snapshot: {
    monitoring_record_number?: string; monitoring_date?: string; store?: { store_name?: string; address?: string; owner_name?: string | null }; items: Array<Record<string, unknown>>
    /** No-action triage on cited items before this notice, frozen when it was drafted. */
    prior_triage?: Array<{ item_id: number; reason: string | null; decided_by: number | null; decided_by_name: string | null; decided_at: string | null }>
  }
  draft_payload: { recipient_name?: string | null; recipient_title?: string | null; recipient_email?: string | null; address?: string | null; reason?: string | null; legal_bases?: string[]; linked_vendor_user_id?: number | null; registered_owner_name?: string | null }
  store?: { id: number; store_name: string; address: string }
  preparer?: { id: number; name: string } | null
  attachments?: Array<{ id: number; kind: string; category?: string | null; original_name: string; mime_type: string; size_bytes: number; sha256: string }>
  readiness: Record<string, boolean>
  policy: {
    status: 'LEGAL_POLICY_AVAILABLE' | 'LEGAL_POLICY_UNAVAILABLE'; policy_version: string | null; reasons?: string[]; legal_bases?: string[]; required_fields?: string[]
    /** The reason and legal bases the cited products support; null when they are not one known kind. */
    derived?: { reason: string; legal_bases: string[] } | null
    /** Each approved legal basis mapped to its group: applicable_law, penalty_procedure or other_law. */
    basis_groups?: Record<string, string>
  }
  overdue?: boolean
  closed_at?: string | null
  cancelled_at?: string | null
  preceding_notice_id?: number | null
  vendor_user_id?: number | null
  /** Draft whose store's vendor link changed since it was prepared; the recipient must be confirmed before issue. */
  recipient_review_required?: boolean
  /** Issued before deadline rules were recorded; handled offline only. */
  legacy?: boolean
  can_escalate?: boolean
  response_text?: string | null
  response_reason_category?: string | null
  response_certified_at?: string | null
  response_received_at?: string | null
  response_channel?: 'portal' | 'email' | 'paper' | null
  /** Who signs this notice type now, and whether an e-signature image is available to apply. */
  signatory?: { name: string | null; office: string | null; has_signature: boolean }
  /** Frozen at issue: who signed and whether the e-signature was stamped. */
  signatory_snapshot?: { name: string | null; office: string | null; signature_applied: boolean; signature_sha256: string | null } | null
  /** Issue response only: whether the vendor email notification was queued. */
  notification?: 'queued' | 'failed' | 'not_applicable'
  /** DTI's recorded result when the notice was closed or withdrawn. */
  outcome?: LegalNoticeOutcome | null
  outcome_reason?: string | null
  /** An unanswered portal notice that is unopened or past its deadline can be followed up with a reminder. */
  can_remind?: boolean
  /** The store's current registered owner (the addressee rule). */
  registered_owner_name?: string | null
  /** The store's current linked vendor account; portal issue needs one. */
  linked_vendor_user_id?: number | null
}

export type LegalNoticeOutcome = 'explanation_accepted' | 'no_violation' | 'violation_confirmed' | 'partially_confirmed' | 'escalated_to_sco' | 'withdrawn'
export type ItemDecision = 'confirmed' | 'not_confirmed'
/** A notice summary shown read-only next to a monitoring visit or observation. */
export interface NoticeSummary {
  id: number
  notice_type: 'LOI' | 'SCO'
  status: LegalNoticeState
  control_number?: string | null
  outcome?: LegalNoticeOutcome | null
  delivery_state?: string | null
  due_date_timestamp?: string | null
  response_received_at?: string | null
  overdue?: boolean
}
export interface ItemFinding { decision: 'no_action' | ItemDecision; reason: string | null; decided_at: string | null; decider?: { id: number; name: string } | null }

export interface LegalSignatoryRecord {
  name: string | null
  office: string | null
  source: 'settings' | 'environment'
  has_signature: boolean
  updated_at: string | null
  updated_by: string | null
}

export interface StoreMessageRecord {
  id: number
  sender_side: 'dti' | 'vendor'
  sender_name?: string | null
  vendor_user_id: number
  /** The vendor this message was exchanged with (admin view only). */
  vendor_name?: string | null
  body: string | null
  read_at: string | null
  created_at: string
  edited_at?: string | null
  /** Set when the vendor deleted the message; the server then returns no body or attachment. */
  deleted_at?: string | null
  /** True for a DTI message the signed-in staff member sent and may still edit or delete. */
  can_modify?: boolean
  attachment: { name: string; mime: string; size: number } | null
}

export interface ConversationSummary {
  id: number
  store_name: string
  address: string
  image_path?: string | null
  linked: boolean
  vendor: { id: number; name: string; email: string; is_active: boolean } | null
  unread_count: number
  open_notice_count: number
  last_message: { sender_side: 'dti' | 'vendor'; created_at: string; preview: string | null } | null
}

export interface ConversationNotice {
  id: number
  notice_type: 'LOI' | 'SCO'
  control_number: string | null
  status: LegalNoticeState
  delivery_state: LegalNoticeRecord['delivery_state']
  intended_delivery_method?: LegalNoticeRecord['intended_delivery_method']
  preceding_notice_id: number | null
  created_at: string
  issued_at: string | null
  delivered_at: string | null
  due_date_timestamp: string | null
  response_received_at: string | null
  response_text?: string | null
  response_reason_category?: string | null
  response_channel?: string | null
  response_certified_at?: string | null
  closed_at: string | null
  cancelled_at: string | null
}

export interface ConversationThread {
  store: Pick<ConversationSummary, 'id' | 'store_name' | 'address' | 'linked' | 'vendor' | 'image_path'>
  messages: StoreMessageRecord[]
  /** Older messages exist before the first one returned. */
  has_more: boolean
  notices: ConversationNotice[]
  eligible_records: Array<{ id: number; client_uuid: string; finalized_at: string | null; eligible_item_count: number }>
}

export interface VendorInvitationRecord {
  id: number
  email: string
  status: 'pending' | 'accepted' | 'expired' | 'cancelled'
  expires_at: string
  created_at: string
  is_expired: boolean
  store: { id: number; store_name: string } | null
  inviter: { id: number; name: string } | null
}

export interface VendorRegistrationRecord {
  id: number
  store_name: string
  owner_name: string
  dti_sec_number: string
  address: string
  latitude: number
  longitude: number
  image_path: string | null
  status: 'pending' | 'approved' | 'rejected'
  review_reason: string | null
  submitted_at: string | null
  reviewed_at: string | null
  user: { id: number; name: string; email: string; is_active: boolean } | null
  reviewer: { id: number; name: string } | null
  approved_store: { id: number; store_name: string; address: string; dti_sec_number?: string | null } | null
}

export interface LegalNoticePage {
  data: LegalNoticeRecord[]
  current_page: number
  last_page: number
  per_page: number
  total: number
  from: number | null
  to: number | null
}

export interface MonitoringMatrixCommodity {
  id: number
  commodity_name: string
  unit: string | null
  category: string
  regulatory_classification: string
  srp: number
}

export interface MonitoringMatrixEstablishment {
  store_id: number
  store_name: string
  monitoring_date: string
  monitoring_date_formatted: string
  prices: Record<number, { recorded_price: number; is_anomaly: boolean }>
}

export interface MonitoringMatrixWeek {
  week_number: number
  week_key: string
  week_label: string
  starts_at: string
  ends_at: string
  establishments: MonitoringMatrixEstablishment[]
}

export interface MonitoringMatrixData {
  period: string
  date_range: { from: string | null; to: string | null }
  commodities: MonitoringMatrixCommodity[]
  weeks: MonitoringMatrixWeek[]
  generated_at: string
}


export interface MonitoringImportCatalogStore {
  id: number
  store_name: string
  address: string | null
  dti_sec_number?: string | null
}

export interface MonitoringImportCatalogCommodity {
  id: number
  commodity_name: string
  unit: string | null
  category: string
  regulatory_classification: string
  baseline_price: number
  commodity_key?: string | null
}

export interface MonitoringImportCatalogAlias {
  id: number
  alias_name: string
  srp_bulletin_id: number
}

export interface MonitoringImportCatalogOfficer {
  id: number
  name: string
  email: string
  role: string
}

export interface MonitoringImportCatalog {
  stores: MonitoringImportCatalogStore[]
  commodities: MonitoringImportCatalogCommodity[]
  aliases: MonitoringImportCatalogAlias[]
  officers: MonitoringImportCatalogOfficer[]
}

export interface MonitoringImportNewStore {
  temp_key: string
  store_name: string
  address?: string
}

export interface MonitoringImportNewCommodity {
  temp_key: string
  commodity_name: string
  unit: string | null
  category: string
  regulatory_classification: string
  baseline_price: number
}

export interface MonitoringImportLearnedAlias {
  alias_name: string
  srp_id?: number
  commodity_temp_key?: string
}

export interface MonitoringImportVisitItem {
  srp_id?: number
  commodity_temp_key?: string
  recorded_price: number
}

export interface MonitoringImportVisitPayload {
  store_id?: number
  store_temp_key?: string
  monitoring_date: string
  officer_user_id?: number
  representative_name?: string
  items: MonitoringImportVisitItem[]
}

export interface MonitoringImportRequestPayload {
  duplicate_mode: 'merge' | 'skip'
  officer_user_id?: number
  new_stores: MonitoringImportNewStore[]
  new_commodities: MonitoringImportNewCommodity[]
  learned_aliases: MonitoringImportLearnedAlias[]
  visits: MonitoringImportVisitPayload[]
}

export interface MonitoringImportResultSummary {
  created_visits: number
  merged_visits: number
  skipped_visits: number
  total_items_recorded: number
  flagged_anomalies: number
  created_stores: number
  created_commodities: number
  learned_aliases: number
}

export type AnomalySeverity = 'critical' | 'high' | 'medium' | 'low'
export type AnomalyTriageStatus = 'open' | 'under_review' | 'verification_dispatched' | 'escalated_legal' | 'dismissed'
export type AnomalySourceChannel = 'field_monitoring' | 'consumer_receipt' | 'cross_source' | 'spatial_cluster' | 'telemetry'
export type AnomalyDismissOutcome = 'false_positive_ocr' | 'legitimate_market_adjustment' | 'packaging_unit_mismatch' | 'resolved_superseded' | 'other'
export type AnomalyDeduplicateMode = 'none' | 'latest_item'

export interface AnomalyScoreComponent {
  code: string
  label: string
  points: number
  detail: string
}

export interface AnomalySignalRecord {
  id: number
  dedup_key: string
  store_id: number | null
  srp_id: number | null
  monitoring_record_id: number | null
  consumer_report_id: number | null
  commodity_key: string | null
  commodity_name: string | null
  unit: string | null
  source_channel: AnomalySourceChannel
  source_type: string | null
  source_id: number | null
  observed_at: string
  observed_price: number | null
  reference_price: number | null
  reference_type: string | null
  historical_anchor_price: number | null
  peer_median_price: number | null
  modified_z_score: number | null
  cumulative_30d_change_percent: number | null
  risk_score: number
  severity: AnomalySeverity
  signal_types_json: string[]
  evidence_breakdown_json: Record<string, any> & { score_components?: AnomalyScoreComponent[] }
  summary_reason: string
  triage_status: AnomalyTriageStatus
  triage_outcome: string | null
  triage_notes: string | null
  triaged_by: number | null
  triaged_at: string | null
  linked_verification_request_id: number | null
  linked_legal_notice_id: number | null
  detected_at: string
  store?: Pick<StoreRecord, 'id' | 'store_name' | 'address' | 'latitude' | 'longitude' | 'dti_sec_number' | 'recidivism_index'> | null
  triager?: { id: number; name: string; email?: string } | null
  verification_request?: { id: number; status: string; claimed_by?: number | null; claimant?: { id: number; name: string } | null } | null
  legal_notice?: { id: number; control_number?: string | null; notice_type: 'LOI' | 'SCO'; status: string } | null
  consumer_report?: { id: number; report_reference: string; status: string; submitted_at?: string } | null
  monitoring_record?: { id: number; finalized_at: string; protocol_mode?: string | null; protocol_reference?: string | null } | null
}

export interface AnomalyScanRunRecord {
  id: number
  trigger_source: string
  scanned_field_items: number
  scanned_consumer_items: number
  signals_created: number
  signals_updated: number
  clusters_detected: number
  duration_ms: number
  created_at: string
}

export interface AnomalySummaryMetrics {
  active_count: number
  priority_count?: number
  unique_issue_count?: number
  open_count: number
  critical_count: number
  high_count: number
  corroborated_count: number
  cluster_count: number
  precision_metrics: {
    total_triaged: number
    confirmed_or_actioned: number
    dismissed_false_positives: number
    actionable_precision_percent: number | null
    avg_triage_hours: number | null
  }
  top_stores: Array<{
    store_id: number
    store_name: string
    open_signals: number
    max_risk_score: number
    highest_severity: AnomalySeverity
  }>
  last_scan: AnomalyScanRunRecord | null
}

export interface AnomalyPage {
  data: {
    data: AnomalySignalRecord[]
    current_page: number
    last_page: number
    per_page: number
    total: number
    from: number | null
    to: number | null
  }
  summary: AnomalySummaryMetrics
}

export interface AnomalySignalDetailPayload {
  signal: AnomalySignalRecord
  store_price_series: Array<{ date: string; price: number; is_flagged: boolean }>
  ewma_band: { available: boolean; sample_size?: number; ewma: number | null; std_dev: number | null; upper_control_limit: number | null }
  peer_distribution: Array<{ store_id: number; store_name: string; recorded_price: number; observed_at: string; is_subject_store: boolean }>
  related_signals: Array<Pick<AnomalySignalRecord, 'id' | 'commodity_name' | 'risk_score' | 'severity' | 'source_channel' | 'triage_status' | 'observed_at'>>
}
