import ExcelJS from 'exceljs'
import type { MonitoringMatrixCommodity, MonitoringMatrixData, MonitoringMatrixEstablishment } from '../types/admin'

export function cleanCommodityName(name: string, unit: string | null): string {
  let cleaned = name.trim()
  if (unit && unit.trim()) {
    const u = unit.trim()
    const escaped = u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    cleaned = cleaned.replace(new RegExp(`\\s*\\(?\\s*${escaped}\\s*\\)?$`, 'i'), '').trim()
    cleaned = cleaned.replace(new RegExp(`\\s*-\\s*\\(?\\s*${escaped}\\s*\\)?$`, 'i'), '').trim()
  }
  // Strip trailing packaging specifications like (155g), (500mL), (1L), (6pcs./pack), (#03)
  cleaned = cleaned.replace(/\s*\(\s*\d+(\.\d+)?\s*(g|kg|ml|l|oz|pcs|pc|pack|can|btl|bottle|sachets?|m)\s*\)$/i, '').trim()
  cleaned = cleaned.replace(/\s*\(\s*#\d+\s*\)$/i, '').trim()
  return cleaned || name
}

/** Lowest, highest and their midpoint across one week's establishments; midpoint computed in whole cents. */
export function weeklyPriceStats(prices: number[]): { min: number; max: number; avg: number } | null {
  if (prices.length === 0) return null
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  return { min, max, avg: Math.round((Math.round(min * 100) + Math.round(max * 100)) / 2) / 100 }
}

export function buildMonitoringMatrixWorkbook(data: MonitoringMatrixData, periodLabel: string): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'PRICE-Watch DTI Antique'
  workbook.created = new Date()
  const storeColumnWidth = 18

  const sheet = workbook.addWorksheet('Price Monitoring Matrix', {
    views: [{ showGridLines: false }],
    // Wide periods print across several pages with the commodity columns and headers repeated, never shrunk to fit.
    pageSetup: { orientation: 'landscape', paperSize: 9, printTitlesRow: '6:8', printTitlesColumn: 'A:E' },
  })

  // Color Palette - Unified DTI Government Theme
  const navyHeaderFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1B365D' }, // DTI Deep Authority Navy
  }
  const weekHeaderFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F233D' }, // Premium Dark Navy
  }
  const storeHeaderFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF23456F' }, // DTI Medium Slate Navy
  }
  const dateHeaderFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF1F5F9' }, // Light Slate Ice Tint
  }
  const bannerSurfaceFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF8FAFC' }, // Crisp Official Masthead Surface
  }
  const bannerHighlightFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFEFF6FF' }, // Soft Royal Ice Highlight
  }
  const legendBarFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF1F5F9' }, // Slate Legend Strip
  }
  const srpColumnFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFEEF2FF' }, // Soft Indigo Reference Tint (Even Row)
  }
  const srpColumnZebraFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE0E7FF' }, // Soft Indigo Reference Tint (Zebra Row)
  }
  const anomalyFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFFEF3C7' }, // Amber warning background
  }
  const zebraFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF8FAFC' }, // Light Slate Tint
  }
  const summaryFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2E8F0' }, // Cool Slate Fill
  }

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  }

  const anomalyBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFF59E0B' } },
    bottom: { style: 'thin', color: { argb: 'FFF59E0B' } },
    left: { style: 'thin', color: { argb: 'FFF59E0B' } },
    right: { style: 'thin', color: { argb: 'FFF59E0B' } },
  }

  const headerBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF475569' } },
    bottom: { style: 'thin', color: { argb: 'FF475569' } },
    left: { style: 'thin', color: { argb: 'FF475569' } },
    right: { style: 'thin', color: { argb: 'FF475569' } },
  }

  const dividerRightBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'medium', color: { argb: 'FF64748B' } },
  }

  const doubleBottomBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'double', color: { argb: 'FF1E293B' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  }

  // 1. Calculate dynamic weekly columns: each week's stores, then its MIN / MAX / AVERAGE block
  let currentCol = 6
  type ColumnMapping = { colIndex: number; store: MonitoringMatrixEstablishment }
  type StatColumn = { colIndex: number; kind: 'min' | 'max' | 'avg'; establishments: MonitoringMatrixEstablishment[] }
  const colMappings: ColumnMapping[] = []
  const statCols: StatColumn[] = []
  let longestStoreName = 0
  const statHeaders = [
    { kind: 'min' as const, label: 'MIN', note: 'Lowest' },
    { kind: 'max' as const, label: 'MAX', note: 'Highest' },
    { kind: 'avg' as const, label: 'AVERAGE', note: '(Min+Max)/2' },
  ]
  // The week's closing divider sits on its AVERAGE column
  const borderFor = (col: number, base: Partial<ExcelJS.Borders>) =>
    statCols.some((s) => s.kind === 'avg' && s.colIndex === col)
      ? { ...base, right: { style: 'medium' as const, color: { argb: 'FF64748B' } } }
      : base

  const weeks = data.weeks || []
  if (weeks.length === 0) {
    sheet.mergeCells(6, currentCol, 8, currentCol)
    const emptyCell = sheet.getCell(6, currentCol)
    emptyCell.value = 'No Inspections Recorded in Period'
    emptyCell.fill = weekHeaderFill
    emptyCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    emptyCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
    currentCol++
  } else {
    weeks.forEach((week) => {
      const stores = week.establishments || []
      if (stores.length === 0) return

      const weekStartCol = currentCol
      const weekEndCol = currentCol + stores.length + statHeaders.length - 1

      // Row 6: Week Group Header (Merged across all stores and the week's summary columns)
      sheet.mergeCells(6, weekStartCol, 6, weekEndCol)
      const weekCell = sheet.getCell(6, weekStartCol)
      weekCell.value = week.week_label.toUpperCase()
      weekCell.fill = weekHeaderFill
      weekCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
      weekCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
      weekCell.border = headerBorder

      for (let c = weekStartCol; c <= weekEndCol; c++) {
        sheet.getCell(6, c).fill = weekHeaderFill
        sheet.getCell(6, c).border = headerBorder
      }

      // Store Columns
      stores.forEach((store) => {
        longestStoreName = Math.max(longestStoreName, store.store_name.length)
        // Row 7: Store Name
        const storeCell = sheet.getCell(7, currentCol)
        storeCell.value = store.store_name
        storeCell.fill = storeHeaderFill
        storeCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
        storeCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
        storeCell.border = headerBorder

        // Row 8: Inspection Date
        const dateCell = sheet.getCell(8, currentCol)
        dateCell.value = store.monitoring_date_formatted || store.monitoring_date
        dateCell.fill = dateHeaderFill
        dateCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } }
        dateCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
        dateCell.border = headerBorder

        colMappings.push({ colIndex: currentCol, store })
        currentCol++
      })

      // Weekly MIN / MAX / AVERAGE Columns
      statHeaders.forEach((stat) => {
        const labelCell = sheet.getCell(7, currentCol)
        labelCell.value = stat.label
        labelCell.fill = navyHeaderFill
        labelCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
        labelCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
        labelCell.border = headerBorder

        const noteCell = sheet.getCell(8, currentCol)
        noteCell.value = stat.note
        noteCell.fill = summaryFill
        noteCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } }
        noteCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
        noteCell.border = headerBorder

        statCols.push({ colIndex: currentCol, kind: stat.kind, establishments: stores })
        currentCol++
      })
    })
  }

  const lastCol = Math.max(currentCol - 1, 5)

  // 2. Banner Rows (1 to 4) & Row 5 Visual Legend Bar
  const bannerRows = [
    {
      text: 'DEPARTMENT OF TRADE AND INDUSTRY — REGION VI (WESTERN VISAYAS)',
      font: { size: 12, bold: true, color: { argb: 'FF1B365D' } },
      fill: bannerSurfaceFill,
    },
    {
      text: 'PROVINCIAL OFFICE OF ANTIQUE — CONSUMER PROTECTION DIVISION',
      font: { size: 10, bold: true, color: { argb: 'FF334155' } },
      fill: bannerSurfaceFill,
    },
    {
      text: 'WEEKLY COMMODITY PRICE MONITORING MATRIX (R.A. 7581 / PRICE ACT)',
      font: { size: 14, bold: true, color: { argb: 'FF0F172A' } },
      fill: bannerHighlightFill,
    },
    {
      text: `Target Pilot Area: San Jose de Buenavista, Antique | Monitored Period: ${periodLabel} | Generated: ${new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' })}`,
      font: { size: 9, italic: true, color: { argb: 'FF475569' } },
      fill: bannerSurfaceFill,
    },
  ]
  bannerRows.forEach((banner, i) => {
    const rowIdx = i + 1
    sheet.mergeCells(rowIdx, 1, rowIdx, 5)
    for (let c = 1; c <= 5; c++) {
      const cCell = sheet.getCell(rowIdx, c)
      cCell.fill = banner.fill
      cCell.border = {
        top: rowIdx === 1 ? { style: 'medium', color: { argb: 'FF1B365D' } } : undefined,
        bottom: rowIdx === 4 ? { style: 'thin', color: { argb: 'FFCBD5E1' } } : undefined,
        left: c === 1 ? { style: 'thick', color: { argb: 'FF1D4ED8' } } : undefined,
        right: c === 5 ? { style: 'thin', color: { argb: 'FFCBD5E1' } } : undefined,
      }
    }
    const cell = sheet.getCell(rowIdx, 1)
    cell.value = banner.text
    cell.font = { name: 'Calibri', ...banner.font }
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 }
  })

  // Row 5: Compact Legend & Visual Reference Key
  sheet.mergeCells(5, 1, 5, 5)
  for (let c = 1; c <= 5; c++) {
    sheet.getCell(5, c).fill = legendBarFill
    sheet.getCell(5, c).border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: c === 1 ? { style: 'thick', color: { argb: 'FF1B365D' } } : undefined,
      right: c === 5 ? { style: 'thin', color: { argb: 'FFCBD5E1' } } : undefined,
    }
  }
  const legendCell = sheet.getCell(5, 1)
  legendCell.value =
    'LEGEND:   [ ■ Amber ] Flagged Anomaly (>SRP or >10% Spike)   •   [ ■ Indigo Col E ] Official SRP Baseline   •   [ ■ Slate ] Weekly Summary (Min/Max/Avg)   •   [ — ] Not Monitored'
  legendCell.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FF334155' } }
  legendCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 }

  // 3. Static Commodity Columns A-E (Rows 6 to 8 vertically merged)
  const staticHeaders = [
    { col: 1, label: 'COMMODITY NAME', align: 'left' as const, width: 40 },
    { col: 2, label: 'UNIT', align: 'center' as const, width: 8 },
    { col: 3, label: 'CATEGORY', align: 'left' as const, width: 34 },
    { col: 4, label: 'CLASSIFICATION', align: 'center' as const, width: 20 },
    { col: 5, label: 'SRP (₱)', align: 'center' as const, width: 12 },
  ]

  staticHeaders.forEach((h) => {
    sheet.mergeCells(6, h.col, 8, h.col)
    for (let r = 6; r <= 8; r++) {
      sheet.getCell(r, h.col).fill = navyHeaderFill
      sheet.getCell(r, h.col).border = headerBorder
    }
    const topCell = sheet.getCell(6, h.col)
    topCell.value = h.label
    topCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
    topCell.alignment = { vertical: 'middle', horizontal: h.align, wrapText: true }
    sheet.getColumn(h.col).width = h.width
  })

  // Track counts per store for summary footer
  const storeMonitoredCounts: Record<number, number> = {}
  const storeAnomalyCounts: Record<number, number> = {}
  colMappings.forEach((m) => {
    storeMonitoredCounts[m.colIndex] = 0
    storeAnomalyCounts[m.colIndex] = 0
  })

  // 4. Data Rows (Row 9+)
  let currentRow = 9
  const commodities = data.commodities || []

  commodities.forEach((comm, idx) => {
    const isZebra = idx % 2 === 1
    const rowFill = isZebra ? zebraFill : undefined

    // Col A: Commodity Name
    const nameCell = sheet.getCell(currentRow, 1)
    nameCell.value = cleanCommodityName(comm.commodity_name, comm.unit)
    nameCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } }
    nameCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
    nameCell.border = thinBorder
    if (rowFill) nameCell.fill = rowFill

    // Col B: Unit
    const unitCell = sheet.getCell(currentRow, 2)
    unitCell.value = comm.unit || '—'
    unitCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF334155' } }
    unitCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
    unitCell.border = thinBorder
    if (rowFill) unitCell.fill = rowFill

    // Col C: Category
    const catCell = sheet.getCell(currentRow, 3)
    catCell.value = comm.category || 'General'
    catCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF334155' } }
    catCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
    catCell.border = thinBorder
    if (rowFill) catCell.fill = rowFill

    // Col D: Classification
    const isPrime = String(comm.regulatory_classification || '').toLowerCase().includes('prime')
    const classCell = sheet.getCell(currentRow, 4)
    classCell.value = comm.regulatory_classification
    classCell.font = {
      name: 'Calibri',
      size: 10,
      bold: !isPrime,
      color: { argb: isPrime ? 'FF475569' : 'FF1E3A8A' },
    }
    classCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
    classCell.border = thinBorder
    if (rowFill) classCell.fill = rowFill

    // Col E: SRP (Accented Reference Column)
    const srpCell = sheet.getCell(currentRow, 5)
    srpCell.value = comm.srp
    srpCell.numFmt = '#,##0.00'
    srpCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E3A8A' } }
    srpCell.alignment = { vertical: 'middle', horizontal: 'center' }
    srpCell.border = dividerRightBorder
    srpCell.fill = isZebra ? srpColumnZebraFill : srpColumnFill

    // Dynamic Columns: Recorded Prices
    colMappings.forEach((map) => {
      const priceCell = sheet.getCell(currentRow, map.colIndex)
      priceCell.border = thinBorder

      const recorded = map.store.prices[comm.id]

      if (recorded && recorded.recorded_price != null) {
        priceCell.value = recorded.recorded_price
        priceCell.numFmt = '#,##0.00'
        priceCell.alignment = { vertical: 'middle', horizontal: 'right' }
        storeMonitoredCounts[map.colIndex] = (storeMonitoredCounts[map.colIndex] || 0) + 1

        if (recorded.is_anomaly) {
          priceCell.fill = anomalyFill
          priceCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFB45309' } }
          priceCell.border = anomalyBorder
          storeAnomalyCounts[map.colIndex] = (storeAnomalyCounts[map.colIndex] || 0) + 1
        } else {
          priceCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } }
          if (rowFill) priceCell.fill = rowFill
        }
      } else {
        priceCell.value = '—'
        priceCell.alignment = { vertical: 'middle', horizontal: 'center' }
        priceCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF94A3B8' } }
        if (rowFill) priceCell.fill = rowFill
      }
    })

    // Weekly Summary Columns: MIN / MAX / AVERAGE of this commodity across the week's establishments
    statCols.forEach((stat) => {
      const statCell = sheet.getCell(currentRow, stat.colIndex)
      const stats = weeklyPriceStats(
        stat.establishments
          .map((store) => store.prices[comm.id]?.recorded_price)
          .filter((price): price is number => price != null),
      )
      statCell.fill = summaryFill
      statCell.border = borderFor(stat.colIndex, thinBorder)
      if (stats) {
        statCell.value = stats[stat.kind]
        statCell.numFmt = '#,##0.00'
        statCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } }
        statCell.alignment = { vertical: 'middle', horizontal: 'right' }
      } else {
        statCell.value = '—'
        statCell.font = { name: 'Calibri', size: 10, color: { argb: 'FF94A3B8' } }
        statCell.alignment = { vertical: 'middle', horizontal: 'center' }
      }
    })

    currentRow++
  })

  // 5. Summary Footer Rows
  // Summary Row 1: Total Monitored Items
  sheet.mergeCells(currentRow, 1, currentRow, 5)
  const sumLabel1 = sheet.getCell(currentRow, 1)
  sumLabel1.value = 'TOTAL MONITORED ITEMS'
  sumLabel1.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
  sumLabel1.fill = navyHeaderFill
  sumLabel1.alignment = { vertical: 'middle', horizontal: 'right' }
  for (let c = 1; c <= 5; c++) {
    sheet.getCell(currentRow, c).fill = navyHeaderFill
    sheet.getCell(currentRow, c).border = thinBorder
  }
  sheet.getCell(currentRow, 5).border = dividerRightBorder

  colMappings.forEach((map) => {
    const sumCell = sheet.getCell(currentRow, map.colIndex)
    const count = storeMonitoredCounts[map.colIndex] || 0
    sumCell.value = `${count} items`
    sumCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E293B' } }
    sumCell.alignment = { vertical: 'middle', horizontal: 'center' }
    sumCell.fill = summaryFill
    sumCell.border = thinBorder
  })
  statCols.forEach((stat) => {
    const blankCell = sheet.getCell(currentRow, stat.colIndex)
    blankCell.fill = summaryFill
    blankCell.border = borderFor(stat.colIndex, thinBorder)
  })
  sheet.getRow(currentRow).height = 22
  currentRow++

  // Summary Row 2: Price Anomalies Flagged
  sheet.mergeCells(currentRow, 1, currentRow, 5)
  const sumLabel2 = sheet.getCell(currentRow, 1)
  sumLabel2.value = 'PRICE ANOMALIES FLAGGED (>10% SRP)'
  sumLabel2.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } }
  sumLabel2.fill = weekHeaderFill
  sumLabel2.alignment = { vertical: 'middle', horizontal: 'right' }
  for (let c = 1; c <= 5; c++) {
    sheet.getCell(currentRow, c).fill = weekHeaderFill
    sheet.getCell(currentRow, c).border = doubleBottomBorder
  }
  sheet.getCell(currentRow, 5).border = { ...doubleBottomBorder, right: { style: 'medium', color: { argb: 'FF64748B' } } }

  colMappings.forEach((map) => {
    const anomCell = sheet.getCell(currentRow, map.colIndex)
    const count = storeAnomalyCounts[map.colIndex] || 0
    anomCell.value = count > 0 ? `${count} flagged` : '0'
    anomCell.font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: count > 0 ? 'FFB45309' : 'FF1E293B' },
    }
    anomCell.alignment = { vertical: 'middle', horizontal: 'center' }
    anomCell.fill = count > 0 ? anomalyFill : summaryFill
    anomCell.border = doubleBottomBorder
  })
  statCols.forEach((stat) => {
    const blankCell = sheet.getCell(currentRow, stat.colIndex)
    blankCell.fill = summaryFill
    blankCell.border = borderFor(stat.colIndex, doubleBottomBorder)
  })
  sheet.getRow(currentRow).height = 22
  currentRow++

  // 6. Official DTI Certification & Signatory Block (Print & Regulatory Filing Ready)
  currentRow++ // Spacer row
  const certRow = currentRow
  sheet.mergeCells(certRow, 1, certRow, 5)
  const certCell = sheet.getCell(certRow, 1)
  certCell.value =
    'CERTIFICATION: We hereby certify that the retail prices recorded in this matrix were gathered during official DTI price monitoring inspections in accordance with Republic Act No. 7581 (The Price Act).'
  certCell.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF475569' } }
  certCell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
  sheet.getRow(certRow).height = 22
  currentRow++

  const sigHeaderRow = currentRow
  sheet.mergeCells(sigHeaderRow, 2, sigHeaderRow, 3)
  sheet.mergeCells(sigHeaderRow, 4, sigHeaderRow, 5)
  const sigHeaders = [
    { col: 1, label: 'PREPARED / MONITORED BY:' },
    { col: 2, label: 'REVIEWED & EVALUATED BY:' },
    { col: 4, label: 'NOTED & APPROVED BY:' },
  ]
  sigHeaders.forEach((sh) => {
    const cell = sheet.getCell(sigHeaderRow, sh.col)
    cell.value = sh.label
    cell.font = { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FF475569' } }
    cell.alignment = { vertical: 'bottom', horizontal: 'left' }
  })
  sheet.getRow(sigHeaderRow).height = 20
  currentRow++

  const sigLineRow = currentRow
  sheet.mergeCells(sigLineRow, 2, sigLineRow, 3)
  sheet.mergeCells(sigLineRow, 4, sigLineRow, 5)
  const sigTitles = [
    { col: 1, title: 'Field Monitoring Officer — DTI Antique' },
    { col: 2, title: 'Trade & Industry Development Specialist (CPD)' },
    { col: 4, title: 'Provincial Director — DTI Antique Provincial Office' },
  ]
  sigTitles.forEach((st) => {
    const cell = sheet.getCell(sigLineRow, st.col)
    cell.value = `__________________________________________\n${st.title}`
    cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF1E293B' } }
    cell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true }
  })
  sheet.getRow(sigLineRow).height = 34

  // 7. Row Heights and Column Widths
  sheet.getRow(1).height = 28
  sheet.getRow(2).height = 18
  sheet.getRow(3).height = 28
  sheet.getRow(4).height = 24
  sheet.getRow(5).height = 18
  sheet.getRow(6).height = 26
  // ponytail: Character widths approximate Excel wrapping; measure text only if a real store name clips.
  sheet.getRow(7).height = Math.max(48, Math.ceil(longestStoreName / storeColumnWidth) * 16)
  sheet.getRow(8).height = 28

  for (let c = 6; c <= lastCol; c++) {
    sheet.getColumn(c).width = storeColumnWidth
  }

  return workbook
}

export async function exportMonitoringMatrixExcel(data: MonitoringMatrixData, periodLabel: string): Promise<void> {
  const workbook = buildMonitoringMatrixWorkbook(data, periodLabel)

  // Trigger Browser Download
  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = window.URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  const safePeriod = periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase()
  const dateStr = new Date().toISOString().split('T')[0]
  anchor.download = `DTI_Antique_Price_Monitoring_Matrix_${safePeriod}_${dateStr}.xlsx`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.URL.revokeObjectURL(url)
}

/**
 * Builds and downloads a pre-populated blank DTI Monitoring Matrix Excel template
 * so encoders can fill in historical or field prices and import it straight into PRICE-Watch.
 */
export async function downloadBlankMonitoringTemplateExcel(
  stores: Array<{ id: number; store_name: string }>,
  commodities: MonitoringMatrixCommodity[],
): Promise<void> {
  const today = new Date().toISOString().split('T')[0]
  const formattedToday = new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: '2-digit' })
  const templateStores: MonitoringMatrixEstablishment[] = (
    stores.length > 0
      ? stores.slice(0, 10)
      : [
          { id: 1, store_name: 'Antique City Square' },
          { id: 2, store_name: 'CPT Mart- Antique Branch' },
          { id: 3, store_name: 'HARO MART' },
        ]
  ).map((s) => ({
    store_id: s.id,
    store_name: s.store_name,
    monitoring_date: today,
    monitoring_date_formatted: formattedToday,
    prices: {},
  }))

  const templateData: MonitoringMatrixData = {
    period: 'this_week',
    date_range: { from: today, to: today },
    generated_at: new Date().toISOString(),
    commodities,
    weeks: [
      {
        week_number: 1,
        week_key: `${today}_${today}`,
        week_label: `WEEK 1 (${formattedToday})`,
        starts_at: today,
        ends_at: today,
        establishments: templateStores,
      },
    ],
  }

  const workbook = buildMonitoringMatrixWorkbook(templateData, 'Import Template')
  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = window.URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `DTI_Antique_Price_Monitoring_Import_Template_${today}.xlsx`
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.URL.revokeObjectURL(url)
}
