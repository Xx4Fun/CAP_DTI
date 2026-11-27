import ExcelJS from 'exceljs'
import type {
  MonitoringImportCatalog,
  MonitoringImportCatalogAlias,
  MonitoringImportCatalogCommodity,
  MonitoringImportCatalogStore,
  MonitoringImportLearnedAlias,
  MonitoringImportNewCommodity,
  MonitoringImportNewStore,
  MonitoringImportRequestPayload,
  MonitoringImportVisitPayload,
} from '../types/admin'
import { cleanCommodityName } from './monitoringExcelExport'

export type EntityResolutionAction = 'map' | 'create' | 'skip'
export type MatchQuality = 'exact' | 'alias' | 'fuzzy' | 'suggested' | 'none'

export interface StoreCandidateMatch {
  id: number
  store_name: string
  score: number
}

export interface CommodityCandidateMatch {
  id: number
  commodity_name: string
  unit: string | null
  category: string
  srp: number
  score: number
}

export interface ParsedStoreVisitColumn {
  key: string
  sheetName: string
  weekLabel: string | null
  rawStoreName: string
  rawDateText: string | null
  monitoringDate: string
  action: EntityResolutionAction
  matchedStoreId: number | null
  confidence: number
  matchQuality: MatchQuality
  newStoreName: string
  newStoreAddress: string
  candidates: StoreCandidateMatch[]
  priceCount: number
}

export interface ParsedCommodityImportRow {
  key: string
  rawName: string
  cleanedName: string
  rawUnit: string | null
  extractedUnit: string | null
  rawCategory: string | null
  rawClassification: string | null
  rawSrp: number | null
  action: EntityResolutionAction
  matchedSrpId: number | null
  confidence: number
  matchQuality: MatchQuality
  saveAlias: boolean
  newCommodityName: string
  newUnit: string
  newCategory: string
  newClassification: string
  newSrp: number
  candidates: CommodityCandidateMatch[]
  /** Recorded price per store visit column key */
  pricesByVisitKey: Record<string, number>
}

export interface ParsedMonitoringImportDraft {
  fileName: string
  detectedFormat: 'matrix' | 'flat' | 'mixed'
  sheetNames: string[]
  storeVisits: ParsedStoreVisitColumn[]
  commodities: ParsedCommodityImportRow[]
  totalPriceEntries: number
  warnings: string[]
}

const STAT_COLUMN_PATTERNS = [
  /^min$/i,
  /^max$/i,
  /^avg$/i,
  /^average$/i,
  /^lowest$/i,
  /^highest$/i,
  /^midpoint$/i,
  /^\(min\+max\)\/2$/i,
  /^variance$/i,
  /^diff$/i,
  /^difference$/i,
  /^remarks?$/i,
  /^notes?$/i,
  /^status$/i,
  /^prevailing$/i,
  /^median$/i,
]

const FOOTER_ROW_PATTERNS = [
  /^total\s+monitored\s+items/i,
  /^price\s+anomalies\s+flagged/i,
  /^total\s+items/i,
  /^total\s+anomalies/i,
  /^certification\s*:/i,
  /^prepared\s*\/?\s*monitored\s+by/i,
  /^prepared\s+by/i,
  /^reviewed\s*(&|and)?\s*(evaluated|validated)?\s*by/i,
  /^noted\s*(&|and)?\s*approved\s*by/i,
  /^legend\s*:/i,
  /^average\s+price/i,
  /^summary$/i,
]

const HEADER_SYNONYMS = {
  commodity: [
    'commodity name',
    'commodity',
    'product name',
    'product description',
    'product',
    'item name',
    'item description',
    'item',
    'basic necessities',
    'prime commodities',
    'basic necessities and prime commodities',
    'articles',
    'article',
    'brand / variant',
    'brand',
  ],
  unit: ['unit', 'uom', 'size', 'pack size', 'weight', 'volume', 'specification', 'spec', 'packaging'],
  category: ['category', 'product category', 'commodity group', 'group', 'type', 'sub-category'],
  classification: ['classification', 'regulatory classification', 'class', 'commodity class'],
  srp: ['srp (₱)', 'srp (php)', 'srp', 'suggested retail price', 'baseline price', 'baseline', 'reference price', 'ref price'],
  store: ['store name', 'store', 'establishment', 'establishment name', 'retailer', 'merchant', 'business name'],
  date: ['monitoring date', 'date monitored', 'inspection date', 'visit date', 'date', 'period'],
  price: ['recorded price', 'monitored price', 'actual price', 'shelf price', 'retail price', 'price (₱)', 'price'],
}

export function normalizeText(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9#]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

export function normalizeUnitString(unit: string | null | undefined): string {
  if (!unit) return ''
  let u = unit.toLowerCase().trim()
  if (u === '—' || u === '-' || u === 'n/a' || u === 'none') return ''
  u = u
    .replace(/\s+/g, '')
    .replace(/grams?$/i, 'g')
    .replace(/kilograms?$/i, 'kg')
    .replace(/milliliters?$|millilitres?$/i, 'ml')
    .replace(/liters?$|litres?$/i, 'l')
    .replace(/pieces?$/i, 'pcs')
    .replace(/bottles?$/i, 'btl')
    .replace(/\.$/, '')
  return u
}

export function extractEmbeddedUnitAndCleanName(
  rawName: string,
  explicitUnit?: string | null,
): { cleanedName: string; unit: string | null } {
  const trimmedName = rawName.trim()
  const validExplicit =
    explicitUnit && explicitUnit.trim() !== '' && explicitUnit.trim() !== '—' && explicitUnit.trim() !== '-'
      ? explicitUnit.trim()
      : null

  // Match trailing parenthesized unit like "(155g)", "(12pcs./pack)", "(#03)", "(500mL)", "(1.5L)"
  const parenMatch = trimmedName.match(/\(\s*(\d+(?:\.\d+)?\s*(?:g|kg|ml|l|oz|pcs\.?(?:\/pack)?|pc|pack|can|btl|bottle|sachets?|m)|#\d+(?:x\d+)?)\s*\)\s*$/i)
  // Or trailing inline unit like " - 155g" or " 155g"
  const inlineMatch = !parenMatch
    ? trimmedName.match(/(?:\s+-\s+|\s+)(\d+(?:\.\d+)?\s*(?:g|kg|ml|l|oz|pcs\.?(?:\/pack)?|can|btl)|#\d+)\s*$/i)
    : null

  const detectedUnit = parenMatch?.[1]?.trim() || inlineMatch?.[1]?.trim() || null
  const finalUnit = validExplicit || detectedUnit
  const cleaned = cleanCommodityName(trimmedName, finalUnit)

  return {
    cleanedName: cleaned || trimmedName,
    unit: finalUnit,
  }
}

function bigrams(str: string): Set<string> {
  const s = str.replace(/\s+/g, '')
  const set = new Set<string>()
  if (s.length < 2) {
    if (s.length === 1) set.add(s)
    return set
  }
  for (let i = 0; i < s.length - 1; i++) {
    set.add(s.slice(i, i + 2))
  }
  return set
}

export function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const bgA = bigrams(a)
  const bgB = bigrams(b)
  if (bgA.size === 0 || bgB.size === 0) return 0
  let intersection = 0
  bgA.forEach((gram) => {
    if (bgB.has(gram)) intersection++
  })
  return (2 * intersection) / (bgA.size + bgB.size)
}

export function tokenOverlapSimilarity(a: string, b: string): number {
  const tokensA = a.split(' ').filter((t) => t.length > 0)
  const tokensB = b.split(' ').filter((t) => t.length > 0)
  if (tokensA.length === 0 || tokensB.length === 0) return 0

  let matchedWeight = 0
  for (const tA of tokensA) {
    let best = 0
    for (const tB of tokensB) {
      if (tA === tB) {
        best = 1
        break
      }
      if (tA.length >= 3 && tB.length >= 3 && (tA.startsWith(tB) || tB.startsWith(tA))) {
        best = Math.max(best, 0.88)
      } else if (tA.length >= 4 && tB.length >= 4) {
        const d = diceSimilarity(tA, tB)
        if (d >= 0.75) best = Math.max(best, d * 0.85)
      }
    }
    matchedWeight += best
  }

  const recall = matchedWeight / tokensA.length
  const precision = matchedWeight / tokensB.length
  if (recall + precision === 0) return 0
  return (2 * recall * precision) / (recall + precision)
}

export function matchStoreEntity(
  rawStoreName: string,
  stores: MonitoringImportCatalogStore[],
): {
  matchedStoreId: number | null
  confidence: number
  matchQuality: MatchQuality
  action: EntityResolutionAction
  candidates: StoreCandidateMatch[]
} {
  const normQuery = normalizeText(rawStoreName)
  if (!normQuery || stores.length === 0) {
    return { matchedStoreId: null, confidence: 0, matchQuality: 'none', action: 'create', candidates: [] }
  }

  const stripGeneric = (s: string) =>
    s
      .replace(/\b(antique|branch|san jose|general merchandise|store|mart|inc|corp|co)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()

  const coreQuery = stripGeneric(normQuery) || normQuery

  const scored: StoreCandidateMatch[] = stores.map((store) => {
    const normCandidate = normalizeText(store.store_name)
    const coreCandidate = stripGeneric(normCandidate) || normCandidate

    if (normQuery === normCandidate) {
      return { id: store.id, store_name: store.store_name, score: 100 }
    }
    if (coreQuery.length >= 3 && coreQuery === coreCandidate) {
      return { id: store.id, store_name: store.store_name, score: 94 }
    }
    if (
      normQuery.length >= 4 &&
      (normCandidate.startsWith(normQuery) || normQuery.startsWith(normCandidate) || normCandidate.includes(normQuery))
    ) {
      return { id: store.id, store_name: store.store_name, score: 90 }
    }

    const tokenScore = tokenOverlapSimilarity(normQuery, normCandidate) * 65
    const coreScore = tokenOverlapSimilarity(coreQuery, coreCandidate) * 20
    const diceScore = diceSimilarity(normQuery, normCandidate) * 15
    const total = Math.min(98, Math.round(tokenScore + coreScore + diceScore))
    return { id: store.id, store_name: store.store_name, score: total }
  })

  scored.sort((a, b) => b.score - a.score || a.store_name.localeCompare(b.store_name))
  const top = scored[0]
  const candidates = scored.slice(0, 5)

  if (!top || top.score < 58) {
    return { matchedStoreId: null, confidence: top?.score ?? 0, matchQuality: 'none', action: 'create', candidates }
  }
  if (top.score === 100) {
    return { matchedStoreId: top.id, confidence: 100, matchQuality: 'exact', action: 'map', candidates }
  }
  if (top.score >= 80) {
    return { matchedStoreId: top.id, confidence: top.score, matchQuality: 'fuzzy', action: 'map', candidates }
  }
  return { matchedStoreId: top.id, confidence: top.score, matchQuality: 'suggested', action: 'map', candidates }
}

export function matchCommodityEntity(
  rawItem: {
    rawName: string
    cleanedName: string
    unit: string | null
    category: string | null
    srp: number | null
  },
  catalog: {
    commodities: MonitoringImportCatalogCommodity[]
    aliases: MonitoringImportCatalogAlias[]
  },
): {
  matchedSrpId: number | null
  confidence: number
  matchQuality: MatchQuality
  action: EntityResolutionAction
  saveAlias: boolean
  candidates: CommodityCandidateMatch[]
} {
  const normRaw = normalizeText(rawItem.rawName)
  const normCleaned = normalizeText(rawItem.cleanedName)
  const normUnit = normalizeUnitString(rawItem.unit)
  const normCombined = normalizeText(`${rawItem.cleanedName} ${rawItem.unit || ''}`)

  const commodityById = new Map<number, MonitoringImportCatalogCommodity>()
  catalog.commodities.forEach((c) => commodityById.set(c.id, c))

  // Stage 1: Check learned ItemAliases
  for (const alias of catalog.aliases || []) {
    const normAlias = normalizeText(alias.alias_name)
    if (normAlias && (normAlias === normRaw || normAlias === normCleaned || normAlias === normCombined)) {
      const target = commodityById.get(alias.srp_bulletin_id)
      if (target) {
        return {
          matchedSrpId: target.id,
          confidence: 100,
          matchQuality: 'alias',
          action: 'map',
          saveAlias: false,
          candidates: [
            {
              id: target.id,
              commodity_name: target.commodity_name,
              unit: target.unit,
              category: target.category,
              srp: target.baseline_price,
              score: 100,
            },
          ],
        }
      }
    }
  }

  if (catalog.commodities.length === 0) {
    return { matchedSrpId: null, confidence: 0, matchQuality: 'none', action: 'create', saveAlias: false, candidates: [] }
  }

  // Stage 2 & 3: Score every catalog commodity
  const scored: CommodityCandidateMatch[] = catalog.commodities.map((comm) => {
    const commExtracted = extractEmbeddedUnitAndCleanName(comm.commodity_name, comm.unit)
    const normCommClean = normalizeText(commExtracted.cleanedName)
    const normCommFull = normalizeText(comm.commodity_name)
    const normCommUnit = normalizeUnitString(commExtracted.unit)

    const unitsMatch = normUnit !== '' && normCommUnit !== '' && normUnit === normCommUnit
    const unitsConflict = normUnit !== '' && normCommUnit !== '' && normUnit !== normCommUnit

    // Exact name + unit match
    if ((normCleaned === normCommClean || normRaw === normCommFull) && (unitsMatch || (!normUnit && !normCommUnit))) {
      return {
        id: comm.id,
        commodity_name: comm.commodity_name,
        unit: comm.unit,
        category: comm.category,
        srp: comm.baseline_price,
        score: 100,
      }
    }

    // Exact name match where one side omitted unit
    if ((normCleaned === normCommClean || normRaw === normCommFull) && !unitsConflict) {
      return {
        id: comm.id,
        commodity_name: comm.commodity_name,
        unit: comm.unit,
        category: comm.category,
        srp: comm.baseline_price,
        score: 95,
      }
    }

    const nameTokenSim = Math.max(
      tokenOverlapSimilarity(normCleaned, normCommClean),
      tokenOverlapSimilarity(normRaw, normCommFull),
    )
    const nameDiceSim = Math.max(diceSimilarity(normCleaned, normCommClean), diceSimilarity(normRaw, normCommFull))

    let score = nameTokenSim * 62 + nameDiceSim * 23

    if (unitsMatch) {
      score += 12
    } else if (unitsConflict) {
      // Penalize conflicting package sizes (e.g. 155g vs 425g) so we don't cross-map different sizes
      score -= 22
    }

    if (rawItem.srp != null && rawItem.srp > 0 && comm.baseline_price > 0) {
      const diffRatio = Math.abs(rawItem.srp - comm.baseline_price) / comm.baseline_price
      if (diffRatio <= 0.05) score += 5
      else if (diffRatio <= 0.15) score += 2
      else if (diffRatio >= 0.65) score -= 8
    }

    return {
      id: comm.id,
      commodity_name: comm.commodity_name,
      unit: comm.unit,
      category: comm.category,
      srp: comm.baseline_price,
      score: Math.max(0, Math.min(99, Math.round(score))),
    }
  })

  scored.sort((a, b) => b.score - a.score || a.commodity_name.localeCompare(b.commodity_name))
  const top = scored[0]
  const candidates = scored.slice(0, 6)

  if (!top || top.score < 56) {
    return {
      matchedSrpId: null,
      confidence: top?.score ?? 0,
      matchQuality: 'none',
      action: 'create',
      saveAlias: false,
      candidates,
    }
  }

  if (top.score >= 95) {
    const isIdenticalLabel = normalizeText(top.commodity_name) === normRaw
    return {
      matchedSrpId: top.id,
      confidence: top.score,
      matchQuality: 'exact',
      action: 'map',
      saveAlias: !isIdenticalLabel,
      candidates,
    }
  }

  if (top.score >= 82) {
    return {
      matchedSrpId: top.id,
      confidence: top.score,
      matchQuality: 'fuzzy',
      action: 'map',
      saveAlias: true,
      candidates,
    }
  }

  return {
    matchedSrpId: top.id,
    confidence: top.score,
    matchQuality: 'suggested',
    action: 'map',
    saveAlias: true,
    candidates,
  }
}

export function extractCellText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return ''
  if (typeof val === 'string') return val.trim()
  if (typeof val === 'number' || typeof val === 'boolean') return String(val)
  if (val instanceof Date) return val.toISOString().split('T')[0]
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((part) => part.text || '').join('').trim()
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim()
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim()
    }
  }
  return ''
}

export function extractPriceNumber(val: ExcelJS.CellValue | string | number | null | undefined): number | null {
  if (val === null || val === undefined) return null
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 && val < 1_000_000 ? Math.round(val * 100) / 100 : null
  }
  if (typeof val === 'object' && !(val instanceof Date) && 'result' in val && typeof val.result === 'number') {
    return Number.isFinite(val.result) && val.result > 0 ? Math.round(val.result * 100) / 100 : null
  }
  const str = typeof val === 'string' ? val.trim() : extractCellText(val as ExcelJS.CellValue)
  if (!str || str === '—' || str === '-' || str === '--' || /^(n\/?a|none|null|nil|out of stock|oos)$/i.test(str)) {
    return null
  }
  // Ignore strings like "2 items" or "1 flagged"
  if (/\b(items?|flagged|anomalies|stores?|weeks?)\b/i.test(str)) {
    return null
  }
  const cleaned = str.replace(/[₱$,\s]/g, '').replace(/^php/i, '')
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null
  const num = parseFloat(cleaned)
  return Number.isFinite(num) && num > 0 && num < 1_000_000 ? Math.round(num * 100) / 100 : null
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
}

function formatYmd(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function parseFlexibleDate(raw: unknown, fallbackYear = new Date().getFullYear()): string | null {
  if (!raw) return null
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    return raw.toISOString().split('T')[0]
  }
  // Excel serial date number (e.g. 44000..50000)
  if (typeof raw === 'number' && raw > 38000 && raw < 60000) {
    const utcDays = Math.floor(raw - 25569)
    const d = new Date(utcDays * 86400 * 1000)
    if (!isNaN(d.getTime())) return d.toISOString().split('T')[0]
  }

  const text = typeof raw === 'string' ? raw.trim() : extractCellText(raw as ExcelJS.CellValue)
  if (!text) return null

  // 1. ISO YYYY-MM-DD
  const isoMatch = text.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/)
  if (isoMatch) {
    return formatYmd(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]))
  }

  // 2. Week range header like "WEEK 1 (Sep 08 - Sep 14, 2026)" or "Sep 08 - Sep 14, 2026"
  const rangeMatch = text.match(
    /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})\s*[-–—to]+\s*(?:[A-Za-z]{3,9}\.?\s+)?(\d{1,2})(?:,?\s*(20\d{2}))?/i,
  )
  if (rangeMatch) {
    const m = MONTH_INDEX[rangeMatch[1].toLowerCase()]
    const d = Number(rangeMatch[2])
    const y = rangeMatch[4] ? Number(rangeMatch[4]) : fallbackYear
    if (m) return formatYmd(y, m, d)
  }

  // 3. Month Day, Year ("Sep 01, 2026", "September 8 2026", "Sep 08")
  const mdyTextMatch = text.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:,?\s*(20\d{2}))?\b/i)
  if (mdyTextMatch) {
    const m = MONTH_INDEX[mdyTextMatch[1].toLowerCase()]
    const d = Number(mdyTextMatch[2])
    const y = mdyTextMatch[3] ? Number(mdyTextMatch[3]) : fallbackYear
    if (m) return formatYmd(y, m, d)
  }

  // 4. Day Month Year ("08 Sep 2026", "8 September 2026")
  const dmyTextMatch = text.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\.?(?:,?\s*(20\d{2}))?\b/i)
  if (dmyTextMatch) {
    const d = Number(dmyTextMatch[1])
    const m = MONTH_INDEX[dmyTextMatch[2].toLowerCase()]
    const y = dmyTextMatch[3] ? Number(dmyTextMatch[3]) : fallbackYear
    if (m) return formatYmd(y, m, d)
  }

  // 5. Slash date MM/DD/YYYY or DD/MM/YYYY
  const slashMatch = text.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/)
  if (slashMatch) {
    const first = Number(slashMatch[1])
    const second = Number(slashMatch[2])
    const year = Number(slashMatch[3])
    if (first > 12 && second <= 12) return formatYmd(year, second, first)
    return formatYmd(year, first, second)
  }

  return null
}

function isStatColumnHeader(text: string): boolean {
  const cleaned = text.trim()
  if (!cleaned) return false
  return STAT_COLUMN_PATTERNS.some((pattern) => pattern.test(cleaned))
}

function isFooterOrStopRow(text: string): boolean {
  const cleaned = text.trim()
  if (!cleaned) return false
  return FOOTER_ROW_PATTERNS.some((pattern) => pattern.test(cleaned))
}

function matchHeaderSynonym(cellText: string, group: keyof typeof HEADER_SYNONYMS): boolean {
  const norm = normalizeText(cellText)
  if (!norm || norm.length > 40) return false
  return HEADER_SYNONYMS[group].some((syn) => {
    const synNorm = normalizeText(syn)
    if (norm === synNorm) return true
    const escaped = synNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(norm)
  })
}

/**
 * Parses an ExcelJS Workbook (single or multi-sheet, Matrix or Flat Table layout)
 * and resolves stores & commodities against the system catalog.
 */
export function parseMonitoringWorkbook(
  workbook: ExcelJS.Workbook,
  catalog: MonitoringImportCatalog,
  fileName = 'monitoring_import.xlsx',
): ParsedMonitoringImportDraft {
  const today = new Date().toISOString().split('T')[0]
  const storeVisitsMap = new Map<string, ParsedStoreVisitColumn>()
  const commodityRowsMap = new Map<
    string,
    {
      rawName: string
      cleanedName: string
      rawUnit: string | null
      extractedUnit: string | null
      rawCategory: string | null
      rawClassification: string | null
      rawSrp: number | null
      pricesByVisitKey: Record<string, number>
    }
  >()

  const sheetNames: string[] = []
  const formatsDetected = new Set<'matrix' | 'flat'>()
  const warnings: string[] = []
  let totalPriceEntries = 0

  workbook.eachSheet((sheet) => {
    if (sheet.rowCount < 2) return

    // Scan first 20 rows for banner dates and header row
    let bannerDate: string | null = parseFlexibleDate(sheet.name)
    let headerRowNumber = -1
    let commodityCol = -1
    let unitCol = -1
    let categoryCol = -1
    let classificationCol = -1
    let srpCol = -1
    let flatStoreCol = -1
    let flatDateCol = -1
    let flatPriceCol = -1

    const maxScanRow = Math.min(25, sheet.rowCount)
    for (let r = 1; r <= maxScanRow; r++) {
      const row = sheet.getRow(r)
      let rowCommodityCol = -1
      let rowUnitCol = -1
      let rowCategoryCol = -1
      let rowClassCol = -1
      let rowSrpCol = -1
      let rowStoreCol = -1
      let rowDateCol = -1
      let rowPriceCol = -1

      // If columns 1 and 2 are merged horizontally together, this row is a title banner or legend strip, not a table header
      const cell1 = row.getCell(1)
      const cell2 = row.getCell(2)
      const isHorizontallyMergedBanner = cell1.isMerged && cell2.isMerged && cell1.master.address === cell2.master.address

      const maxCol = Math.min(60, Math.max(sheet.columnCount, 15))
      for (let c = 1; c <= maxCol; c++) {
        const val = row.getCell(c).value
        const text = extractCellText(val)
        if (!text) continue

        if (!bannerDate && r <= 6) {
          const periodPart = text.match(/Monitored\s+Period\s*:\s*([^|]+)/i)?.[1]
          const foundDate = parseFlexibleDate(periodPart || text)
          if (foundDate) bannerDate = foundDate
        }

        if (isHorizontallyMergedBanner) continue

        if (rowCommodityCol < 0 && matchHeaderSynonym(text, 'commodity')) rowCommodityCol = c
        else if (rowUnitCol < 0 && matchHeaderSynonym(text, 'unit')) rowUnitCol = c
        else if (rowCategoryCol < 0 && matchHeaderSynonym(text, 'category')) rowCategoryCol = c
        else if (rowClassCol < 0 && matchHeaderSynonym(text, 'classification')) rowClassCol = c
        else if (rowSrpCol < 0 && matchHeaderSynonym(text, 'srp')) rowSrpCol = c
        else if (rowStoreCol < 0 && matchHeaderSynonym(text, 'store')) rowStoreCol = c
        else if (rowDateCol < 0 && matchHeaderSynonym(text, 'date')) rowDateCol = c
        else if (rowPriceCol < 0 && matchHeaderSynonym(text, 'price')) rowPriceCol = c
      }

      if (rowCommodityCol > 0 && (rowUnitCol > 0 || rowSrpCol > 0 || rowStoreCol > 0 || rowPriceCol > 0)) {
        headerRowNumber = r
        commodityCol = rowCommodityCol
        unitCol = rowUnitCol
        categoryCol = rowCategoryCol
        classificationCol = rowClassCol
        srpCol = rowSrpCol
        flatStoreCol = rowStoreCol
        flatDateCol = rowDateCol
        flatPriceCol = rowPriceCol
        break
      }
    }

    if (headerRowNumber < 0) {
      return
    }

    sheetNames.push(sheet.name)
    const isFlatLayout = flatStoreCol > 0 && flatPriceCol > 0

    if (isFlatLayout) {
      formatsDetected.add('flat')
      for (let r = headerRowNumber + 1; r <= sheet.rowCount; r++) {
        const row = sheet.getRow(r)
        const rawCommName = extractCellText(row.getCell(commodityCol).value)
        if (!rawCommName || isFooterOrStopRow(rawCommName)) continue

        const rawStoreName = extractCellText(row.getCell(flatStoreCol).value)
        if (!rawStoreName || isStatColumnHeader(rawStoreName)) continue

        const price = extractPriceNumber(row.getCell(flatPriceCol).value)
        if (price === null) continue

        const rawDateCell = flatDateCol > 0 ? row.getCell(flatDateCol).value : null
        const visitDate = parseFlexibleDate(rawDateCell) || bannerDate || today
        const rawDateText = flatDateCol > 0 ? extractCellText(rawDateCell) : null

        const visitKey = `${sheet.name}::${normalizeText(rawStoreName)}::${visitDate}`
        if (!storeVisitsMap.has(visitKey)) {
          const match = matchStoreEntity(rawStoreName, catalog.stores)
          storeVisitsMap.set(visitKey, {
            key: visitKey,
            sheetName: sheet.name,
            weekLabel: null,
            rawStoreName,
            rawDateText,
            monitoringDate: visitDate,
            action: match.action,
            matchedStoreId: match.matchedStoreId,
            confidence: match.confidence,
            matchQuality: match.matchQuality,
            newStoreName: rawStoreName.trim(),
            newStoreAddress: 'San Jose de Buenavista, Antique',
            candidates: match.candidates,
            priceCount: 0,
          })
        }

        const rawUnit = unitCol > 0 ? extractCellText(row.getCell(unitCol).value) || null : null
        const rawCategory = categoryCol > 0 ? extractCellText(row.getCell(categoryCol).value) || null : null
        const rawClassification =
          classificationCol > 0 ? extractCellText(row.getCell(classificationCol).value) || null : null
        const rawSrp = srpCol > 0 ? extractPriceNumber(row.getCell(srpCol).value) : null
        const { cleanedName, unit: extractedUnit } = extractEmbeddedUnitAndCleanName(rawCommName, rawUnit)

        const commKey = `${normalizeText(cleanedName)}|${normalizeUnitString(extractedUnit)}`
        let commEntry = commodityRowsMap.get(commKey)
        if (!commEntry) {
          commEntry = {
            rawName: rawCommName,
            cleanedName,
            rawUnit,
            extractedUnit,
            rawCategory,
            rawClassification,
            rawSrp,
            pricesByVisitKey: {},
          }
          commodityRowsMap.set(commKey, commEntry)
        }
        commEntry.pricesByVisitKey[visitKey] = price
        const visitCol = storeVisitsMap.get(visitKey)!
        visitCol.priceCount += 1
        totalPriceEntries += 1
      }
      return
    }

    // Matrix Layout (3-row merged headers like DTI Matrix, 2-row Store+Date headers, or 1-row Store headers)
    formatsDetected.add('matrix')
    const staticCols = [commodityCol, unitCol, categoryCol, classificationCol, srpCol].filter((c) => c > 0)
    const lastStaticCol = Math.max(...staticCols)

    // Determine how many rows the header block spans (e.g. Row 6..8 in standard DTI matrix)
    let dataStartRow = headerRowNumber + 1
    let storeNameRow = headerRowNumber
    let dateSubRow = -1
    let weekGroupRow = -1

    // Check if the commodity header cell is vertically merged (like Rows 6:8 in buildMonitoringMatrixWorkbook)
    const commHeaderCell = sheet.getCell(headerRowNumber, commodityCol)
    let mergedBottomRow = headerRowNumber
    for (let checkR = headerRowNumber + 1; checkR <= Math.min(headerRowNumber + 3, sheet.rowCount); checkR++) {
      const cell = sheet.getCell(checkR, commodityCol)
      if (cell.isMerged && cell.master.address === commHeaderCell.master.address) {
        mergedBottomRow = checkR
      }
    }

    if (mergedBottomRow >= headerRowNumber + 2) {
      // 3-row header block: Row H = Week label, Row H+1 = Store Name, Row H+2 = Inspection Date
      weekGroupRow = headerRowNumber
      storeNameRow = headerRowNumber + 1
      dateSubRow = headerRowNumber + 2
      dataStartRow = mergedBottomRow + 1
    } else if (mergedBottomRow === headerRowNumber + 1) {
      // 2-row header block: Row H = Store Name, Row H+1 = Inspection Date
      storeNameRow = headerRowNumber
      dateSubRow = headerRowNumber + 1
      dataStartRow = mergedBottomRow + 1
    } else {
      // Check if the row immediately below headerRowNumber has dates in the store columns rather than prices
      const nextRow = sheet.getRow(headerRowNumber + 1)
      const nextRowCommText = extractCellText(nextRow.getCell(commodityCol).value)
      if (!nextRowCommText) {
        dateSubRow = headerRowNumber + 1
        dataStartRow = headerRowNumber + 2
      }
    }

    // Map each dynamic column > lastStaticCol to a Store Visit
    const colToVisitKey = new Map<number, string>()
    const maxCol = Math.min(120, sheet.columnCount)

    for (let c = lastStaticCol + 1; c <= maxCol; c++) {
      const storeCellVal = sheet.getCell(storeNameRow, c).value
      const rawStoreName = extractCellText(storeCellVal)
      if (!rawStoreName) continue
      if (isStatColumnHeader(rawStoreName)) continue
      if (/^no\s+inspections\s+recorded/i.test(rawStoreName)) continue

      const weekCellVal = weekGroupRow > 0 ? sheet.getCell(weekGroupRow, c).value : null
      const weekLabel = weekCellVal ? extractCellText(weekCellVal) : null

      const dateCellVal = dateSubRow > 0 ? sheet.getCell(dateSubRow, c).value : null
      const rawDateText = dateCellVal ? extractCellText(dateCellVal) : null
      if (rawDateText && isStatColumnHeader(rawDateText)) continue

      // Extract date from dateSubRow, or from storeName header ("Store A (Sep 01, 2026)"), or weekLabel, or banner/sheet
      const resolvedDate =
        parseFlexibleDate(dateCellVal) ||
        parseFlexibleDate(rawStoreName) ||
        parseFlexibleDate(weekLabel) ||
        bannerDate ||
        today

      const cleanStoreHeader = rawStoreName.replace(/\(\s*\d{4}-\d{2}-\d{2}\s*\)$/, '').trim()
      const visitKey = `${sheet.name}::col${c}::${normalizeText(cleanStoreHeader)}::${resolvedDate}`
      colToVisitKey.set(c, visitKey)

      if (!storeVisitsMap.has(visitKey)) {
        const match = matchStoreEntity(cleanStoreHeader, catalog.stores)
        storeVisitsMap.set(visitKey, {
          key: visitKey,
          sheetName: sheet.name,
          weekLabel,
          rawStoreName: cleanStoreHeader,
          rawDateText,
          monitoringDate: resolvedDate,
          action: match.action,
          matchedStoreId: match.matchedStoreId,
          confidence: match.confidence,
          matchQuality: match.matchQuality,
          newStoreName: cleanStoreHeader,
          newStoreAddress: 'San Jose de Buenavista, Antique',
          candidates: match.candidates,
          priceCount: 0,
        })
      }
    }

    // Parse commodity data rows
    for (let r = dataStartRow; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r)
      const rawCommName = extractCellText(row.getCell(commodityCol).value)
      if (!rawCommName) continue
      if (isFooterOrStopRow(rawCommName)) break

      const rawUnit = unitCol > 0 ? extractCellText(row.getCell(unitCol).value) || null : null
      const rawCategory = categoryCol > 0 ? extractCellText(row.getCell(categoryCol).value) || null : null
      const rawClassification =
        classificationCol > 0 ? extractCellText(row.getCell(classificationCol).value) || null : null
      const rawSrp = srpCol > 0 ? extractPriceNumber(row.getCell(srpCol).value) : null

      const { cleanedName, unit: extractedUnit } = extractEmbeddedUnitAndCleanName(rawCommName, rawUnit)
      const commKey = `${normalizeText(cleanedName)}|${normalizeUnitString(extractedUnit)}`

      let commEntry = commodityRowsMap.get(commKey)
      if (!commEntry) {
        commEntry = {
          rawName: rawCommName,
          cleanedName,
          rawUnit,
          extractedUnit,
          rawCategory,
          rawClassification,
          rawSrp,
          pricesByVisitKey: {},
        }
        commodityRowsMap.set(commKey, commEntry)
      }

      colToVisitKey.forEach((visitKey, colIdx) => {
        const price = extractPriceNumber(row.getCell(colIdx).value)
        if (price !== null) {
          commEntry!.pricesByVisitKey[visitKey] = price
          const vCol = storeVisitsMap.get(visitKey)
          if (vCol) vCol.priceCount += 1
          totalPriceEntries += 1
        }
      })
    }
  })

  // Keep only store columns that have at least 1 recorded price (or keep all if none have prices yet)
  const allVisits = Array.from(storeVisitsMap.values())
  const activeVisits = allVisits.some((v) => v.priceCount > 0)
    ? allVisits.filter((v) => v.priceCount > 0)
    : allVisits

  // Resolve commodities against catalog
  const commodities: ParsedCommodityImportRow[] = []
  commodityRowsMap.forEach((entry, key) => {
    const hasPrices = Object.keys(entry.pricesByVisitKey).length > 0
    if (!hasPrices && totalPriceEntries > 0) return

    const match = matchCommodityEntity(
      {
        rawName: entry.rawName,
        cleanedName: entry.cleanedName,
        unit: entry.extractedUnit,
        category: entry.rawCategory,
        srp: entry.rawSrp,
      },
      catalog,
    )

    // Determine fallback SRP if creating a new commodity
    const observedPrices = Object.values(entry.pricesByVisitKey)
    const fallbackSrp =
      entry.rawSrp && entry.rawSrp > 0
        ? entry.rawSrp
        : observedPrices.length > 0
          ? Math.round((observedPrices.reduce((a, b) => a + b, 0) / observedPrices.length) * 100) / 100
          : 25

    commodities.push({
      key,
      rawName: entry.rawName,
      cleanedName: entry.cleanedName,
      rawUnit: entry.rawUnit,
      extractedUnit: entry.extractedUnit,
      rawCategory: entry.rawCategory,
      rawClassification: entry.rawClassification,
      rawSrp: entry.rawSrp,
      action: match.action,
      matchedSrpId: match.matchedSrpId,
      confidence: match.confidence,
      matchQuality: match.matchQuality,
      saveAlias: match.saveAlias,
      newCommodityName:
        entry.extractedUnit && !entry.cleanedName.toLowerCase().includes(entry.extractedUnit.toLowerCase())
          ? `${entry.cleanedName} (${entry.extractedUnit})`
          : entry.cleanedName,
      newUnit: entry.extractedUnit || 'pc',
      newCategory: entry.rawCategory || 'General Commodities',
      newClassification:
        entry.rawClassification && entry.rawClassification.toLowerCase().includes('prime')
          ? 'PRIME_COMMODITY'
          : 'BASIC_NECESSITY',
      newSrp: fallbackSrp,
      candidates: match.candidates,
      pricesByVisitKey: entry.pricesByVisitKey,
    })
  })

  if (sheetNames.length === 0) {
    warnings.push('No recognizable commodity monitoring table was found in the uploaded file.')
  } else if (totalPriceEntries === 0) {
    warnings.push('Headers were recognized, but no numeric retail prices were found in the store columns.')
  }

  const detectedFormat: 'matrix' | 'flat' | 'mixed' =
    formatsDetected.size > 1 ? 'mixed' : formatsDetected.has('flat') ? 'flat' : 'matrix'

  return {
    fileName,
    detectedFormat,
    sheetNames,
    storeVisits: activeVisits,
    commodities,
    totalPriceEntries,
    warnings,
  }
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1]
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        currentField += ch
      }
    } else {
      if (ch === '"') {
        inQuotes = true
      } else if (ch === ',') {
        currentRow.push(currentField.trim())
        currentField = ''
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && next === '\n') i++
        currentRow.push(currentField.trim())
        if (currentRow.some((cell) => cell !== '')) rows.push(currentRow)
        currentRow = []
        currentField = ''
      } else {
        currentField += ch
      }
    }
  }
  currentRow.push(currentField.trim())
  if (currentRow.some((cell) => cell !== '')) rows.push(currentRow)
  return rows
}

/**
 * Reads an uploaded `.xlsx` or `.csv` file in the browser and returns a smart reconciliation draft.
 */
export async function parseMonitoringExcelFile(
  file: File,
  catalog: MonitoringImportCatalog,
): Promise<ParsedMonitoringImportDraft> {
  const workbook = new ExcelJS.Workbook()
  const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv'

  if (isCsv) {
    const text = await file.text()
    const sheet = workbook.addWorksheet('Imported CSV')
    const rows = parseCsvLines(text)
    rows.forEach((r) => sheet.addRow(r))
  } else {
    const arrayBuffer = await file.arrayBuffer()
    await workbook.xlsx.load(arrayBuffer)
  }

  return parseMonitoringWorkbook(workbook, catalog, file.name)
}

/**
 * Converts the user-reconciled `ParsedMonitoringImportDraft` into the structured API payload
 * for `POST /api/admin/monitoring-records-import`.
 */
export function buildImportRequestPayload(
  draft: ParsedMonitoringImportDraft,
  options: {
    duplicateMode: 'merge' | 'skip'
    officerUserId?: number
  },
): MonitoringImportRequestPayload {
  const newStoresMap = new Map<string, MonitoringImportNewStore>()
  const newCommoditiesMap = new Map<string, MonitoringImportNewCommodity>()
  const learnedAliases: MonitoringImportLearnedAlias[] = []
  const seenAliases = new Set<string>()

  // 1. Collect new commodities and learned aliases
  draft.commodities.forEach((comm) => {
    if (comm.action === 'skip') return

    if (comm.action === 'create') {
      const tempKey = `new_comm_${comm.key}`
      newCommoditiesMap.set(tempKey, {
        temp_key: tempKey,
        commodity_name: comm.newCommodityName.trim() || comm.rawName.trim(),
        unit: comm.newUnit.trim() || null,
        category: comm.newCategory.trim() || 'General',
        regulatory_classification: comm.newClassification,
        baseline_price: comm.newSrp > 0 ? comm.newSrp : 25,
      })
      if (comm.saveAlias && normalizeText(comm.rawName) !== normalizeText(comm.newCommodityName)) {
        const aliasNorm = normalizeText(comm.rawName)
        if (aliasNorm && !seenAliases.has(aliasNorm)) {
          seenAliases.add(aliasNorm)
          learnedAliases.push({
            alias_name: comm.rawName.trim(),
            commodity_temp_key: tempKey,
          })
        }
      }
    } else if (comm.action === 'map' && comm.matchedSrpId) {
      if (comm.saveAlias) {
        const aliasNorm = normalizeText(comm.rawName)
        if (aliasNorm && !seenAliases.has(aliasNorm)) {
          seenAliases.add(aliasNorm)
          learnedAliases.push({
            alias_name: comm.rawName.trim(),
            srp_id: comm.matchedSrpId,
          })
        }
      }
    }
  })

  // 2. Collect store visits and new stores
  const visits: MonitoringImportVisitPayload[] = []

  draft.storeVisits.forEach((visitCol) => {
    if (visitCol.action === 'skip') return

    let storeId: number | undefined
    let storeTempKey: string | undefined

    if (visitCol.action === 'map' && visitCol.matchedStoreId) {
      storeId = visitCol.matchedStoreId
    } else if (visitCol.action === 'create') {
      const normStore = normalizeText(visitCol.newStoreName || visitCol.rawStoreName)
      storeTempKey = `new_store_${normStore}`
      if (!newStoresMap.has(storeTempKey)) {
        newStoresMap.set(storeTempKey, {
          temp_key: storeTempKey,
          store_name: (visitCol.newStoreName || visitCol.rawStoreName).trim(),
          address: visitCol.newStoreAddress.trim() || 'San Jose de Buenavista, Antique',
        })
      }
    } else {
      return
    }

    const items: MonitoringImportVisitPayload['items'] = []
    draft.commodities.forEach((comm) => {
      if (comm.action === 'skip') return
      const price = comm.pricesByVisitKey[visitCol.key]
      if (price === undefined || price === null || price <= 0) return

      if (comm.action === 'map' && comm.matchedSrpId) {
        items.push({
          srp_id: comm.matchedSrpId,
          recorded_price: price,
        })
      } else if (comm.action === 'create') {
        items.push({
          commodity_temp_key: `new_comm_${comm.key}`,
          recorded_price: price,
        })
      }
    })

    if (items.length > 0) {
      visits.push({
        store_id: storeId,
        store_temp_key: storeTempKey,
        monitoring_date: visitCol.monitoringDate,
        officer_user_id: options.officerUserId,
        items,
      })
    }
  })

  return {
    duplicate_mode: options.duplicateMode,
    officer_user_id: options.officerUserId,
    new_stores: Array.from(newStoresMap.values()),
    new_commodities: Array.from(newCommoditiesMap.values()),
    learned_aliases: learnedAliases,
    visits,
  }
}
