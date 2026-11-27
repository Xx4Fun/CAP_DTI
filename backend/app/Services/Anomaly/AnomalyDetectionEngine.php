<?php

namespace App\Services\Anomaly;

use App\Http\Controllers\Admin\ReportReviewController;
use App\Models\AnomalyScanRun;
use App\Models\AnomalySignal;
use App\Models\ConsumerReport;
use App\Models\MonitoringRecord;
use App\Models\SrpBulletin;
use App\Models\Store;
use App\Models\SystemSetting;
use App\Models\TemporalInspection;
use App\Models\User;
use App\Services\Receipt\ReceiptPriceComparison;
use App\Support\MonitoringPeriod;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Centralized, deterministic multi-dimensional anomaly detection engine evaluating field inspections,
 * consumer receipt submissions, spatial proximity clusters, and visit telemetry across San Jose de Buenavista.
 */
final class AnomalyDetectionEngine
{
    public function __construct(private readonly ReceiptPriceComparison $comparison)
    {
    }

    public function scanForFieldRecord(MonitoringRecord $record): ?AnomalyScanRun
    {
        return $this->scanAll(null, 'field_sync');
    }

    public function scanForConsumerReport(ConsumerReport $report): ?AnomalyScanRun
    {
        return $this->scanAll(null, 'consumer_assess');
    }

    public function scanAll(?User $actor = null, string $triggerSource = 'manual', int $lookbackDays = 60): AnomalyScanRun
    {
        $startedAt = microtime(true);
        $now = CarbonImmutable::now('Asia/Manila');
        $evalSince = $now->subDays($lookbackDays)->utc();
        $historySince = $now->subDays($lookbackDays + AnomalyScoringPolicy::CREEP_WINDOW_DAYS + 7)->utc();
        $velocityThreshold = $this->velocityThresholdPercent();

        $stores = Store::query()
            ->where('is_active', true)
            ->get(['id', 'store_name', 'address', 'latitude', 'longitude', 'is_active'])
            ->keyBy('id');

        $inspections = TemporalInspection::query()
            ->with('bulletin:id,commodity_key,commodity_name,unit')
            ->where('validation_status', 'verified')
            ->whereNotNull('officer_signature')
            ->where('officer_signature', '!=', '')
            ->where('inspection_timestamp', '>=', $historySince)
            ->where('inspection_timestamp', '<=', $now->utc())
            ->orderBy('inspection_timestamp')
            ->orderBy('id')
            ->get();

        // Index verified history per (store_id|comparabilityKey) and per comparabilityKey across stores.
        [$storeHistoryIndex, $marketPeerIndex] = $this->indexVerifiedInspections($inspections, $stores);

        $monitoringRecords = MonitoringRecord::query()
            ->where('status', 'accepted')
            ->where('finalized_at', '>=', $evalSince)
            ->where('finalized_at', '<=', $now->utc())
            ->with(['store:id,store_name,address,latitude,longitude,is_active', 'items.bulletin'])
            ->orderBy('finalized_at')
            ->orderBy('id')
            ->get();

        $consumerReports = ConsumerReport::query()
            ->whereNotIn('status', [...ReportReviewController::UNREVIEWABLE_STATUSES, 'Closed'])
            ->where(fn ($q) => $q->where('submitted_at', '>=', $evalSince)->orWhere('created_at', '>=', $evalSince))
            ->with(['store:id,store_name,address,latitude,longitude,is_active', 'items.srp'])
            ->orderBy('id')
            ->get();

        $candidates = [];
        $scannedFieldItems = 0;
        $scannedConsumerItems = 0;

        // 1. Evaluate Field Monitoring Items & Telemetry GPS Drift
        foreach ($monitoringRecords as $record) {
            if (! $record->store || ! $record->store->is_active) {
                continue;
            }
            $totalItems = $record->items->count();
            $flaggedItemsCount = $record->items->where('is_anomaly', true)->count();
            $basketRatio = $totalItems > 0 ? ($flaggedItemsCount / $totalItems) : 0.0;
            $hasSystemicBasket = $totalItems >= 3 && $flaggedItemsCount >= 2 && $basketRatio >= AnomalyScoringPolicy::BASKET_BREADTH_RATIO;

            foreach ($record->items as $item) {
                $scannedFieldItems++;
                $bulletin = $item->bulletin;
                $compKey = SrpBulletin::comparabilityKey($bulletin?->commodity_key, $bulletin?->unit, (int) $item->srp_id);
                $observedAt = CarbonImmutable::instance($record->finalized_at)->utc();
                $recordedPrice = (float) $item->recorded_price;

                $signals = [];
                $metrics = [
                    'basket_flagged_ratio' => $basketRatio,
                    'observed_price' => $recordedPrice,
                ];
                $breakdown = [
                    'channel' => 'field_monitoring',
                    'visit_id' => $record->id,
                    'protocol_mode' => $record->protocol_mode,
                    'basket_items_total' => $totalItems,
                    'basket_items_flagged' => $flaggedItemsCount,
                ];

                // Regulatory reference breach
                if ($item->reference_status === 'available' && $item->reference_value !== null && (float) $item->reference_value > 0) {
                    $refVal = (float) $item->reference_value;
                    if ($recordedPrice > $refVal + 0.005) {
                        $signals[] = $item->reference_type === 'emergency_ceiling'
                            ? AnomalyScoringPolicy::CODE_EMERGENCY_CEILING_BREACH
                            : AnomalyScoringPolicy::CODE_SRP_BREACH;
                        $metrics['reference_variance_percent'] = (($recordedPrice - $refVal) / $refVal) * 100.0;
                    }
                }

                // Single-interval previous visit spike
                if ($item->previous_price !== null && (float) $item->previous_price > 0) {
                    $prev = (float) $item->previous_price;
                    if ($recordedPrice > $prev * (1 + $velocityThreshold / 100.0)) {
                        $signals[] = AnomalyScoringPolicy::CODE_PREVIOUS_VISIT_SPIKE;
                        $metrics['previous_variance_percent'] = (($recordedPrice - $prev) / $prev) * 100.0;
                    }
                }

                // 30-day cumulative velocity (R.A. 7581 Sec. 5(2) monthly window) & EWMA volatility band
                $storeSeries = $storeHistoryIndex[$record->store_id.'|'.$compKey] ?? [];
                $creep = $this->evaluateStoreHistory($storeSeries, $observedAt, $recordedPrice, $velocityThreshold);
                $breakdown['history'] = $creep;
                if ($creep['is_30d_creep']) {
                    $signals[] = AnomalyScoringPolicy::CODE_CREEPING_30D_VELOCITY;
                    $metrics['cumulative_30d_change_percent'] = $creep['cumulative_30d_change_percent'];
                }
                if ($creep['is_ewma_break']) {
                    $signals[] = AnomalyScoringPolicy::CODE_EWMA_VOLATILITY_BREAK;
                    $metrics['ewma_upper_limit'] = $creep['ewma']['upper_control_limit'];
                }

                // Cross-store peer Modified Z-Score (MAD)
                $peerStats = $this->evaluatePeerOutlier($marketPeerIndex[$compKey] ?? [], (int) $record->store_id, $observedAt, $recordedPrice);
                $breakdown['peer_stats'] = $peerStats;
                if ($peerStats['is_high_outlier']) {
                    $signals[] = AnomalyScoringPolicy::CODE_PEER_MAD_OUTLIER;
                    $metrics['modified_z_score'] = $peerStats['z_score'];
                    $metrics['peer_median_price'] = $peerStats['median'];
                    $metrics['observed_price'] = $recordedPrice;
                }

                // Only add systemic basket breadth when the item itself triggered a primary signal.
                if ($signals !== [] && $hasSystemicBasket) {
                    $signals[] = AnomalyScoringPolicy::CODE_SYSTEMIC_BASKET_BREADTH;
                }

                if ($signals === []) {
                    continue;
                }

                $dedupKey = "field_item:{$item->id}";
                $candidates[$dedupKey] = [
                    'dedup_key' => $dedupKey,
                    'comparability_key' => $compKey,
                    'store_id' => (int) $record->store_id,
                    'store' => $record->store,
                    'srp_id' => (int) $item->srp_id,
                    'monitoring_record_id' => (int) $record->id,
                    'consumer_report_id' => null,
                    'commodity_key' => $bulletin?->commodity_key,
                    'commodity_name' => $bulletin?->commodity_name ?? 'SRP #'.$item->srp_id,
                    'unit' => $bulletin?->unit,
                    'source_channel' => 'field_monitoring',
                    'source_type' => 'monitoring_record_item',
                    'source_id' => (int) $item->id,
                    'observed_at' => $observedAt,
                    'observed_price' => $recordedPrice,
                    'reference_price' => $item->reference_value !== null ? (float) $item->reference_value : null,
                    'reference_type' => $item->reference_type,
                    'historical_anchor_price' => $creep['anchor_price'] ?? ($item->previous_price !== null ? (float) $item->previous_price : null),
                    'peer_median_price' => $peerStats['median'],
                    'modified_z_score' => $peerStats['z_score'],
                    'cumulative_30d_change_percent' => $creep['cumulative_30d_change_percent'],
                    'signals' => $signals,
                    'metrics' => $metrics,
                    'breakdown' => $breakdown,
                ];
            }

            // GPS Telemetry Drift check
            if ($record->latitude !== null && $record->longitude !== null && $record->store->latitude !== null && $record->store->longitude !== null) {
                $distance = StatisticalMath::haversineMeters(
                    (float) $record->store->latitude,
                    (float) $record->store->longitude,
                    (float) $record->latitude,
                    (float) $record->longitude
                );
                $excess = $distance - (float) ($record->location_accuracy_meters ?? 0.0);
                if ($excess > AnomalyScoringPolicy::GPS_DRIFT_METERS) {
                    $dedupKey = "visit_gps:{$record->id}";
                    $candidates[$dedupKey] = [
                        'dedup_key' => $dedupKey,
                        'comparability_key' => null,
                        'store_id' => (int) $record->store_id,
                        'store' => $record->store,
                        'srp_id' => null,
                        'monitoring_record_id' => (int) $record->id,
                        'consumer_report_id' => null,
                        'commodity_key' => null,
                        'commodity_name' => 'Field Visit Geolocation Audit',
                        'unit' => null,
                        'source_channel' => 'telemetry',
                        'source_type' => 'monitoring_record',
                        'source_id' => (int) $record->id,
                        'observed_at' => CarbonImmutable::instance($record->finalized_at)->utc(),
                        'observed_price' => null,
                        'reference_price' => null,
                        'reference_type' => null,
                        'historical_anchor_price' => null,
                        'peer_median_price' => null,
                        'modified_z_score' => null,
                        'cumulative_30d_change_percent' => null,
                        'signals' => [AnomalyScoringPolicy::CODE_TELEMETRY_GPS_DRIFT],
                        'metrics' => ['gps_excess_meters' => $excess],
                        'breakdown' => [
                            'channel' => 'telemetry',
                            'visit_id' => $record->id,
                            'distance_meters' => round($distance, 1),
                            'accuracy_meters' => round((float) ($record->location_accuracy_meters ?? 0.0), 1),
                            'excess_meters' => round($excess, 1),
                            'registered_pin' => ['lat' => (float) $record->store->latitude, 'lng' => (float) $record->store->longitude],
                            'captured_pin' => ['lat' => (float) $record->latitude, 'lng' => (float) $record->longitude],
                        ],
                    ];
                }
            }
        }

        // 2. Evaluate Consumer Receipt Items (with historical variance, MAD peers, Shelf-vs-POS divergence)
        $flaggedConsumerReportsByStore = [];
        $consumerCandidates = [];

        foreach ($consumerReports as $report) {
            $store = $report->store;
            if (! $store || ! $store->is_active) {
                continue;
            }
            $observedDateStr = $this->observedDateForReport($report);
            $observedAt = CarbonImmutable::parse($observedDateStr, 'Asia/Manila')->endOfDay()->utc();
            $reportHadAnomaly = false;

            foreach ($report->items as $item) {
                $scannedConsumerItems++;
                if ($item->possible_duplicate_of !== null || ! $item->srp) {
                    continue;
                }
                $unitPrice = $this->comparison->unitPriceOf($item);
                if ($unitPrice === null || $unitPrice <= 0) {
                    continue;
                }

                $bulletin = $item->srp;
                $compKey = SrpBulletin::comparabilityKey($bulletin->commodity_key, $bulletin->unit, (int) $bulletin->id);
                $ref = $this->comparison->forItem($item, $observedDateStr);

                $signals = [];
                $metrics = [
                    'observed_price' => $unitPrice,
                ];
                $breakdown = [
                    'channel' => 'consumer_receipt',
                    'report_id' => $report->id,
                    'report_reference' => $report->report_reference,
                    'consumer_edited' => ! empty($item->consumer_correction_json),
                    'uncertain_fields' => $item->uncertain_fields ?? [],
                ];

                if (($ref['status'] ?? null) === 'available' && ($ref['is_above_reference'] ?? false) === true) {
                    $signals[] = ($ref['type'] ?? null) === 'emergency_ceiling'
                        ? AnomalyScoringPolicy::CODE_EMERGENCY_CEILING_BREACH
                        : AnomalyScoringPolicy::CODE_SRP_BREACH;
                    $metrics['reference_variance_percent'] = (float) ($ref['percent_difference'] ?? 0.0);
                }

                // Store historical verified price variance
                $storeSeries = $storeHistoryIndex[$store->id.'|'.$compKey] ?? [];
                $creep = $this->evaluateStoreHistory($storeSeries, $observedAt, $unitPrice, $velocityThreshold);
                $breakdown['history'] = $creep;
                if ($creep['is_30d_creep']) {
                    $signals[] = AnomalyScoringPolicy::CODE_CREEPING_30D_VELOCITY;
                    $metrics['cumulative_30d_change_percent'] = $creep['cumulative_30d_change_percent'];
                }

                // Shelf-vs-POS divergence: compliant field inspection within ±14 days, yet higher receipt price
                $divergence = $this->evaluateShelfVsPosDivergence($storeSeries, $observedAt, $unitPrice);
                $breakdown['shelf_vs_pos'] = $divergence;
                if ($divergence['diverged']) {
                    $signals[] = AnomalyScoringPolicy::CODE_SHELF_VS_POS_DIVERGENCE;
                    $metrics['shelf_pos_divergence_percent'] = $divergence['divergence_percent'];
                }

                // Peer Modified Z-Score
                $peerStats = $this->evaluatePeerOutlier($marketPeerIndex[$compKey] ?? [], (int) $store->id, $observedAt, $unitPrice);
                $breakdown['peer_stats'] = $peerStats;
                if ($peerStats['is_high_outlier']) {
                    $signals[] = AnomalyScoringPolicy::CODE_PEER_MAD_OUTLIER;
                    $metrics['modified_z_score'] = $peerStats['z_score'];
                    $metrics['peer_median_price'] = $peerStats['median'];
                    $metrics['observed_price'] = $unitPrice;
                }

                if ($signals === []) {
                    continue;
                }

                $reportHadAnomaly = true;
                $dedupKey = "consumer_item:{$item->id}";
                $consumerCandidates[$dedupKey] = [
                    'dedup_key' => $dedupKey,
                    'comparability_key' => $compKey,
                    'store_id' => (int) $store->id,
                    'store' => $store,
                    'srp_id' => (int) $bulletin->id,
                    'monitoring_record_id' => null,
                    'consumer_report_id' => (int) $report->id,
                    'commodity_key' => $bulletin->commodity_key,
                    'commodity_name' => $bulletin->commodity_name,
                    'unit' => $bulletin->unit,
                    'source_channel' => in_array(AnomalyScoringPolicy::CODE_SHELF_VS_POS_DIVERGENCE, $signals, true) ? 'cross_source' : 'consumer_receipt',
                    'source_type' => 'consumer_report_item',
                    'source_id' => (int) $item->id,
                    'observed_at' => $observedAt,
                    'observed_price' => $unitPrice,
                    'reference_price' => isset($ref['value']) && $ref['value'] !== null ? (float) $ref['value'] : null,
                    'reference_type' => $ref['type'] ?? null,
                    'historical_anchor_price' => $creep['anchor_price'],
                    'peer_median_price' => $peerStats['median'],
                    'modified_z_score' => $peerStats['z_score'],
                    'cumulative_30d_change_percent' => $creep['cumulative_30d_change_percent'],
                    'signals' => $signals,
                    'metrics' => $metrics,
                    'breakdown' => $breakdown,
                ];
            }

            if ($reportHadAnomaly) {
                $flaggedConsumerReportsByStore[(int) $store->id][] = [
                    'report_id' => (int) $report->id,
                    'observed_at' => $observedAt,
                ];
            }
        }

        // 2b. Multi-report consumer alert on uninspected stores
        $currentPeriod = MonitoringPeriod::current();
        $inspectedThisPeriodStoreIds = MonitoringPeriod::constrainPeriod(
            MonitoringRecord::query()->where('status', 'accepted')->whereNull('field_verification_request_id'),
            $currentPeriod
        )->pluck('store_id')->flip();

        foreach ($consumerCandidates as $dedupKey => &$candidate) {
            $storeId = $candidate['store_id'];
            $recentReports = collect($flaggedConsumerReportsByStore[$storeId] ?? [])->filter(
                fn (array $entry) => abs($entry['observed_at']->diffInDays($candidate['observed_at'], false)) <= AnomalyScoringPolicy::CORROBORATION_WINDOW_DAYS
            )->unique('report_id')->count();

            if ($recentReports >= 2 && ! $inspectedThisPeriodStoreIds->has($storeId)) {
                $candidate['signals'][] = AnomalyScoringPolicy::CODE_CONSUMER_UNVERIFIED_STORE_SURGE;
                $candidate['metrics']['consumer_report_count'] = $recentReports;
                $candidate['breakdown']['consumer_report_count'] = $recentReports;
            }
        }
        unset($candidate);

        $candidates = array_merge($candidates, $consumerCandidates);

        // 3. Cross-Source Corroboration (Field + Consumer on same store & commodity within 14 days)
        $fieldIndex = [];
        $consumerIndex = [];
        foreach ($candidates as $key => $cand) {
            if (! $cand['comparability_key']) {
                continue;
            }
            $pairKey = $cand['store_id'].'|'.$cand['comparability_key'];
            if ($cand['source_type'] === 'monitoring_record_item') {
                $fieldIndex[$pairKey][] = $key;
            } elseif ($cand['source_type'] === 'consumer_report_item') {
                $consumerIndex[$pairKey][] = $key;
            }
        }

        foreach ($fieldIndex as $pairKey => $fKeys) {
            if (! isset($consumerIndex[$pairKey])) {
                continue;
            }
            foreach ($fKeys as $fKey) {
                foreach ($consumerIndex[$pairKey] as $cKey) {
                    if (abs($candidates[$fKey]['observed_at']->diffInDays($candidates[$cKey]['observed_at'], false)) <= AnomalyScoringPolicy::CORROBORATION_WINDOW_DAYS) {
                        $candidates[$fKey]['signals'][] = AnomalyScoringPolicy::CODE_CROSS_SOURCE_CORROBORATED;
                        $candidates[$fKey]['source_channel'] = 'cross_source';
                        $candidates[$fKey]['breakdown']['corroborated_by_report_id'] = $candidates[$cKey]['consumer_report_id'];

                        $candidates[$cKey]['signals'][] = AnomalyScoringPolicy::CODE_CROSS_SOURCE_CORROBORATED;
                        $candidates[$cKey]['source_channel'] = 'cross_source';
                        $candidates[$cKey]['breakdown']['corroborated_by_visit_id'] = $candidates[$fKey]['monitoring_record_id'];
                    }
                }
            }
        }

        // 4. Spatial Cluster Detection (Haversine <= 1000m across flagged stores in the last 14 days)
        $clusterSince = $now->subDays(AnomalyScoringPolicy::CORROBORATION_WINDOW_DAYS)->utc();
        $existingDismissedKeys = AnomalySignal::query()
            ->where('triage_status', AnomalySignal::STATUS_DISMISSED)
            ->pluck('dedup_key')
            ->flip();

        $byCommodityRecent = [];
        foreach ($candidates as $key => $cand) {
            if (! $cand['comparability_key'] || $cand['observed_at']->lt($clusterSince) || $existingDismissedKeys->has($key)) {
                continue;
            }
            if ($cand['store']->latitude === null || $cand['store']->longitude === null) {
                continue;
            }
            $byCommodityRecent[$cand['comparability_key']][] = $key;
        }

        $clustersDetected = 0;
        foreach ($byCommodityRecent as $compKey => $candKeys) {
            // One representative node per unique store
            $storeNodes = [];
            foreach ($candKeys as $key) {
                $sid = $candidates[$key]['store_id'];
                if (! isset($storeNodes[$sid])) {
                    $storeNodes[$sid] = [
                        'store' => $candidates[$key]['store'],
                        'keys' => [$key],
                    ];
                } else {
                    $storeNodes[$sid]['keys'][] = $key;
                }
            }
            if (count($storeNodes) < 2) {
                continue;
            }

            $storeIds = array_keys($storeNodes);
            $visited = [];
            foreach ($storeIds as $startId) {
                if (isset($visited[$startId])) {
                    continue;
                }
                $component = [];
                $queue = [$startId];
                $visited[$startId] = true;
                while ($queue !== []) {
                    $curr = array_shift($queue);
                    $component[] = $curr;
                    foreach ($storeIds as $other) {
                        if (isset($visited[$other])) {
                            continue;
                        }
                        $dist = StatisticalMath::haversineMeters(
                            (float) $storeNodes[$curr]['store']->latitude,
                            (float) $storeNodes[$curr]['store']->longitude,
                            (float) $storeNodes[$other]['store']->latitude,
                            (float) $storeNodes[$other]['store']->longitude
                        );
                        if ($dist <= AnomalyScoringPolicy::CLUSTER_RADIUS_METERS) {
                            $visited[$other] = true;
                            $queue[] = $other;
                        }
                    }
                }

                if (count($component) >= 2) {
                    $clustersDetected++;
                    sort($component, SORT_NUMERIC);
                    $memberPrices = [];
                    $memberNames = [];
                    $latSum = 0.0;
                    $lngSum = 0.0;
                    $sampleCand = $candidates[$storeNodes[$component[0]]['keys'][0]];

                    foreach ($component as $sid) {
                        $latSum += (float) $storeNodes[$sid]['store']->latitude;
                        $lngSum += (float) $storeNodes[$sid]['store']->longitude;
                        $memberNames[] = $storeNodes[$sid]['store']->store_name;
                        foreach ($storeNodes[$sid]['keys'] as $cKey) {
                            $candidates[$cKey]['signals'][] = AnomalyScoringPolicy::CODE_SPATIAL_CLUSTER_SURGE;
                            $candidates[$cKey]['metrics']['cluster_store_count'] = count($component);
                            $candidates[$cKey]['breakdown']['cluster_member_store_ids'] = $component;
                            if ($candidates[$cKey]['observed_price'] !== null) {
                                $memberPrices[] = $candidates[$cKey]['observed_price'];
                            }
                        }
                    }

                    $clusterDedup = 'spatial_cluster:'.$compKey.':'.implode('-', $component);
                    $avgPrice = $memberPrices !== [] ? round(array_sum($memberPrices) / count($memberPrices), 2) : null;
                    $candidates[$clusterDedup] = [
                        'dedup_key' => $clusterDedup,
                        'comparability_key' => $compKey,
                        'store_id' => $component[0],
                        'store' => $storeNodes[$component[0]]['store'],
                        'srp_id' => $sampleCand['srp_id'],
                        'monitoring_record_id' => null,
                        'consumer_report_id' => null,
                        'commodity_key' => $sampleCand['commodity_key'],
                        'commodity_name' => $sampleCand['commodity_name'],
                        'unit' => $sampleCand['unit'],
                        'source_channel' => 'spatial_cluster',
                        'source_type' => 'spatial_cluster',
                        'source_id' => null,
                        'observed_at' => $now->utc(),
                        'observed_price' => $avgPrice,
                        'reference_price' => $sampleCand['reference_price'],
                        'reference_type' => $sampleCand['reference_type'],
                        'historical_anchor_price' => null,
                        'peer_median_price' => $sampleCand['peer_median_price'],
                        'modified_z_score' => null,
                        'cumulative_30d_change_percent' => null,
                        'signals' => [AnomalyScoringPolicy::CODE_SPATIAL_CLUSTER_SURGE],
                        'metrics' => ['cluster_store_count' => count($component)],
                        'breakdown' => [
                            'channel' => 'spatial_cluster',
                            'center_lat' => round($latSum / count($component), 7),
                            'center_lng' => round($lngSum / count($component), 7),
                            'radius_meters' => AnomalyScoringPolicy::CLUSTER_RADIUS_METERS,
                            'member_store_ids' => $component,
                            'member_store_names' => $memberNames,
                            'average_flagged_price' => $avgPrice,
                        ],
                    ];
                }
            }
        }

        // 5. Persist candidates cleanly with Score & Explainable Summary
        $created = 0;
        $updated = 0;
        $detectedAt = now();

        DB::transaction(function () use ($candidates, $detectedAt, &$created, &$updated) {
            $existingMap = AnomalySignal::query()
                ->whereIn('dedup_key', array_keys($candidates))
                ->get()
                ->keyBy('dedup_key');

            foreach ($candidates as $dedupKey => $cand) {
                $scored = AnomalyScoringPolicy::score($cand['signals'], $cand['metrics']);
                $summary = $this->buildSummaryReason(
                    $cand['store']->store_name ?? 'Establishment',
                    $cand['commodity_name'] ?? 'Commodity',
                    $scored['components'],
                    $cand['observed_price'],
                    $cand['reference_price']
                );

                $payload = [
                    'store_id' => $cand['store_id'],
                    'srp_id' => $cand['srp_id'],
                    'monitoring_record_id' => $cand['monitoring_record_id'],
                    'consumer_report_id' => $cand['consumer_report_id'],
                    'commodity_key' => $cand['commodity_key'],
                    'commodity_name' => $cand['commodity_name'],
                    'unit' => $cand['unit'],
                    'source_channel' => $cand['source_channel'],
                    'source_type' => $cand['source_type'],
                    'source_id' => $cand['source_id'],
                    'observed_at' => $cand['observed_at'],
                    'observed_price' => $cand['observed_price'],
                    'reference_price' => $cand['reference_price'],
                    'reference_type' => $cand['reference_type'],
                    'historical_anchor_price' => $cand['historical_anchor_price'],
                    'peer_median_price' => $cand['peer_median_price'],
                    'modified_z_score' => $cand['modified_z_score'],
                    'cumulative_30d_change_percent' => $cand['cumulative_30d_change_percent'],
                    'risk_score' => $scored['risk_score'],
                    'severity' => $scored['severity'],
                    'signal_types_json' => array_values(array_unique($cand['signals'])),
                    'evidence_breakdown_json' => array_merge($cand['breakdown'], ['score_components' => $scored['components']]),
                    'summary_reason' => $summary,
                ];

                $existing = $existingMap->get($dedupKey);
                if (! $existing) {
                    AnomalySignal::create($payload + [
                        'dedup_key' => $dedupKey,
                        'triage_status' => AnomalySignal::STATUS_OPEN,
                        'detected_at' => $detectedAt,
                    ]);
                    $created++;
                } else {
                    $shouldReopen = $existing->triage_status === AnomalySignal::STATUS_DISMISSED
                        && (
                            $scored['risk_score'] >= $existing->risk_score + 10
                            || (! in_array(AnomalyScoringPolicy::CODE_CROSS_SOURCE_CORROBORATED, $existing->signal_types_json ?? [], true)
                                && in_array(AnomalyScoringPolicy::CODE_CROSS_SOURCE_CORROBORATED, $cand['signals'], true))
                        );

                    if ($shouldReopen) {
                        $payload['triage_status'] = AnomalySignal::STATUS_OPEN;
                        $payload['triage_notes'] = trim(($existing->triage_notes ? $existing->triage_notes."\n" : '')."[Re-opened automatically: risk escalated to {$scored['risk_score']}/100]");
                    }
                    $existing->update($payload);
                    $updated++;
                }
            }
        });

        $durationMs = (int) round((microtime(true) - $startedAt) * 1000);

        return AnomalyScanRun::create([
            'triggered_by' => $actor?->id,
            'trigger_source' => $triggerSource,
            'scanned_field_items' => $scannedFieldItems,
            'scanned_consumer_items' => $scannedConsumerItems,
            'signals_created' => $created,
            'signals_updated' => $updated,
            'clusters_detected' => $clustersDetected,
            'duration_ms' => max(1, $durationMs),
        ]);
    }

    private function velocityThresholdPercent(): float
    {
        try {
            if (Schema::hasTable('system_settings')) {
                $val = SystemSetting::query()->where('key', 'anomaly_threshold_percent')->value('value');
                if ($val !== null && is_numeric($val) && (float) $val > 0) {
                    return (float) $val;
                }
            }
        } catch (\Throwable) {
            // Fall through safely.
        }

        return AnomalyScoringPolicy::DEFAULT_VELOCITY_THRESHOLD_PERCENT;
    }

    /** @return array{0: array<string, array<int, array{price: float, at: CarbonImmutable, is_flagged: bool}>>, 1: array<string, array<int, array<int, array{price: float, at: CarbonImmutable}>>>} */
    private function indexVerifiedInspections(Collection $inspections, Collection $activeStores): array
    {
        $byStoreItem = [];
        $byCommodityStore = [];

        foreach ($inspections as $ins) {
            if (! $activeStores->has($ins->store_id)) {
                continue;
            }
            $compKey = SrpBulletin::comparabilityKey(
                $ins->bulletin?->commodity_key,
                $ins->bulletin?->unit,
                (int) $ins->srp_id
            );
            $at = CarbonImmutable::instance($ins->inspection_timestamp)->utc();
            $entry = [
                'price' => (float) $ins->recorded_price,
                'at' => $at,
                'is_flagged' => (bool) $ins->is_flagged,
            ];
            $byStoreItem[$ins->store_id.'|'.$compKey][] = $entry;
            $byCommodityStore[$compKey][$ins->store_id][] = ['price' => (float) $ins->recorded_price, 'at' => $at];
        }

        return [$byStoreItem, $byCommodityStore];
    }

    /** @param array<int, array{price: float, at: CarbonImmutable, is_flagged: bool}> $series */
    private function evaluateStoreHistory(array $series, CarbonImmutable $observedAt, float $currentPrice, float $thresholdPercent): array
    {
        $cutoff30d = $observedAt->subDays(AnomalyScoringPolicy::CREEP_WINDOW_DAYS);
        $priorPrices = [];
        $anchor = null;

        foreach ($series as $point) {
            if (! $point['at']->lt($observedAt)) {
                continue;
            }
            $priorPrices[] = $point['price'];
            if ($anchor === null && $point['at']->gte($cutoff30d)) {
                $anchor = $point;
            }
        }

        $cumPct = null;
        $isCreep = false;
        if ($anchor && $anchor['price'] > 0) {
            $cumPct = round((($currentPrice - $anchor['price']) / $anchor['price']) * 100.0, 2);
            $isCreep = $currentPrice > $anchor['price'] * (1.0 + $thresholdPercent / 100.0);
        }

        $ewma = StatisticalMath::ewmaControlLimits($priorPrices);
        $isEwmaBreak = $ewma['available'] && $ewma['upper_control_limit'] !== null && $currentPrice > $ewma['upper_control_limit'] + 0.005;

        return [
            'anchor_price' => $anchor['price'] ?? null,
            'anchor_date' => $anchor ? $anchor['at']->toDateString() : null,
            'cumulative_30d_change_percent' => $cumPct,
            'is_30d_creep' => $isCreep,
            'ewma' => $ewma,
            'is_ewma_break' => $isEwmaBreak,
        ];
    }

    /** @param array<int, array<int, array{price: float, at: CarbonImmutable}>> $marketSeriesByStore */
    private function evaluatePeerOutlier(array $marketSeriesByStore, int $excludeStoreId, CarbonImmutable $observedAt, float $candidatePrice): array
    {
        $minAt = $observedAt->subDays(AnomalyScoringPolicy::PEER_WINDOW_DAYS);
        $maxAt = $observedAt->addDays(7);
        $peerPrices = [];

        foreach ($marketSeriesByStore as $storeId => $points) {
            if ((int) $storeId === $excludeStoreId) {
                continue;
            }
            $latestInWindow = null;
            foreach ($points as $point) {
                if ($point['at']->gte($minAt) && $point['at']->lte($maxAt)) {
                    $latestInWindow = $point['price'];
                }
            }
            if ($latestInWindow !== null) {
                $peerPrices[] = $latestInWindow;
            }
        }

        return StatisticalMath::modifiedZScore($candidatePrice, $peerPrices, AnomalyScoringPolicy::MODIFIED_Z_THRESHOLD);
    }

    /** @param array<int, array{price: float, at: CarbonImmutable, is_flagged: bool}> $series */
    private function evaluateShelfVsPosDivergence(array $series, CarbonImmutable $observedAt, float $receiptPrice): array
    {
        $minAt = $observedAt->subDays(AnomalyScoringPolicy::CORROBORATION_WINDOW_DAYS);
        $maxAt = $observedAt->addDays(AnomalyScoringPolicy::CORROBORATION_WINDOW_DAYS);

        $closestCompliant = null;
        $bestDiff = PHP_INT_MAX;

        foreach ($series as $point) {
            if ($point['is_flagged'] || $point['at']->lt($minAt) || $point['at']->gt($maxAt)) {
                continue;
            }
            $diffSec = abs($observedAt->getTimestamp() - $point['at']->getTimestamp());
            if ($diffSec < $bestDiff) {
                $bestDiff = $diffSec;
                $closestCompliant = $point;
            }
        }

        if (! $closestCompliant || $closestCompliant['price'] <= 0) {
            return ['diverged' => false, 'field_price' => null, 'divergence_percent' => null];
        }

        $pct = round((($receiptPrice - $closestCompliant['price']) / $closestCompliant['price']) * 100.0, 2);
        $diverged = $receiptPrice > $closestCompliant['price'] * (1.0 + AnomalyScoringPolicy::SHELF_POS_DIVERGENCE_PERCENT / 100.0);

        return [
            'diverged' => $diverged,
            'field_price' => $closestCompliant['price'],
            'field_date' => $closestCompliant['at']->toDateString(),
            'divergence_percent' => $pct,
        ];
    }

    private function observedDateForReport(ConsumerReport $report): string
    {
        $detected = data_get($report->raw_ocr_json, 'transaction_date');
        if (is_string($detected) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $detected)) {
            try {
                $parsed = CarbonImmutable::createFromFormat('!Y-m-d', $detected);
                if ($parsed && $parsed->format('Y-m-d') === $detected) {
                    return $detected;
                }
            } catch (\Throwable) {
                // Fall back below.
            }
        }

        return ($report->submitted_at ?? $report->created_at ?? now())->setTimezone('Asia/Manila')->toDateString();
    }

    /** @param array<int, array{code: string, label: string, points: int, detail: string}> $components */
    private function buildSummaryReason(string $storeName, string $commodityName, array $components, ?float $observedPrice, ?float $referencePrice): string
    {
        $details = collect($components)->take(2)->pluck('detail')->implode('; ');
        $priceSnippet = $observedPrice !== null
            ? sprintf(' at ₱%.2f%s', $observedPrice, $referencePrice !== null ? sprintf(' (Ref ₱%.2f)', $referencePrice) : '')
            : '';

        return "{$storeName} — {$commodityName}{$priceSnippet}: {$details}.";
    }
}
