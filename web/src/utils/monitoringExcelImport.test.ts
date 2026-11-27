import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import type { MonitoringImportCatalog, MonitoringMatrixData } from '../types/admin'
import { buildMonitoringMatrixWorkbook } from './monitoringExcelExport'
import {
  buildImportRequestPayload,
  matchCommodityEntity,
  matchStoreEntity,
  parseFlexibleDate,
  parseMonitoringWorkbook,
} from './monitoringExcelImport'

const sampleCatalog: MonitoringImportCatalog = {
  stores: [
    { id: 10, store_name: 'Antique City Square', address: 'San Jose de Buenavista' },
    { id: 20, store_name: 'CPT Mart- Antique Branch', address: 'San Jose de Buenavista' },
    { id: 30, store_name: 'Unitop General Merchandise', address: 'San Jose de Buenavista' },
  ],
  commodities: [
    {
      id: 101,
      commodity_name: 'Toyo Bonus Green EOC (155g)',
      unit: '155g',
      category: 'Canned Sardines in Tomato Sauce',
      regulatory_classification: 'Basic Necessities',
      baseline_price: 20,
    },
    {
      id: 102,
      commodity_name: 'Argentina Corned Beef (150g)',
      unit: '150g',
      category: 'Processed Canned Meat',
      regulatory_classification: 'Prime Commodities',
      baseline_price: 38.5,
    },
    {
      id: 103,
      commodity_name: 'Argentina Corned Beef (260g)',
      unit: '260g',
      category: 'Processed Canned Meat',
      regulatory_classification: 'Prime Commodities',
      baseline_price: 59,
    },
  ],
  aliases: [
    { id: 1, alias_name: 'TOYO GRN SARDINES 155G', srp_bulletin_id: 101 },
  ],
  officers: [
    { id: 5, name: 'Field Officer One', email: 'officer1@dti.gov.ph', role: 'field_officer' },
  ],
}

describe('parseFlexibleDate', () => {
  it('parses ISO, Philippine text dates, week ranges, and slash dates', () => {
    expect(parseFlexibleDate('2026-09-08')).toBe('2026-09-08')
    expect(parseFlexibleDate('Sep 01, 2026')).toBe('2026-09-01')
    expect(parseFlexibleDate('WEEK 1 (Sep 08 - Sep 14, 2026)')).toBe('2026-09-08')
    expect(parseFlexibleDate('09/15/2026')).toBe('2026-09-15')
    expect(parseFlexibleDate('15 Oct 2026')).toBe('2026-10-15')
  })
})

describe('Smart Store & Commodity Entity Matching', () => {
  it('matches exact and abbreviated store names and flags unknown stores for auto-creation', () => {
    const exact = matchStoreEntity('Antique City Square', sampleCatalog.stores)
    expect(exact).toMatchObject({ matchedStoreId: 10, matchQuality: 'exact', action: 'map', confidence: 100 })

    const abbreviated = matchStoreEntity('CPT Mart', sampleCatalog.stores)
    expect(abbreviated.matchedStoreId).toBe(20)
    expect(abbreviated.action).toBe('map')
    expect(abbreviated.confidence).toBeGreaterThanOrEqual(80)

    const unknown = matchStoreEntity('Gaisano Grand Antique', sampleCatalog.stores)
    expect(unknown).toMatchObject({ matchedStoreId: null, matchQuality: 'none', action: 'create' })
  })

  it('resolves learned aliases at 100% confidence and distinguishes different package units', () => {
    const aliasMatch = matchCommodityEntity(
      { rawName: 'TOYO GRN SARDINES 155G', cleanedName: 'TOYO GRN SARDINES', unit: '155g', category: null, srp: 20 },
      sampleCatalog,
    )
    expect(aliasMatch).toMatchObject({
      matchedSrpId: 101,
      matchQuality: 'alias',
      action: 'map',
      confidence: 100,
    })

    // 260g should match 103 (260g), never 102 (150g)
    const sizeMatch = matchCommodityEntity(
      { rawName: 'Argentina Corned Beef 260g', cleanedName: 'Argentina Corned Beef', unit: '260g', category: null, srp: 59 },
      sampleCatalog,
    )
    expect(sizeMatch.matchedSrpId).toBe(103)
    expect(sizeMatch.action).toBe('map')
  })
})

describe('parseMonitoringWorkbook', () => {
  it('round-trips a multi-week DTI Monitoring Matrix workbook while ignoring stat columns and footers', () => {
    const matrixData: MonitoringMatrixData = {
      period: 'last_4_weeks',
      date_range: { from: '2026-09-01', to: '2026-09-15' },
      generated_at: '2026-09-24T00:00:00Z',
      commodities: [
        {
          id: 101,
          commodity_name: 'Toyo Bonus Green EOC (155g)',
          unit: '155g',
          category: 'Canned Sardines in Tomato Sauce',
          regulatory_classification: 'Basic Necessities',
          srp: 20,
        },
        {
          id: 102,
          commodity_name: 'Argentina Corned Beef (150g)',
          unit: '150g',
          category: 'Processed Canned Meat',
          regulatory_classification: 'Prime Commodities',
          srp: 38.5,
        },
      ],
      weeks: [
        {
          week_number: 1,
          week_key: 'w1',
          week_label: 'WEEK 1 (Sep 01 - Sep 07, 2026)',
          starts_at: '2026-09-01',
          ends_at: '2026-09-07',
          establishments: [
            {
              store_id: 10,
              store_name: 'Antique City Square',
              monitoring_date: '2026-09-01',
              monitoring_date_formatted: 'Sep 01, 2026',
              prices: {
                101: { recorded_price: 20, is_anomaly: false },
                102: { recorded_price: 38.5, is_anomaly: false },
              },
            },
            {
              store_id: 20,
              store_name: 'CPT Mart- Antique Branch',
              monitoring_date: '2026-09-02',
              monitoring_date_formatted: 'Sep 02, 2026',
              prices: {
                101: { recorded_price: 22.5, is_anomaly: true },
              },
            },
          ],
        },
      ],
    }

    const workbook = buildMonitoringMatrixWorkbook(matrixData, 'Last 4 Weeks')
    const draft = parseMonitoringWorkbook(workbook, sampleCatalog, 'DTI_Matrix.xlsx')

    expect(draft.detectedFormat).toBe('matrix')
    expect(draft.storeVisits).toHaveLength(2)
    expect(draft.storeVisits[0]).toMatchObject({
      rawStoreName: 'Antique City Square',
      monitoringDate: '2026-09-01',
      matchedStoreId: 10,
      action: 'map',
      priceCount: 2,
    })
    expect(draft.storeVisits[1]).toMatchObject({
      rawStoreName: 'CPT Mart- Antique Branch',
      monitoringDate: '2026-09-02',
      matchedStoreId: 20,
      action: 'map',
      priceCount: 1,
    })
    expect(draft.commodities).toHaveLength(2)
    expect(draft.totalPriceEntries).toBe(3)
  })

  it('parses a custom legacy spreadsheet with varied headers and builds creation payload for new entities', () => {
    const wb = new ExcelJS.Workbook()
    const sheet = wb.addWorksheet('Sep 15 2026')
    sheet.addRow(['DTI Historical Monitoring Sheet'])
    sheet.addRow(['Product Description', 'Suggested Retail Price', 'Unitop', 'New Town Grocery'])
    sheet.addRow(['TOYO GRN SARDINES 155G', 20, '₱20.00', '₱21.50'])
    sheet.addRow(['Brand New Local Coffee (100g)', 45, 44.5, 46.0])

    const draft = parseMonitoringWorkbook(wb, sampleCatalog, 'legacy.xlsx')

    expect(draft.detectedFormat).toBe('matrix')
    expect(draft.storeVisits).toHaveLength(2)
    // Unitop fuzzy-matches Unitop General Merchandise (id 30)
    expect(draft.storeVisits[0].matchedStoreId).toBe(30)
    expect(draft.storeVisits[0].monitoringDate).toBe('2026-09-15')
    // New Town Grocery defaults to auto-create
    expect(draft.storeVisits[1].action).toBe('create')

    // First commodity matches via learned alias to id 101
    expect(draft.commodities[0].matchedSrpId).toBe(101)
    expect(draft.commodities[0].matchQuality).toBe('alias')

    // Second commodity defaults to auto-create with extracted unit 100g
    expect(draft.commodities[1].action).toBe('create')
    expect(draft.commodities[1].newUnit).toBe('100g')
    expect(draft.commodities[1].newSrp).toBe(45)

    const payload = buildImportRequestPayload(draft, { duplicateMode: 'merge', officerUserId: 5 })
    expect(payload.new_stores).toHaveLength(1)
    expect(payload.new_stores[0].store_name).toBe('New Town Grocery')
    expect(payload.new_commodities).toHaveLength(1)
    expect(payload.new_commodities[0].commodity_name).toBe('Brand New Local Coffee (100g)')
    expect(payload.visits).toHaveLength(2)
  })

  it('parses a flat tabular log format into grouped store-date visits', () => {
    const wb = new ExcelJS.Workbook()
    const sheet = wb.addWorksheet('Flat Log')
    sheet.addRow(['Date Monitored', 'Establishment', 'Commodity', 'Unit', 'SRP', 'Recorded Price'])
    sheet.addRow(['2026-10-05', 'Antique City Square', 'Toyo Bonus Green EOC', '155g', 20, 20.0])
    sheet.addRow(['2026-10-05', 'Antique City Square', 'Argentina Corned Beef', '150g', 38.5, 39.0])
    sheet.addRow(['2026-10-06', 'CPT Mart', 'Toyo Bonus Green EOC', '155g', 20, 21.0])

    const draft = parseMonitoringWorkbook(wb, sampleCatalog, 'flat_log.xlsx')

    expect(draft.detectedFormat).toBe('flat')
    expect(draft.storeVisits).toHaveLength(2)
    expect(draft.totalPriceEntries).toBe(3)
    expect(draft.storeVisits[0]).toMatchObject({
      matchedStoreId: 10,
      monitoringDate: '2026-10-05',
      priceCount: 2,
    })
    expect(draft.storeVisits[1]).toMatchObject({
      matchedStoreId: 20,
      monitoringDate: '2026-10-06',
      priceCount: 1,
    })
  })
})
