import { describe, expect, it } from 'vitest'
import {
  humanizeAuditAction,
  humanizeAuditDetails,
  humanizeAuditSubject,
} from './auditHumanizer'

describe('auditHumanizer', () => {
  describe('humanizeAuditAction', () => {
    it('maps known vendor registration actions to plain English with correct tone and category', () => {
      const approved = humanizeAuditAction('vendor_registration.approved')
      expect(approved.label).toBe('Vendor Registration Approved')
      expect(approved.category).toBe('Vendor & Establishments')
      expect(approved.tone).toBe('success')

      const rejected = humanizeAuditAction('vendor_registration.rejected')
      expect(rejected.label).toBe('Registration Returned for Correction')
      expect(rejected.category).toBe('Vendor & Establishments')
      expect(rejected.tone).toBe('warning')
    })

    it('maps legal enforcement actions accurately', () => {
      const issued = humanizeAuditAction('legal.notice_issued')
      expect(issued.label).toBe('Legal Notice Issued')
      expect(issued.category).toBe('Legal Enforcement')
      expect(issued.tone).toBe('success')

      const escalated = humanizeAuditAction('legal.notice_escalated')
      expect(escalated.label).toBe('Escalated to Show Cause Order')
      expect(escalated.category).toBe('Legal Enforcement')
      expect(escalated.tone).toBe('warning')
    })

    it('maps State of Calamity / Price Freeze actions accurately', () => {
      const confirmed = humanizeAuditAction('emergency.confirmed')
      expect(confirmed.label).toBe('Price Freeze Activated')
      expect(confirmed.category).toBe('Price Freeze & Calamity')
      expect(confirmed.tone).toBe('success')

      const statusChanged = humanizeAuditAction('emergency.status_changed')
      expect(statusChanged.label).toBe('Price Freeze Status Changed')
      expect(statusChanged.tone).toBe('warning')
    })

    it('gracefully humanizes unknown custom actions', () => {
      const unknown = humanizeAuditAction('store.inventory_audited')
      expect(unknown.label).toBe('Store Inventory Audited')
      expect(unknown.category).toBe('Vendor & Establishments')
      expect(unknown.tone).toBe('info')

      const future = humanizeAuditAction('custom_workflow.action_step')
      expect(future.label).toBe('Custom Workflow Action Step')
      expect(future.category).toBe('System')
      expect(future.tone).toBe('neutral')
    })
  })

  describe('humanizeAuditSubject', () => {
    it('humanizes backend Eloquent model class strings with IDs', () => {
      expect(humanizeAuditSubject('App\\Models\\Store', 5)).toEqual({
        label: 'Store Registry',
        idText: 'ID #5',
      })
      expect(humanizeAuditSubject('App\\Models\\LegalNotice', 12)).toEqual({
        label: 'Legal Notice',
        idText: 'ID #12',
      })
      expect(humanizeAuditSubject('App\\Models\\RegulatoryEmergency', 1)).toEqual({
        label: 'State of Calamity Price Freeze',
        idText: 'ID #1',
      })
      expect(humanizeAuditSubject('App\\Models\\VendorRegistration', 8)).toEqual({
        label: 'Vendor Self-Registration',
        idText: 'ID #8',
      })
    })

    it('handles special non-model subjects gracefully', () => {
      expect(humanizeAuditSubject('legal-signatory:loi')).toEqual({
        label: 'LOI Legal Signatory',
        idText: null,
      })
      expect(humanizeAuditSubject('gis_monitoring')).toEqual({
        label: 'GIS Location Monitoring',
        idText: null,
      })
      expect(humanizeAuditSubject(undefined, undefined)).toEqual({
        label: 'System Record',
        idText: null,
      })
    })
  })

  describe('humanizeAuditDetails', () => {
    it('formats vendor registration approval into a plain English sentence with pills', () => {
      const res = humanizeAuditDetails(
        'vendor_registration.approved',
        {
          store_name: 'San Jose Quality Mart',
          owner_name: 'Maria Clara Santos',
          vendor_user_id: 42,
          store_id: 15,
        },
        7
      )

      expect(res.summary).toContain('Approved vendor registration for San Jose Quality Mart')
      expect(res.summary).toContain('Maria Clara Santos')
      expect(res.summary).toContain('Account #42')
      expect(res.pills).toEqual([
        { label: 'Officer Account', value: '#7' },
        { label: 'Store Record', value: '#15' },
        { label: 'Vendor User', value: '#42' },
      ])
      expect(res.rawJson).toContain('San Jose Quality Mart')
    })

    it('formats vendor registration rejection with note and email', () => {
      const res = humanizeAuditDetails('vendor_registration.rejected', {
        rejection_reason: 'Storefront signage not clearly visible in photo',
        email: 'applicant@store.ph',
      })

      expect(res.summary).toBe(
        'Returned vendor registration for applicant@store.ph for correction. Note: "Storefront signage not clearly visible in photo"'
      )
      expect(res.pills).toContainEqual({
        label: 'Correction Note',
        value: 'Storefront signage not clearly visible in photo',
      })
    })

    it('formats State of Calamity price freeze activation with proclamation and counts', () => {
      const res = humanizeAuditDetails('emergency.confirmed', {
        declaration_reference: 'PROC-2026-08',
        official_price_count: 15,
        srp_fallback_count: 3,
      })

      expect(res.summary).toBe(
        'Activated State of Calamity price freeze under PROC-2026-08 covering 15 commodities (3 using baseline SRP fallbacks)'
      )
      expect(res.pills).toContainEqual({ label: 'Proclamation', value: 'PROC-2026-08' })
      expect(res.pills).toContainEqual({ label: 'Frozen Commodities', value: '15 items' })
    })

    it('formats legal notice issuance with control number and signature status', () => {
      const res = humanizeAuditDetails('legal.notice_issued', {
        control_number: 'LOI-2026-004',
        signature_applied: true,
      })

      expect(res.summary).toBe(
        'Issued formal legal notice LOI-2026-004 with verified digital signature'
      )
      expect(res.pills).toContainEqual({ label: 'Control Number', value: 'LOI-2026-004' })
      expect(res.pills).toContainEqual({ label: 'Digital Signature', value: 'Applied' })
    })

    it('formats citizen receipt validation with violation reason and count', () => {
      const res = humanizeAuditDetails('report.validated', {
        reason: '18% markup over official SRP baseline',
        item_count: 2,
      })

      expect(res.summary).toBe(
        'Citizen receipt confirmed as price violation (2 items): "18% markup over official SRP baseline"'
      )
      expect(res.pills).toContainEqual({ label: 'Evaluation', value: 'Confirmed Violation' })
      expect(res.pills).toContainEqual({
        label: 'Findings',
        value: '18% markup over official SRP baseline',
      })
    })

    it('formats representative changes through representativeAuditDetails', () => {
      const res = humanizeAuditDetails('store.representative_changed', {
        store_name: 'Antique Central Mart',
        previous: { name: 'Pedro Gomez', title: 'Owner' },
        current: { name: 'Lucia Santos', title: 'Manager' },
      })

      expect(res.summary).toBe(
        'Antique Central Mart: Pedro Gomez (Owner) → Lucia Santos (Manager)'
      )
      expect(res.pills).toContainEqual({
        label: 'Establishment',
        value: 'Antique Central Mart',
      })
    })

    it('handles null or empty metadata without throwing', () => {
      const resNull = humanizeAuditDetails('user.password_reset', null)
      expect(resNull.summary).toBe(
        'Generated credential reset instructions for user account'
      )
      expect(resNull.rawJson).toBe('{}')

      const resEmpty = humanizeAuditDetails('unknown_action', {})
      expect(resEmpty.summary).toBe('Action completed successfully: Unknown Action')
    })

    it('safely formats arbitrary unknown metadata into labeled pills without showing raw JSON in summary', () => {
      const res = humanizeAuditDetails('custom.audit_event', {
        batch_id: 'BATCH-99',
        total_records: 120,
      })

      expect(res.summary).toContain('Custom Audit Event logged with 2 recorded parameters')
      expect(res.pills).toContainEqual({ label: 'Batch Id', value: 'BATCH-99' })
      expect(res.pills).toContainEqual({ label: 'Total Records', value: '120' })
      expect(res.rawJson).toContain('BATCH-99')
    })
  })
})
