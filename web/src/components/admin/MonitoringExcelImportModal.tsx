import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  Tag,
  Upload,
  X,
} from 'lucide-react'
import { adminApi } from '../../services/adminApi'
import type {
  MonitoringImportCatalog,
  MonitoringImportResultSummary,
  MonitoringMatrixCommodity,
} from '../../types/admin'
import {
  buildImportRequestPayload,
  parseMonitoringExcelFile,
  type ParsedCommodityImportRow,
  type ParsedMonitoringImportDraft,
  type ParsedStoreVisitColumn,
} from '../../utils/monitoringExcelImport'
import { downloadBlankMonitoringTemplateExcel } from '../../utils/monitoringExcelExport'

interface MonitoringExcelImportModalProps {
  isOpen: boolean
  onClose: () => void
  onImported: () => void
}

export function MonitoringExcelImportModal({
  isOpen,
  onClose,
  onImported,
}: MonitoringExcelImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [catalog, setCatalog] = useState<MonitoringImportCatalog | null>(null)
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [catalogError, setCatalogError] = useState<string | null>(null)

  const [parsing, setParsing] = useState(false)
  const [parseError, setParseError] = useState<string | null>(null)
  const [parsedWorkbook, setParsedWorkbook] = useState<ParsedMonitoringImportDraft | null>(null)

  const [storeColumns, setStoreColumns] = useState<ParsedStoreVisitColumn[]>([])
  const [commodityRows, setCommodityRows] = useState<ParsedCommodityImportRow[]>([])
  const [duplicateMode, setDuplicateMode] = useState<'merge' | 'skip'>('merge')
  const [selectedOfficerId, setSelectedOfficerId] = useState<number | null>(null)

  const [activeTab, setActiveTab] = useState<'stores' | 'commodities'>('stores')
  const [commodityFilter, setCommodityFilter] = useState<'all' | 'review' | 'matched'>('all')
  const [commoditySearch, setCommoditySearch] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [importResult, setImportResult] = useState<MonitoringImportResultSummary | null>(null)
  const [downloadingTemplate, setDownloadingTemplate] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    let active = true
    setLoadingCatalog(true)
    setCatalogError(null)
    adminApi
      .getMonitoringImportCatalog()
      .then((res) => {
        if (!active) return
        setCatalog(res)
        if (res.officers.length > 0 && selectedOfficerId === null) {
          setSelectedOfficerId(res.officers[0].id)
        }
      })
      .catch((err: any) => {
        if (!active) return
        setCatalogError(err?.response?.data?.message ?? 'Unable to load store and commodity catalog for import.')
      })
      .finally(() => {
        if (active) setLoadingCatalog(false)
      })
    return () => {
      active = false
    }
  }, [isOpen])

  const resetWizard = () => {
    setParsedWorkbook(null)
    setStoreColumns([])
    setCommodityRows([])
    setParseError(null)
    setSubmitError(null)
    setImportResult(null)
    setCommodityFilter('all')
    setCommoditySearch('')
    setActiveTab('stores')
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleFileSelected = async (file: File) => {
    if (!catalog) return
    setParsing(true)
    setParseError(null)
    setSubmitError(null)
    setImportResult(null)
    try {
      const parsed = await parseMonitoringExcelFile(file, catalog)
      if (parsed.storeVisits.length === 0 || parsed.commodities.length === 0) {
        setParseError(
          parsed.warnings[0] ??
            'No store columns or commodity rows with valid prices were found in the uploaded file.'
        )
        setParsedWorkbook(null)
        return
      }
      setParsedWorkbook(parsed)
      setStoreColumns(parsed.storeVisits)
      setCommodityRows(parsed.commodities)

      const unmappedStores = parsed.storeVisits.filter((s) => s.matchQuality !== 'exact').length
      const unmappedCommodities = parsed.commodities.filter(
        (c) => c.matchQuality !== 'exact' && c.matchQuality !== 'alias'
      ).length
      if (unmappedStores === 0 && unmappedCommodities > 0) {
        setActiveTab('commodities')
      } else {
        setActiveTab('stores')
      }
    } catch (err: any) {
      setParseError(err?.message ?? 'Unable to parse spreadsheet. Please upload a valid .xlsx or .csv file.')
    } finally {
      setParsing(false)
    }
  }

  const handleDownloadTemplate = async () => {
    if (!catalog) return
    setDownloadingTemplate(true)
    try {
      const templateCommodities: MonitoringMatrixCommodity[] = catalog.commodities.map((c) => ({
        id: c.id,
        commodity_key: c.commodity_key ?? null,
        commodity_name: c.commodity_name,
        unit: c.unit,
        category: c.category,
        regulatory_classification: c.regulatory_classification,
        srp: c.baseline_price,
      }))
      await downloadBlankMonitoringTemplateExcel(catalog.stores, templateCommodities)
    } finally {
      setDownloadingTemplate(false)
    }
  }

  const updateStoreColumn = (key: string, patch: Partial<ParsedStoreVisitColumn>) => {
    setStoreColumns((prev) => prev.map((col) => (col.key === key ? { ...col, ...patch } : col)))
  }

  const updateCommodityRow = (key: string, patch: Partial<ParsedCommodityImportRow>) => {
    setCommodityRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }

  const filteredCommodities = useMemo(() => {
    const q = commoditySearch.trim().toLowerCase()
    return commodityRows.filter((row) => {
      if (commodityFilter === 'review') {
        const needsReview =
          row.action === 'create' ||
          row.matchQuality === 'none' ||
          row.matchQuality === 'fuzzy' ||
          row.matchQuality === 'suggested'
        if (!needsReview) return false
      } else if (commodityFilter === 'matched') {
        const isMatched =
          row.action === 'map' && (row.matchQuality === 'exact' || row.matchQuality === 'alias')
        if (!isMatched) return false
      }
      if (!q) return true
      return (
        row.rawName.toLowerCase().includes(q) ||
        row.newCommodityName.toLowerCase().includes(q) ||
        (row.rawCategory ?? '').toLowerCase().includes(q)
      )
    })
  }, [commodityRows, commodityFilter, commoditySearch])

  const livePayloadPreview = useMemo(() => {
    if (!parsedWorkbook) return null
    return buildImportRequestPayload(
      {
        ...parsedWorkbook,
        storeVisits: storeColumns,
        commodities: commodityRows,
      },
      {
        duplicateMode,
        officerUserId: selectedOfficerId ?? undefined,
      }
    )
  }, [parsedWorkbook, storeColumns, commodityRows, duplicateMode, selectedOfficerId])

  const totalPreparedItems = useMemo(() => {
    if (!livePayloadPreview) return 0
    return livePayloadPreview.visits.reduce((acc, v) => acc + v.items.length, 0)
  }, [livePayloadPreview])

  const reviewStoreCount = useMemo(
    () =>
      storeColumns.filter(
        (col) =>
          col.action === 'create' ||
          col.matchQuality === 'fuzzy' ||
          col.matchQuality === 'suggested' ||
          col.matchQuality === 'none'
      ).length,
    [storeColumns]
  )

  const reviewCommodityCount = useMemo(
    () =>
      commodityRows.filter(
        (row) =>
          row.action === 'create' ||
          row.matchQuality === 'fuzzy' ||
          row.matchQuality === 'suggested' ||
          row.matchQuality === 'none'
      ).length,
    [commodityRows]
  )

  const handleCommitImport = async () => {
    if (!livePayloadPreview || livePayloadPreview.visits.length === 0) {
      setSubmitError('No valid store visits with mapped or auto-created commodities to import.')
      return
    }
    setSubmitting(true)
    setSubmitError(null)
    try {
      const summary = await adminApi.importMonitoringRecords(livePayloadPreview)
      setImportResult(summary)
      onImported()
    } catch (err: any) {
      setSubmitError(
        err?.response?.data?.message ??
          'Failed to import monitoring records. Please review your mappings and try again.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (!isOpen) return null

  return (
    <div
      className="excel-import-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-import-modal-title"
    >
      <div className="excel-import-modal">
        {/* Header */}
        <div className="excel-import-modal-header">
          <div className="excel-import-modal-title-group">
            <div className="excel-import-modal-icon">
              <FileSpreadsheet size={20} />
            </div>
            <div>
              <h3 id="excel-import-modal-title">Smart Excel Price Monitoring Import</h3>
              <p>
                Import historical DTI Antique price monitoring matrices or tabular logs with intelligent store &amp;
                commodity reconciliation
              </p>
            </div>
          </div>
          <button
            type="button"
            className="excel-import-close-btn"
            onClick={onClose}
            aria-label="Close Excel import wizard"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="excel-import-modal-body">
          {loadingCatalog ? (
            <div className="excel-import-loading-state">
              <RefreshCw size={24} className="spin-icon" />
              <span>Loading DTI Antique store &amp; SRP commodity catalog...</span>
            </div>
          ) : catalogError ? (
            <div className="excel-import-error-banner">
              <AlertTriangle size={18} />
              <span>{catalogError}</span>
            </div>
          ) : importResult ? (
            <div className="excel-import-success-panel">
              <div className="excel-import-success-icon">
                <CheckCircle2 size={36} />
              </div>
              <h4>Excel Monitoring Records Successfully Imported</h4>
              <p>
                Historical price observations have been reconciled, evaluated against SRP &amp; 10% price-spike rules,
                and committed to the PRICE-Watch database.
              </p>
              <div className="excel-import-result-grid">
                <div className="excel-import-result-card">
                  <span className="result-value">{importResult.created_visits}</span>
                  <span className="result-label">New Store Visits</span>
                </div>
                <div className="excel-import-result-card">
                  <span className="result-value">{importResult.merged_visits}</span>
                  <span className="result-label">Merged Visits</span>
                </div>
                <div className="excel-import-result-card">
                  <span className="result-value">{importResult.total_items_recorded}</span>
                  <span className="result-label">Price Entries Saved</span>
                </div>
                <div className="excel-import-result-card highlight-amber">
                  <span className="result-value">{importResult.flagged_anomalies}</span>
                  <span className="result-label">Flagged Anomalies</span>
                </div>
                <div className="excel-import-result-card">
                  <span className="result-value">{importResult.created_stores}</span>
                  <span className="result-label">Auto-Created Stores</span>
                </div>
                <div className="excel-import-result-card">
                  <span className="result-value">{importResult.created_commodities}</span>
                  <span className="result-label">Auto-Created Commodities</span>
                </div>
                <div className="excel-import-result-card">
                  <span className="result-value">{importResult.learned_aliases}</span>
                  <span className="result-label">Aliases Learned</span>
                </div>
                <div className="excel-import-result-card">
                  <span className="result-value">{importResult.skipped_visits}</span>
                  <span className="result-label">Skipped Visits</span>
                </div>
              </div>
            </div>
          ) : !parsedWorkbook ? (
            /* Step 1: Upload & Template */
            <div className="excel-import-upload-step">
              <div
                className="excel-import-dropzone"
                onDragOver={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  const file = e.dataTransfer.files?.[0]
                  if (file) void handleFileSelected(file)
                }}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void handleFileSelected(file)
                  }}
                />
                <div className="dropzone-icon-circle">
                  {parsing ? <RefreshCw size={28} className="spin-icon" /> : <Upload size={28} />}
                </div>
                <h4>
                  {parsing
                    ? 'Analyzing workbook layout & matching records...'
                    : 'Drop Excel (.xlsx) or CSV file here, or click to browse'}
                </h4>
                <p>
                  Supports Official DTI Price Monitoring Matrices (single or multi-week headers), legacy field encode
                  sheets, and flat row-by-row price logs.
                </p>
                <span className="dropzone-browse-pill">Select Spreadsheet File</span>
              </div>

              {parseError ? (
                <div className="excel-import-error-banner">
                  <AlertTriangle size={18} />
                  <span>{parseError}</span>
                </div>
              ) : null}

              <div className="excel-import-features-row">
                <div className="excel-import-feature-box">
                  <Sparkles size={18} className="feature-icon" />
                  <div>
                    <strong>Multi-Layout Smart Detection</strong>
                    <p>
                      Automatically recognizes cross-tab store columns, week banners, date headers, and category group
                      dividers regardless of column order.
                    </p>
                  </div>
                </div>
                <div className="excel-import-feature-box">
                  <Tag size={18} className="feature-icon" />
                  <div>
                    <strong>Fuzzy Matching &amp; Alias Learning</strong>
                    <p>
                      Matches abbreviated commodity or store names to existing DTI records, learns aliases for future
                      uploads, or 1-click auto-creates new items.
                    </p>
                  </div>
                </div>
              </div>

              <div className="excel-import-template-bar">
                <div>
                  <strong>Need a standardized blank encoding sheet?</strong>
                  <p>
                    Download an official DTI Antique Excel template pre-populated with your active establishments and
                    SRP commodities.
                  </p>
                </div>
                <button
                  type="button"
                  className="records-export-btn"
                  disabled={downloadingTemplate || !catalog}
                  onClick={() => void handleDownloadTemplate()}
                >
                  <Download size={15} />
                  <span>{downloadingTemplate ? 'Generating...' : 'Download Blank Excel Template'}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Step 2: Reconciliation & Mapping */
            <div className="excel-import-reconcile-step">
              <div className="excel-import-summary-bar">
                <div className="summary-meta-chips">
                  <span className="summary-chip primary">
                    <FileSpreadsheet size={14} />
                    {parsedWorkbook.fileName}
                  </span>
                  <span className="summary-chip">
                    Layout:{' '}
                    <strong>
                      {parsedWorkbook.detectedFormat === 'matrix'
                        ? 'Cross-Tab Matrix'
                        : parsedWorkbook.detectedFormat === 'flat'
                          ? 'Flat Table'
                          : 'Mixed Workbook'}
                    </strong>
                  </span>
                  <span className="summary-chip">
                    Store Visits: <strong>{storeColumns.length}</strong>
                  </span>
                  <span className="summary-chip">
                    Commodities: <strong>{commodityRows.length}</strong>
                  </span>
                  <span className="summary-chip">
                    Ready Prices: <strong>{totalPreparedItems}</strong>
                  </span>
                </div>

                <div className="summary-controls-row">
                  <label className="summary-control-field">
                    <span>If Store + Date already exists:</span>
                    <select
                      value={duplicateMode}
                      onChange={(e) => setDuplicateMode(e.target.value as 'merge' | 'skip')}
                    >
                      <option value="merge">Merge &amp; update prices (Recommended)</option>
                      <option value="skip">Skip existing visits</option>
                    </select>
                  </label>

                  <label className="summary-control-field">
                    <span>Attributing Officer:</span>
                    <select
                      value={selectedOfficerId ?? ''}
                      onChange={(e) => setSelectedOfficerId(e.target.value ? Number(e.target.value) : null)}
                    >
                      {catalog?.officers.map((off) => (
                        <option key={off.id} value={off.id}>
                          {off.name} ({off.role.replace('_', ' ')})
                        </option>
                      ))}
                    </select>
                  </label>

                  <button type="button" className="excel-import-change-file-btn" onClick={resetWizard}>
                    Change File
                  </button>
                </div>
              </div>

              {parsedWorkbook.warnings.length > 0 ? (
                <div className="excel-import-warning-banner">
                  <AlertTriangle size={16} />
                  <span>{parsedWorkbook.warnings.join(' ')}</span>
                </div>
              ) : null}

              {submitError ? (
                <div className="excel-import-error-banner">
                  <AlertTriangle size={16} />
                  <span>{submitError}</span>
                </div>
              ) : null}

              {/* Reconciliation Tabs */}
              <div className="excel-import-tabs">
                <button
                  type="button"
                  className={`excel-import-tab ${activeTab === 'stores' ? 'active' : ''}`}
                  onClick={() => setActiveTab('stores')}
                >
                  <Store size={15} />
                  <span>1. Establishments &amp; Visit Dates ({storeColumns.length})</span>
                  {reviewStoreCount > 0 ? (
                    <span className="tab-review-badge">{reviewStoreCount} review/new</span>
                  ) : (
                    <span className="tab-ok-badge">All matched</span>
                  )}
                </button>
                <button
                  type="button"
                  className={`excel-import-tab ${activeTab === 'commodities' ? 'active' : ''}`}
                  onClick={() => setActiveTab('commodities')}
                >
                  <Tag size={15} />
                  <span>2. Commodities &amp; Alias Learning ({commodityRows.length})</span>
                  {reviewCommodityCount > 0 ? (
                    <span className="tab-review-badge">{reviewCommodityCount} review/new</span>
                  ) : (
                    <span className="tab-ok-badge">All matched</span>
                  )}
                </button>
              </div>

              {activeTab === 'stores' ? (
                <div className="excel-import-table-wrap">
                  <table className="excel-import-table">
                    <thead>
                      <tr>
                        <th>Spreadsheet Store Header</th>
                        <th>Monitoring Date</th>
                        <th>Match Status</th>
                        <th>Action</th>
                        <th>Target Establishment / Auto-Create Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {storeColumns.map((col) => (
                        <tr key={col.key}>
                          <td>
                            <div className="cell-primary-text">{col.rawStoreName}</div>
                            <div className="cell-sub-text">
                              Sheet: {col.sheetName} • {col.priceCount} prices
                              {col.weekLabel ? ` • ${col.weekLabel}` : ''}
                            </div>
                          </td>
                          <td>
                            <input
                              type="date"
                              className="excel-import-input date-input"
                              value={col.monitoringDate}
                              onChange={(e) => updateStoreColumn(col.key, { monitoringDate: e.target.value })}
                            />
                          </td>
                          <td>
                            <span className={`match-badge ${col.matchQuality}`}>
                              {col.matchQuality === 'exact'
                                ? 'Exact Match'
                                : col.matchQuality === 'fuzzy' || col.matchQuality === 'suggested'
                                  ? `Suggested (${col.confidence}%)`
                                  : 'New Establishment'}
                            </span>
                          </td>
                          <td>
                            <select
                              className="excel-import-select"
                              value={col.action}
                              onChange={(e) => {
                                const nextAction = e.target.value as 'map' | 'create' | 'skip'
                                updateStoreColumn(col.key, {
                                  action: nextAction,
                                  matchedStoreId:
                                    nextAction === 'map'
                                      ? col.matchedStoreId ?? catalog?.stores[0]?.id ?? null
                                      : col.matchedStoreId,
                                })
                              }}
                            >
                              <option value="map">Map to existing store</option>
                              <option value="create">Auto-create new store</option>
                              <option value="skip">Skip column</option>
                            </select>
                          </td>
                          <td>
                            {col.action === 'map' ? (
                              <select
                                className="excel-import-select full-width"
                                value={col.matchedStoreId ?? ''}
                                onChange={(e) =>
                                  updateStoreColumn(col.key, {
                                    matchedStoreId: e.target.value ? Number(e.target.value) : null,
                                  })
                                }
                              >
                                <option value="">-- Select Establishment --</option>
                                {catalog?.stores.map((st) => (
                                  <option key={st.id} value={st.id}>
                                    {st.store_name} {st.address ? `(${st.address})` : ''}
                                  </option>
                                ))}
                              </select>
                            ) : col.action === 'create' ? (
                              <div className="inline-create-fields">
                                <input
                                  type="text"
                                  className="excel-import-input"
                                  placeholder="New Store Name"
                                  value={col.newStoreName}
                                  onChange={(e) => updateStoreColumn(col.key, { newStoreName: e.target.value })}
                                />
                                <input
                                  type="text"
                                  className="excel-import-input"
                                  placeholder="Municipality / Address"
                                  value={col.newStoreAddress}
                                  onChange={(e) => updateStoreColumn(col.key, { newStoreAddress: e.target.value })}
                                />
                              </div>
                            ) : (
                              <span className="skipped-note">Column will be ignored during import</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="excel-import-commodities-panel">
                  <div className="commodities-toolbar">
                    <div className="commodity-filter-pills">
                      <button
                        type="button"
                        className={`filter-pill ${commodityFilter === 'all' ? 'active' : ''}`}
                        onClick={() => setCommodityFilter('all')}
                      >
                        All ({commodityRows.length})
                      </button>
                      <button
                        type="button"
                        className={`filter-pill ${commodityFilter === 'review' ? 'active' : ''}`}
                        onClick={() => setCommodityFilter('review')}
                      >
                        Needs Review / New ({reviewCommodityCount})
                      </button>
                      <button
                        type="button"
                        className={`filter-pill ${commodityFilter === 'matched' ? 'active' : ''}`}
                        onClick={() => setCommodityFilter('matched')}
                      >
                        Exact / Alias Matched ({commodityRows.length - reviewCommodityCount})
                      </button>
                    </div>

                    <div className="commodity-search-box">
                      <Search size={14} />
                      <input
                        type="text"
                        placeholder="Filter commodities..."
                        value={commoditySearch}
                        onChange={(e) => setCommoditySearch(e.target.value)}
                      />
                    </div>

                    <div className="commodity-bulk-actions">
                      <button
                        type="button"
                        className="bulk-action-btn"
                        onClick={() =>
                          setCommodityRows((prev) =>
                            prev.map((row) =>
                              row.matchedSrpId ? { ...row, action: 'map' } : { ...row, action: 'create' }
                            )
                          )
                        }
                      >
                        Auto-create all unmatched
                      </button>
                    </div>
                  </div>

                  <div className="excel-import-table-wrap">
                    <table className="excel-import-table">
                      <thead>
                        <tr>
                          <th>Spreadsheet Commodity</th>
                          <th>Sheet Unit / SRP</th>
                          <th>Confidence</th>
                          <th>Action</th>
                          <th>Target SRP Commodity / New Item Settings</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredCommodities.map((row) => (
                          <tr key={row.key}>
                            <td>
                              <div className="cell-primary-text">{row.rawName}</div>
                              <div className="cell-sub-text">
                                {row.rawCategory ?? 'Uncategorized'} • {Object.keys(row.pricesByVisitKey).length} store
                                price(s)
                              </div>
                            </td>
                            <td>
                              <div className="cell-primary-text">{row.extractedUnit || row.rawUnit || '—'}</div>
                              <div className="cell-sub-text">
                                {row.rawSrp !== null ? `SRP ₱${row.rawSrp.toFixed(2)}` : 'No SRP'}
                              </div>
                            </td>
                            <td>
                              <span className={`match-badge ${row.matchQuality}`}>
                                {row.matchQuality === 'exact'
                                  ? 'Exact'
                                  : row.matchQuality === 'alias'
                                    ? 'Saved Alias'
                                    : row.matchQuality === 'fuzzy' || row.matchQuality === 'suggested'
                                      ? `Fuzzy (${row.confidence}%)`
                                      : 'New Item'}
                              </span>
                            </td>
                            <td>
                              <select
                                className="excel-import-select"
                                value={row.action}
                                onChange={(e) => {
                                  const nextAction = e.target.value as 'map' | 'create' | 'skip'
                                  updateCommodityRow(row.key, {
                                    action: nextAction,
                                    matchedSrpId:
                                      nextAction === 'map'
                                        ? row.matchedSrpId ?? catalog?.commodities[0]?.id ?? null
                                        : row.matchedSrpId,
                                  })
                                }}
                              >
                                <option value="map">Map to existing SRP</option>
                                <option value="create">Auto-create commodity</option>
                                <option value="skip">Skip row</option>
                              </select>
                            </td>
                            <td>
                              {row.action === 'map' ? (
                                <div className="mapped-commodity-cell">
                                  <select
                                    className="excel-import-select full-width"
                                    value={row.matchedSrpId ?? ''}
                                    onChange={(e) =>
                                      updateCommodityRow(row.key, {
                                        matchedSrpId: e.target.value ? Number(e.target.value) : null,
                                      })
                                    }
                                  >
                                    <option value="">-- Select SRP Commodity --</option>
                                    {catalog?.commodities.map((comm) => (
                                      <option key={comm.id} value={comm.id}>
                                        {comm.commodity_name} ({comm.unit ?? 'std'}) —{' '}
                                        {comm.baseline_price > 0 ? `₱${comm.baseline_price.toFixed(2)}` : 'No SRP'}
                                      </option>
                                    ))}
                                  </select>
                                  {row.matchQuality !== 'exact' && row.matchQuality !== 'alias' ? (
                                    <label className="alias-checkbox-label">
                                      <input
                                        type="checkbox"
                                        checked={row.saveAlias}
                                        onChange={(e) =>
                                          updateCommodityRow(row.key, { saveAlias: e.target.checked })
                                        }
                                      />
                                      <span>Remember "{row.rawName}" as alias</span>
                                    </label>
                                  ) : null}
                                </div>
                              ) : row.action === 'create' ? (
                                <div className="inline-create-commodity-grid">
                                  <input
                                    type="text"
                                    className="excel-import-input"
                                    placeholder="Commodity Name"
                                    value={row.newCommodityName}
                                    onChange={(e) =>
                                      updateCommodityRow(row.key, { newCommodityName: e.target.value })
                                    }
                                  />
                                  <input
                                    type="text"
                                    className="excel-import-input small"
                                    placeholder="Unit"
                                    value={row.newUnit}
                                    onChange={(e) => updateCommodityRow(row.key, { newUnit: e.target.value })}
                                  />
                                  <select
                                    className="excel-import-select"
                                    value={row.newClassification}
                                    onChange={(e) =>
                                      updateCommodityRow(row.key, {
                                        newClassification: e.target.value,
                                      })
                                    }
                                  >
                                    <option value="Basic Necessities">Basic Necessities</option>
                                    <option value="Prime Commodities">Prime Commodities</option>
                                  </select>
                                  <input
                                    type="number"
                                    step="0.01"
                                    className="excel-import-input small"
                                    placeholder="SRP"
                                    value={row.newSrp || ''}
                                    onChange={(e) =>
                                      updateCommodityRow(row.key, {
                                        newSrp: e.target.value ? Number(e.target.value) : 25,
                                      })
                                    }
                                  />
                                </div>
                              ) : (
                                <span className="skipped-note">Row will be ignored during import</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="excel-import-modal-footer">
          {importResult ? (
            <button type="button" className="excel-import-primary-btn" onClick={onClose}>
              Done &amp; View Monitoring Records
            </button>
          ) : parsedWorkbook ? (
            <>
              <div className="footer-commit-summary">
                Ready to import <strong>{livePayloadPreview?.visits.length ?? 0}</strong> store visits (
                <strong>{totalPreparedItems}</strong> price observations)
                {livePayloadPreview && livePayloadPreview.new_stores.length > 0
                  ? ` • +${livePayloadPreview.new_stores.length} new store(s)`
                  : ''}
                {livePayloadPreview && livePayloadPreview.new_commodities.length > 0
                  ? ` • +${livePayloadPreview.new_commodities.length} new commodity(s)`
                  : ''}
                {livePayloadPreview && livePayloadPreview.learned_aliases.length > 0
                  ? ` • +${livePayloadPreview.learned_aliases.length} alias(es)`
                  : ''}
              </div>
              <div className="footer-action-buttons">
                <button type="button" className="excel-import-secondary-btn" onClick={onClose} disabled={submitting}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="excel-import-primary-btn"
                  onClick={() => void handleCommitImport()}
                  disabled={submitting || (livePayloadPreview?.visits.length ?? 0) === 0}
                >
                  {submitting ? 'Importing & Evaluating Anomalies...' : `Import ${totalPreparedItems} Price Records`}
                </button>
              </div>
            </>
          ) : (
            <div className="footer-action-buttons" style={{ marginLeft: 'auto' }}>
              <button type="button" className="excel-import-secondary-btn" onClick={onClose}>
                Close
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
