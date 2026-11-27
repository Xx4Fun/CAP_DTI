import api from './api'
import { cached, clearResponseCache } from './responseCache'
import type { AdminOverviewRecord, AnomalyDismissOutcome, AnomalyPage, AnomalyScanRunRecord, AnomalySeverity, AnomalySignalDetailPayload, AnomalySignalRecord, AnomalySourceChannel, AnomalySummaryMetrics, AnomalyTriageStatus, AuditRecord, ConsumerReportFilter, ConsumerReportRecord, LegalSignatoryRecord, ConversationSummary, ConversationThread, StoreMessageRecord, FieldVerificationRequestActionRecord, FieldVerificationRequestPage, GisMonitoringPayload, LegalNoticePage, LegalNoticeRecord, LegalNoticeOutcome, ItemDecision, ManagedUserPage, ManagedUserRecord, ManagedUserRole, MonitoringEstablishmentProfile, MonitoringFindingsPage, MonitoringImportCatalog, MonitoringImportRequestPayload, MonitoringImportResultSummary, MonitoringMatrixData, MonitoringPeriodFilter, MonitoringPeriodPreset, MonitoringPriceHistoryPage, MonitoringRecordPage, MonitoringRecordRecord, MonitoringWorkspace, ReceiptEvidenceManifest, RegulatoryEmergencyRecord, RegulatoryEmergencySummary, SrpRecord, StoreRecord, VendorInvitationRecord, VendorRegistrationRecord } from '../types/admin'
import type { BatchSrpUpdatePayload, CreateSrpPayload, ManagedSrpRecord, SrpListFilters, SrpPage, SrpRevisionPayload, SrpRevisionPreview, UpdateSrpMetadataPayload } from '../types/adminSrp'

const data = <T>(response: { data: { data: T } }): T => response.data.data
/** Notices issued before the drafting workflow have no snapshot or payload; callers always get empty ones. */
const notice = (value: LegalNoticeRecord): LegalNoticeRecord => ({ ...value, source_snapshot: { ...value.source_snapshot, items: value.source_snapshot?.items ?? [] }, draft_payload: value.draft_payload ?? {} })

export type VendorInvitationDeliveryStatus = 'queued' | 'unavailable'

export const adminApi = {
  async getMonitoringRecords(filters: { search?: string; anomaly?: 'all' | 'yes' | 'no'; review?: 'pending'; store_id?: number; period?: MonitoringPeriodPreset; date_from?: string; date_to?: string; page?: number; per_page?: 10 | 25 | 50 } = {}): Promise<MonitoringRecordPage> {
    return data(await api.get('/admin/monitoring-records', { params: filters }))
  },
  async getMonitoringExportMatrix(filters: { search?: string; period?: MonitoringPeriodPreset; date_from?: string; date_to?: string } = {}): Promise<MonitoringMatrixData> {
    return data(await api.get('/admin/monitoring-records-matrix', { params: filters }))
  },
  async getMonitoringImportCatalog(): Promise<MonitoringImportCatalog> {
    return data(await api.get('/admin/monitoring-records-import/catalog'))
  },
  async importMonitoringRecords(payload: MonitoringImportRequestPayload): Promise<MonitoringImportResultSummary> {
    clearResponseCache()
    return data(await api.post('/admin/monitoring-records-import', payload))
  },
  async getMonitoringRecord(id: number): Promise<MonitoringRecordRecord> {
    return data(await api.get(`/admin/monitoring-records/${id}`))
  },
  async getMonitoringSignature(id: number, kind: 'officer' | 'representative'): Promise<Blob> {
    return (await api.get(`/admin/monitoring-records/${id}/signatures/${kind}`, { responseType: 'blob' })).data
  },
  async getMonitoringEstablishments(filters: { search?: string; routine_status?: 'all' | 'due' | 'completed'; weekly_status?: 'all' | 'not_yet_monitored' | 'monitored_this_week'; additional_task?: 'all' | 'verification_required'; observation?: 'all' | 'with_observations' | 'reference_unavailable' | 'no_observations'; page?: number; per_page?: 10 | 25 | 50 } = {}): Promise<MonitoringWorkspace> {
    return data(await api.get('/admin/monitoring-establishments', { params: filters }))
  },
  async getMonitoringEstablishment(storeId: number, filters?: MonitoringPeriodFilter): Promise<MonitoringEstablishmentProfile> {
    const url = `/admin/monitoring-establishments/${storeId}`
    const response = filters && Object.keys(filters).length > 0 ? await api.get(url, { params: filters }) : await api.get(url)
    return data(response)
  },
  async getMonitoringPriceHistory(storeId: number, filters: { commodity?: `key:${string}` | `srp:${number}`; period?: MonitoringPeriodPreset; date_from?: string; date_to?: string; page?: number; per_page?: 10 | 25 | 50 } = {}): Promise<MonitoringPriceHistoryPage> {
    return data(await api.get(`/admin/monitoring-establishments/${storeId}/price-history`, { params: filters }))
  },
  async getMonitoringFindings(storeId: number, filters: { period?: MonitoringPeriodPreset; date_from?: string; date_to?: string; page?: number; per_page?: 10 | 25 | 50 } = {}): Promise<MonitoringFindingsPage> {
    try {
      return data(await api.get(`/admin/monitoring-establishments/${storeId}/findings`, { params: filters }))
    } catch (err: any) {
      if (err.response?.status === 404) {
        return { data: [], current_page: 1, last_page: 1, per_page: filters.per_page ?? 10, total: 0, from: null, to: null }
      }
      throw err
    }
  },
  async getFieldVerificationRequests(filters: { search?: string; status?: 'all' | 'open' | 'claimed' | 'completed' | 'cancelled'; store_id?: number; page?: number; per_page?: 10 | 25 | 50 } = {}): Promise<FieldVerificationRequestPage> {
    return data(await api.get('/admin/verification-requests', { params: filters }))
  },
  async requestFieldVerification(reportId: number, payload: { reason: string; field_officer_id: number }): Promise<FieldVerificationRequestActionRecord> {
    return data(await api.post(`/admin/reports/${reportId}/verification-request`, payload))
  },
  async createAdditionalVisit(storeId: number, payload: { reason: string; field_officer_id: number }): Promise<FieldVerificationRequestActionRecord> {
    return data(await api.post(`/admin/monitoring-establishments/${storeId}/additional-visits`, payload))
  },
  async assignFieldVerification(requestId: number, fieldOfficerId: number): Promise<FieldVerificationRequestActionRecord> {
    return data(await api.post(`/admin/verification-requests/${requestId}/assign`, { field_officer_id: fieldOfficerId }))
  },
  async cancelFieldVerification(requestId: number): Promise<FieldVerificationRequestActionRecord> {
    return data(await api.post(`/admin/verification-requests/${requestId}/cancel`))
  },
  async reopenFieldVerification(requestId: number): Promise<FieldVerificationRequestActionRecord> {
    return data(await api.post(`/admin/verification-requests/${requestId}/reopen`))
  },
  async getManagedUsers(filters: { search?: string; role?: 'all' | ManagedUserRole; status?: 'all' | 'active' | 'inactive'; page?: number; per_page?: 10 | 25 | 50 } = {}): Promise<ManagedUserPage> {
    const response = await api.get('/admin/users', { params: filters })
    const paginator = response.data.data
    return {
      records: paginator.data ?? [],
      pagination: {
        current_page: paginator.current_page,
        last_page: paginator.last_page,
        per_page: paginator.per_page,
        total: paginator.total,
        from: paginator.from,
        to: paginator.to,
      },
      counts: response.data.counts,
    }
  },
  async createFieldOfficer(payload: { name: string; email: string; password: string; password_confirmation: string; is_active: boolean }): Promise<ManagedUserRecord> {
    return data(await api.post('/admin/users/field-officers', payload))
  },
  async updateManagedUser(id: number, payload: { name?: string; email?: string; is_active?: boolean }): Promise<ManagedUserRecord> {
    return data(await api.patch(`/admin/users/${id}`, payload))
  },
  async resetManagedUserPassword(id: number, payload: { password: string; password_confirmation: string }): Promise<{ message: string }> {
    return data(await api.put(`/admin/users/${id}/password`, payload))
  },
  getStores(): Promise<StoreRecord[]> {
    return cached('stores', 60_000, async () => data<StoreRecord[]>(await api.get('/admin/stores')))
  },
  // Not cached: with `locations` the response carries visit coordinates, which are audited per request.
  // The flag travels as 1; Axios would send `true` as the string "true", which the API rejects.
  async getGisMonitoring(week?: string, locations?: boolean): Promise<GisMonitoringPayload> {
    return data(await api.get('/admin/gis/monitoring', { params: { week, locations: locations ? 1 : undefined } }))
  },
  async updateStore(id: number, changes: Partial<StoreRecord>): Promise<StoreRecord> {
    return data(await api.patch(`/admin/stores/${id}`, changes))
  },
  async inviteVendor(storeId: number, email: string): Promise<{ invitation_url: string; delivery_status: VendorInvitationDeliveryStatus; invitation: { id: number; email: string; expires_at: string } }> {
    const response = await api.post(`/admin/stores/${storeId}/invitations`, { email })
    return response.data
  },
  async getVendorInvitations(): Promise<VendorInvitationRecord[]> {
    return data(await api.get('/admin/vendor-invitations', { params: { status: 'pending' } }))
  },
  async cancelVendorInvitation(id: number): Promise<VendorInvitationRecord> {
    return data(await api.post(`/admin/invitations/${id}/cancel`))
  },
  async getVendorRegistrations(status: 'pending' | 'rejected' | 'approved' | 'all' = 'pending'): Promise<VendorRegistrationRecord[]> {
    return data(await api.get('/admin/vendor-registrations', { params: { status } }))
  },
  async approveVendorRegistration(
    id: number,
    payload: {
      mode: 'create_new' | 'link_existing'
      store_id?: number
      existing_store_id?: number
      update_store_details?: boolean
      update_existing_store?: boolean
    },
  ): Promise<{ registration: VendorRegistrationRecord; store: StoreRecord; delivery_status?: 'queued' | 'unavailable' }> {
    const body = {
      mode: payload.mode,
      existing_store_id: payload.existing_store_id ?? payload.store_id,
      update_existing_store: payload.update_existing_store ?? payload.update_store_details ?? true,
    }
    const response = await api.post(`/admin/vendor-registrations/${id}/approve`, body)
    clearResponseCache()
    const responseData = response.data?.data ?? response.data
    const deliveryStatus = responseData?.delivery_status ?? response.data?.delivery_status
    return {
      registration: responseData?.registration ?? responseData,
      store: responseData?.store ?? response.data?.store,
      ...(deliveryStatus ? { delivery_status: deliveryStatus } : {}),
    }
  },
  async rejectVendorRegistration(
    id: number,
    reason: string,
  ): Promise<VendorRegistrationRecord & { delivery_status?: 'queued' | 'unavailable' }> {
    return data(await api.post(`/admin/vendor-registrations/${id}/reject`, { reason }))
  },
  async unlinkStoreVendor(storeId: number): Promise<StoreRecord> {
    return data(await api.patch(`/admin/stores/${storeId}`, { vendor_user_id: null }))
  },
  async previewSrp(payload: unknown): Promise<Record<string, unknown>> {
    return data(await api.post('/admin/srp/import/preview', payload))
  },
  async createSrpItem(payload: CreateSrpPayload): Promise<ManagedSrpRecord> {
    return data(await api.post('/admin/srp', payload))
  },
  async updateSrpMetadata(id: number, payload: UpdateSrpMetadataPayload): Promise<ManagedSrpRecord> {
    return data(await api.put(`/admin/srp/${id}`, payload))
  },
  async batchUpdateSrpPrices(payload: BatchSrpUpdatePayload): Promise<{ updated_count: number; effective_date: string }> {
    return data(await api.post('/admin/srp/batch-revisions', payload))
  },
  async getSrp(filters: SrpListFilters = {}): Promise<SrpPage | SrpRecord[]> {
    const params = { per_page: 20, ...filters }
    const response = await api.get('/admin/srp', { params })
    const paginator = response.data.data
    return {
      records: (paginator?.data ?? paginator ?? []) as ManagedSrpRecord[],
      pagination: {
        current_page: paginator?.current_page ?? 1,
        last_page: paginator?.last_page ?? 1,
        per_page: paginator?.per_page ?? 20,
        total: paginator?.total ?? (Array.isArray(paginator) ? paginator.length : 0),
        from: paginator?.from ?? 1,
        to: paginator?.to ?? (Array.isArray(paginator) ? paginator.length : 0),
      },
      capabilities: response.data.capabilities ?? {
        can_publish: true,
        status: 'AVAILABLE',
      },
    }
  },
  async importSrp(payload: unknown) {
    return data(await api.post('/admin/srp/import', payload))
  },
  async previewSrpRevision(id: number, payload: SrpRevisionPayload): Promise<SrpRevisionPreview> {
    return data(await api.post(`/admin/srp/${id}/revisions/preview`, payload))
  },
  async createSrpRevision(id: number, payload: SrpRevisionPayload): Promise<ManagedSrpRecord> {
    return data(await api.post(`/admin/srp/${id}/revisions`, payload))
  },
  async uploadCommodityImage(file: File): Promise<{ image_path: string; url: string }> {
    const formData = new FormData()
    formData.append('image', file)
    const response = await api.post('/admin/srp/upload-image', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return response.data.data
  },
  async getReports(): Promise<ConsumerReportRecord[]> {
    return data(await api.get('/admin/reports'))
  },
  async getReportPage(params: {
    page: number; per_page: number; filter?: ConsumerReportFilter
    /** Scope applied to the rows and to filter_counts; dates are receipt dates (YYYY-MM-DD). */
    store_id?: number; date_from?: string; date_to?: string
  }): Promise<{
    data: ConsumerReportRecord[]
    meta: {
      current_page: number; last_page: number; per_page: number; total: number; from: number | null; to: number | null
      filter?: ConsumerReportFilter
      /** Queue-wide totals, so a pill shows how much work exists rather than how much is on this page. */
      filter_counts?: Record<ConsumerReportFilter, number>
    }
  }> {
    const response = await api.get('/admin/reports', { params })
    return response.data
  },
  async decideReport(id: number, payload: unknown): Promise<ConsumerReportRecord> {
    return data(await api.post(`/admin/reports/${id}/decision`, payload))
  },
  async getReportEvidence(id: number): Promise<Blob> {
    const response = await api.get(`/admin/reports/${id}/evidence`, { responseType: 'blob' })
    return response.data
  },
  async getReportEvidenceManifest(id: number): Promise<ReceiptEvidenceManifest> {
    return data(await api.get(`/admin/reports/${id}/evidence-manifest`))
  },
  async getReportEvidenceAsset(reportId: number, assetId: number): Promise<Blob> {
    const response = await api.get(`/admin/reports/${reportId}/evidence-assets/${assetId}`, { responseType: 'blob' })
    return response.data
  },
  async getEmergencySummaries(): Promise<RegulatoryEmergencySummary[]> {
    return data(await api.get('/admin/emergencies', { params: { view: 'summary' } }))
  },
  async getEmergencies(): Promise<RegulatoryEmergencyRecord[]> {
    return data(await api.get('/admin/emergencies'))
  },
  async createEmergency(payload: unknown): Promise<RegulatoryEmergencyRecord> {
    return data(await api.post('/admin/emergencies', payload))
  },
  async getEmergency(id: number): Promise<RegulatoryEmergencyRecord> {
    return data(await api.get(`/admin/emergencies/${id}`))
  },
  async prepareEmergency(id: number): Promise<RegulatoryEmergencyRecord> {
    return data(await api.post(`/admin/emergencies/${id}/prepare`))
  },
  async activateEmergency(id: number, payload: { confirmed: true; preparation_hash: string }): Promise<RegulatoryEmergencyRecord> {
    const record = data<RegulatoryEmergencyRecord>(await api.post(`/admin/emergencies/${id}/activate`, payload))
    window.dispatchEvent(new Event('regulatory-data-changed'))
    return record
  },
  async updateEmergency(id: number, payload: unknown): Promise<RegulatoryEmergencyRecord> {
    const record = data<RegulatoryEmergencyRecord>(await api.patch(`/admin/emergencies/${id}`, payload))
    window.dispatchEvent(new Event('regulatory-data-changed'))
    return record
  },
  async releaseExpiredEmergencyLock(id: number): Promise<RegulatoryEmergencyRecord> {
    const record = data<RegulatoryEmergencyRecord>(await api.post(`/admin/emergencies/${id}/release-expired-lock`, { confirmed: true }))
    window.dispatchEvent(new Event('regulatory-data-changed'))
    return record
  },
  async getLegalNotices(params: { search?: string; status?: string; store_id?: number; page?: number; exclude_drafts?: 1 } = {}): Promise<LegalNoticePage> {
    const page = data<LegalNoticePage>(await api.get('/admin/legal-notices', { params }))
    return { ...page, data: page.data.map(notice) }
  },
  async getLegalNotice(id: number): Promise<LegalNoticeRecord> {
    return notice(data(await api.get(`/admin/legal-notices/${id}`)))
  },
  async downloadLegalAttachment(id: number, attachmentId: number): Promise<Blob> {
    return (await api.get(`/admin/legal-notices/${id}/attachments/${attachmentId}`, { responseType: 'blob' })).data
  },
  async createLegalNotice(payload: { monitoring_record_id: number; notice_type: 'LOI' | 'SCO'; item_ids: number[] }): Promise<LegalNoticeRecord> {
    return notice(data(await api.post('/admin/legal-notices', payload)))
  },
  async updateLegalNotice(id: number, payload: Record<string, unknown>): Promise<LegalNoticeRecord> {
    return notice(data(await api.patch(`/admin/legal-notices/${id}`, payload)))
  },
  async previewLegalNotice(id: number): Promise<string> {
    const response = await api.post(`/admin/legal-notices/${id}/preview`, {}, { responseType: 'text' })
    return response.data
  },
  async issueLegalNotice(id: number, applySignature = false): Promise<LegalNoticeRecord> {
    return notice(data(await api.post(`/admin/legal-notices/${id}/issue`, { confirmed: true, apply_signature: applySignature })))
  },
  async recordLegalDelivery(id: number, payload: { state: 'received' | 'refused' | 'failed'; recorded_at: string; details?: Record<string, unknown> }): Promise<LegalNoticeRecord> {
    return notice(data(await api.post(`/admin/legal-notices/${id}/delivery`, payload)))
  },
  async getLegalDocument(id: number): Promise<Blob> {
    return (await api.get(`/admin/legal-notices/${id}/document`, { responseType: 'blob' })).data
  },
  async closeLegalNotice(id: number, payload: { outcome: Exclude<LegalNoticeOutcome, 'escalated_to_sco' | 'withdrawn'>; outcome_reason: string; item_decisions: Array<{ item_id: number; decision: ItemDecision }> }): Promise<LegalNoticeRecord> {
    return notice(data(await api.post(`/admin/legal-notices/${id}/close`, payload)))
  },
  async remindLegalNotice(id: number): Promise<unknown> {
    return data(await api.post(`/admin/legal-notices/${id}/reminder`))
  },
  async recordNoAction(recordId: number, reason: string): Promise<{ monitoring_record_id: number; item_ids: number[] }> {
    return data(await api.post(`/admin/monitoring-records/${recordId}/no-action`, { reason }))
  },
  async recordOfflineResponse(id: number, payload: { channel: 'email' | 'paper'; received_at: string; response_text: string; evidence: File }): Promise<LegalNoticeRecord> {
    const body = new FormData()
    body.append('channel', payload.channel); body.append('received_at', payload.received_at); body.append('response_text', payload.response_text); body.append('evidence', payload.evidence)
    return notice(data(await api.post(`/admin/legal-notices/${id}/offline-response`, body, { headers: { 'Content-Type': 'multipart/form-data' } })))
  },
  async escalateLegalNotice(id: number): Promise<LegalNoticeRecord> {
    return notice(data(await api.post(`/admin/legal-notices/${id}/escalate`)))
  },
  async getLegalSignatories(): Promise<Record<'LOI' | 'SCO', LegalSignatoryRecord>> {
    return data(await api.get('/admin/legal-signatories'))
  },
  async updateLegalSignatory(type: 'LOI' | 'SCO', payload: { name: string; office: string }): Promise<LegalSignatoryRecord> {
    return data(await api.put(`/admin/legal-signatories/${type}`, payload))
  },
  async uploadLegalSignature(type: 'LOI' | 'SCO', file: File): Promise<LegalSignatoryRecord> {
    const body = new FormData(); body.append('signature', file)
    return data(await api.post(`/admin/legal-signatories/${type}/signature`, body, { headers: { 'Content-Type': 'multipart/form-data' } }))
  },
  async removeLegalSignature(type: 'LOI' | 'SCO'): Promise<LegalSignatoryRecord> {
    return data(await api.delete(`/admin/legal-signatories/${type}/signature`))
  },
  async getLegalSignatureImage(type: 'LOI' | 'SCO'): Promise<Blob> {
    return (await api.get(`/admin/legal-signatories/${type}/signature`, { responseType: 'blob' })).data
  },
  async getConversations(params: { search?: string; page?: number } = {}): Promise<{ data: ConversationSummary[]; current_page: number; last_page: number; total: number }> {
    return data(await api.get('/admin/conversations', { params }))
  },
  async getConversation(storeId: number, beforeId?: number): Promise<ConversationThread> {
    return data(await api.get(`/admin/conversations/${storeId}`, { params: beforeId ? { before_id: beforeId } : {} }))
  },
  async sendStoreMessage(storeId: number, payload: { body?: string; attachment?: File }): Promise<StoreMessageRecord> {
    const body = new FormData()
    if (payload.body) body.append('body', payload.body)
    if (payload.attachment) body.append('attachment', payload.attachment)
    return data(await api.post(`/admin/conversations/${storeId}/messages`, body, { headers: { 'Content-Type': 'multipart/form-data' } }))
  },
  async editStoreMessage(storeId: number, messageId: number, body: string): Promise<StoreMessageRecord> {
    return data(await api.patch(`/admin/conversations/${storeId}/messages/${messageId}`, { body }))
  },
  async deleteStoreMessage(storeId: number, messageId: number): Promise<StoreMessageRecord> {
    return data(await api.delete(`/admin/conversations/${storeId}/messages/${messageId}`))
  },
  async getMessageAttachment(storeId: number, messageId: number): Promise<Blob> {
    return (await api.get(`/admin/conversations/${storeId}/messages/${messageId}/attachment`, { responseType: 'blob' })).data
  },
  async cancelLegalNotice(id: number, outcomeReason?: string): Promise<LegalNoticeRecord> {
    return notice(data(await api.post(`/admin/legal-notices/${id}/cancel`, outcomeReason ? { outcome_reason: outcomeReason } : {})))
  },
  async addLegalAttachment(id: number, file: File): Promise<NonNullable<LegalNoticeRecord['attachments']>[number]> {
    const body = new FormData(); body.append('file', file)
    return data(await api.post(`/admin/legal-notices/${id}/attachments`, body, { headers: { 'Content-Type': 'multipart/form-data' } }))
  },
  async deleteLegalAttachment(id: number, attachmentId: number): Promise<void> {
    await api.delete(`/admin/legal-notices/${id}/attachments/${attachmentId}`)
  },
  async getAuditEvents(): Promise<AuditRecord[]> {
    return data(await api.get('/admin/audit-events'))
  },
  async getAnalytics(storeId: number, commodityKey?: string, weeks?: 4 | 12 | 26) {
    return data(await api.get(`/admin/analytics/stores/${storeId}`, { params: { commodity_key: commodityKey, weeks } }))
  },
  async getSettings() {
    const response = await api.get('/admin/settings')
    return response.data
  },
  async updateProfile(payload: { name: string; email: string; current_password?: string; new_password?: string }) {
    const response = await api.put('/admin/settings/profile', payload)
    return response.data
  },
  async updatePreferences(payload: Record<string, any>) {
    const response = await api.put('/admin/settings/preferences', payload)
    return response.data
  },
  async updateSystemSettings(payload: Record<string, any>) {
    const response = await api.put('/admin/settings/system', payload)
    return response.data
  },
  async getAnalyticsOptions(): Promise<{
    stores: Array<{ id: number; store_name: string; address: string }>
    commodities: Array<{ commodity_key: string; commodity_name: string }>
  }> {
    return cached('analytics-options', 60_000, async () => data(await api.get('/admin/analytics/options')))
  },
  async getAnomalies(filters: {
    triage_status?: 'all' | 'active' | AnomalyTriageStatus
    severity?: 'all' | 'priority' | AnomalySeverity
    source_channel?: 'all' | AnomalySourceChannel
    signal_type?: string
    store_id?: number
    search?: string
    period?: '7d' | '30d' | '90d' | 'all'
    deduplicate?: 'none' | 'latest_item'
    page?: number
    per_page?: 10 | 25 | 50
  } = {}): Promise<AnomalyPage> {
    return (await api.get('/admin/anomalies', { params: filters })).data
  },
  async runAnomalyScan(lookbackDays = 60): Promise<{ data: AnomalyScanRunRecord; summary: AnomalySummaryMetrics }> {
    return (await api.post('/admin/anomalies/scan', { lookback_days: lookbackDays })).data
  },
  async getAnomalyDetail(id: number): Promise<AnomalySignalDetailPayload> {
    return data(await api.get(`/admin/anomalies/${id}`))
  },
  async triageAnomaly(id: number, payload: { action: 'mark_review' | 'dismiss'; triage_outcome?: AnomalyDismissOutcome; notes?: string }): Promise<AnomalySignalRecord> {
    return data(await api.post(`/admin/anomalies/${id}/triage`, payload))
  },
  async dispatchAnomalyVerification(id: number, payload: { field_officer_id: number; reason: string }): Promise<{ data: AnomalySignalRecord; verification_request: FieldVerificationRequestActionRecord }> {
    return (await api.post(`/admin/anomalies/${id}/dispatch-verification`, payload)).data
  },
  async escalateAnomalyLegal(id: number, notes?: string): Promise<AnomalySignalRecord> {
    return data(await api.post(`/admin/anomalies/${id}/escalate-legal`, notes ? { notes } : {}))
  },
  // Short TTL: only de-duplicates the Dashboard and header-badge requests fired together on mount.
  getOverview(): Promise<AdminOverviewRecord> {
    return cached('overview', 5_000, async () => data<AdminOverviewRecord>(await api.get('/admin/overview')))
  },
}
