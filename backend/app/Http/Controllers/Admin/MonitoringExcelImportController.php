<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\ItemAlias;
use App\Models\MonitoringRecord;
use App\Models\MonitoringRecordItem;
use App\Models\SrpBulletin;
use App\Models\Store;
use App\Models\TemporalInspection;
use App\Models\User;
use App\Services\Admin\AdminAuthorizationService;
use App\Services\Admin\AuditTrailService;
use App\Services\Admin\SrpCatalogService;
use App\Services\FieldReferenceResolver;
use App\Support\MonitoringPeriod;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class MonitoringExcelImportController extends Controller
{
    public const CLIENT_VERSION = 'admin-excel-import-v1';

    private const PLACEHOLDER_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    public function catalog(Request $request, AdminAuthorizationService $auth, SrpCatalogService $catalog)
    {
        $auth->requireManager($request->user());

        $stores = Store::query()
            ->where('is_active', true)
            ->orderBy('store_name')
            ->get(['id', 'store_name', 'address', 'dti_sec_number']);

        $current = $catalog->currentRecords();
        $commodities = $current->map(fn (SrpBulletin $srp) => [
            'id' => $srp->id,
            'commodity_name' => $srp->commodity_name,
            'unit' => $srp->unit,
            'category' => $srp->category ?? 'General',
            'regulatory_classification' => str_contains(strtoupper(trim((string) $srp->regulatory_classification)), 'PRIME')
                ? 'Prime Commodities'
                : 'Basic Necessities',
            'baseline_price' => (float) $srp->baseline_price,
            'commodity_key' => $srp->commodity_key,
        ])->values();

        $aliases = ItemAlias::query()
            ->orderBy('alias_name')
            ->get(['id', 'alias_name', 'srp_bulletin_id']);

        $officers = User::query()
            ->where('is_active', true)
            ->whereIn('role', ['field_officer', 'dti_evaluator', 'super_admin'])
            ->orderByRaw("CASE WHEN role = 'field_officer' THEN 0 ELSE 1 END")
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'role']);

        return response()->json([
            'data' => [
                'stores' => $stores,
                'commodities' => $commodities,
                'aliases' => $aliases,
                'officers' => $officers,
            ],
        ]);
    }

    public function import(
        Request $request,
        AdminAuthorizationService $auth,
        AuditTrailService $audit,
        FieldReferenceResolver $references,
        SrpCatalogService $catalog,
    ) {
        $auth->requireManager($request->user());

        $data = $request->validate([
            'duplicate_mode' => ['required', Rule::in(['merge', 'skip'])],
            'officer_user_id' => ['nullable', 'integer', 'exists:users,id'],
            'new_stores' => ['nullable', 'array', 'max:100'],
            'new_stores.*.temp_key' => ['required', 'string', 'max:160'],
            'new_stores.*.store_name' => ['required', 'string', 'max:255'],
            'new_stores.*.address' => ['nullable', 'string', 'max:500'],
            'new_commodities' => ['nullable', 'array', 'max:500'],
            'new_commodities.*.temp_key' => ['required', 'string', 'max:160'],
            'new_commodities.*.commodity_name' => ['required', 'string', 'max:255'],
            'new_commodities.*.unit' => ['nullable', 'string', 'max:80'],
            'new_commodities.*.category' => ['nullable', 'string', 'max:160'],
            'new_commodities.*.regulatory_classification' => ['nullable', 'string', 'max:80'],
            'new_commodities.*.baseline_price' => ['required', 'numeric', 'gt:0', 'max:1000000'],
            'learned_aliases' => ['nullable', 'array', 'max:500'],
            'learned_aliases.*.alias_name' => ['required', 'string', 'max:255'],
            'learned_aliases.*.srp_id' => ['nullable', 'integer', 'exists:srp_bulletins,id'],
            'learned_aliases.*.commodity_temp_key' => ['nullable', 'string', 'max:160'],
            'visits' => ['required', 'array', 'min:1', 'max:500'],
            'visits.*.store_id' => ['nullable', 'integer', 'exists:stores,id'],
            'visits.*.store_temp_key' => ['nullable', 'string', 'max:160'],
            'visits.*.monitoring_date' => ['required', 'date'],
            'visits.*.officer_user_id' => ['nullable', 'integer', 'exists:users,id'],
            'visits.*.representative_name' => ['nullable', 'string', 'max:255'],
            'visits.*.items' => ['required', 'array', 'min:1', 'max:500'],
            'visits.*.items.*.srp_id' => ['nullable', 'integer', 'exists:srp_bulletins,id'],
            'visits.*.items.*.commodity_temp_key' => ['nullable', 'string', 'max:160'],
            'visits.*.items.*.recorded_price' => ['required', 'numeric', 'gt:0', 'max:1000000'],
        ]);

        $actor = $request->user();
        $defaultOfficerId = $data['officer_user_id']
            ?? User::query()->where('role', 'field_officer')->where('is_active', true)->value('id')
            ?? $actor->id;

        $pngBytes = base64_decode(self::PLACEHOLDER_PNG_BASE64);
        $sigHash = hash('sha256', $pngBytes);
        $disk = (string) config('filesystems.receipt_evidence_disk', 'receipt_evidence');
        $officerSigPath = "field-monitoring/excel-import/officer-{$sigHash}.png";
        $repSigPath = "field-monitoring/excel-import/representative-{$sigHash}.png";

        if (! Storage::disk($disk)->exists($officerSigPath)) {
            Storage::disk($disk)->put($officerSigPath, $pngBytes, ['visibility' => 'private']);
        }
        if (! Storage::disk($disk)->exists($repSigPath)) {
            Storage::disk($disk)->put($repSigPath, $pngBytes, ['visibility' => 'private']);
        }

        $summary = DB::transaction(function () use (
            $request,
            $data,
            $actor,
            $defaultOfficerId,
            $disk,
            $officerSigPath,
            $repSigPath,
            $sigHash,
            $audit,
            $references,
            $catalog,
        ) {
            $storeTempMap = [];
            $commodityTempMap = [];
            $createdStoresCount = 0;
            $createdCommoditiesCount = 0;
            $learnedAliasesCount = 0;

            // Find earliest visit date so newly created SRP bulletins are effective on or before the earliest imported visit
            $earliestDate = collect($data['visits'])
                ->map(fn (array $v) => CarbonImmutable::parse($v['monitoring_date'], 'Asia/Manila')->toDateString())
                ->min() ?? now('Asia/Manila')->toDateString();

            // 1. Create or resolve new stores
            foreach ($data['new_stores'] ?? [] as $newStore) {
                $trimmedName = trim($newStore['store_name']);
                $existingStore = Store::query()
                    ->whereRaw('LOWER(store_name) = ?', [Str::lower($trimmedName)])
                    ->first();

                if ($existingStore) {
                    $storeTempMap[$newStore['temp_key']] = $existingStore->id;
                } else {
                    $created = Store::create([
                        'store_name' => $trimmedName,
                        'owner_name' => 'Registered Proprietor',
                        'address' => trim($newStore['address'] ?? '') ?: 'San Jose de Buenavista, Antique',
                        'latitude' => 10.7424,
                        'longitude' => 121.9406,
                        'recidivism_index' => 0,
                        'is_active' => true,
                        'is_verified' => true,
                        'is_public' => true,
                        'verified_at' => now(),
                        'verified_by' => $actor->id,
                    ]);
                    $storeTempMap[$newStore['temp_key']] = $created->id;
                    $createdStoresCount++;
                }
            }

            // 2. Create or resolve new commodities
            $claimedKeys = [];
            foreach ($data['new_commodities'] ?? [] as $newComm) {
                $trimmedName = trim($newComm['commodity_name']);
                $trimmedUnit = trim((string) ($newComm['unit'] ?? '')) ?: null;
                $trimmedCat = trim((string) ($newComm['category'] ?? '')) ?: 'General';
                $rawClass = strtoupper(trim((string) ($newComm['regulatory_classification'] ?? 'BASIC_NECESSITY')));
                $classification = str_contains($rawClass, 'PRIME') ? 'PRIME_COMMODITY' : 'BASIC_NECESSITY';

                $existingQuery = SrpBulletin::query()->whereRaw('LOWER(commodity_name) = ?', [Str::lower($trimmedName)]);
                if ($trimmedUnit !== null) {
                    $existingQuery->whereRaw('LOWER(unit) = ?', [Str::lower($trimmedUnit)]);
                }
                $existingBulletin = $existingQuery->orderByDesc('effective_date')->orderByDesc('id')->first();

                if ($existingBulletin) {
                    $commodityTempMap[$newComm['temp_key']] = $existingBulletin->id;
                } else {
                    $key = $catalog->commodityKey($trimmedName, $trimmedUnit, $trimmedCat, $claimedKeys);
                    $claimedKeys[$key] = $trimmedCat;
                    $createdBulletin = SrpBulletin::create([
                        'commodity_name' => $trimmedName,
                        'unit' => $trimmedUnit,
                        'category' => $trimmedCat,
                        'regulatory_classification' => $classification,
                        'baseline_price' => (float) $newComm['baseline_price'],
                        'effective_date' => $earliestDate,
                        'is_active' => true,
                        'price_freeze_applicable' => $classification === 'BASIC_NECESSITY',
                        'commodity_key' => $key,
                        'source_reference' => 'Historical Excel Import',
                        'created_by' => $actor->id,
                    ]);
                    $commodityTempMap[$newComm['temp_key']] = $createdBulletin->id;
                    $createdCommoditiesCount++;
                }
            }

            // 3. Save learned aliases
            foreach ($data['learned_aliases'] ?? [] as $aliasPayload) {
                $aliasName = trim($aliasPayload['alias_name']);
                if ($aliasName === '') {
                    continue;
                }
                $targetSrpId = $aliasPayload['srp_id']
                    ?? (isset($aliasPayload['commodity_temp_key']) ? ($commodityTempMap[$aliasPayload['commodity_temp_key']] ?? null) : null);

                if (! $targetSrpId) {
                    continue;
                }

                $alreadyExists = ItemAlias::query()
                    ->whereRaw('LOWER(alias_name) = ?', [Str::lower($aliasName)])
                    ->exists();

                if (! $alreadyExists) {
                    ItemAlias::create([
                        'alias_name' => $aliasName,
                        'srp_bulletin_id' => $targetSrpId,
                    ]);
                    $learnedAliasesCount++;
                }
            }

            // 4. Normalize and group visits by store_id + monitoring_date, then sort chronologically
            $groupedVisits = [];
            foreach ($data['visits'] as $visit) {
                $storeId = $visit['store_id']
                    ?? (isset($visit['store_temp_key']) ? ($storeTempMap[$visit['store_temp_key']] ?? null) : null);

                if (! $storeId) {
                    continue;
                }

                $dateStr = CarbonImmutable::parse($visit['monitoring_date'], 'Asia/Manila')->toDateString();
                $groupKey = "{$storeId}_{$dateStr}";

                if (! isset($groupedVisits[$groupKey])) {
                    $groupedVisits[$groupKey] = [
                        'store_id' => (int) $storeId,
                        'monitoring_date' => $dateStr,
                        'officer_user_id' => (int) ($visit['officer_user_id'] ?? $defaultOfficerId),
                        'representative_name' => trim((string) ($visit['representative_name'] ?? '')) ?: 'Establishment Representative (Excel Import)',
                        'items' => [],
                    ];
                }

                foreach ($visit['items'] as $item) {
                    $srpId = $item['srp_id']
                        ?? (isset($item['commodity_temp_key']) ? ($commodityTempMap[$item['commodity_temp_key']] ?? null) : null);

                    if ($srpId && (float) $item['recorded_price'] > 0) {
                        $groupedVisits[$groupKey]['items'][(int) $srpId] = (float) $item['recorded_price'];
                    }
                }
            }

            $sortedVisits = collect($groupedVisits)
                ->filter(fn (array $v) => count($v['items']) > 0)
                ->sortBy([['monitoring_date', 'asc'], ['store_id', 'asc']])
                ->values();

            $createdVisitsCount = 0;
            $mergedVisitsCount = 0;
            $skippedVisitsCount = 0;
            $totalItemsRecorded = 0;
            $flaggedAnomaliesCount = 0;
            $lastSubjectRecord = null;

            $allSrpIds = $sortedVisits->flatMap(fn (array $v) => array_keys($v['items']))->unique()->values()->all();
            $bulletinsById = SrpBulletin::query()->whereIn('id', $allSrpIds)->get()->keyBy('id');
            $storesById = Store::query()->whereIn('id', $sortedVisits->pluck('store_id')->unique()->all())->get()->keyBy('id');

            foreach ($sortedVisits as $visit) {
                $store = $storesById->get($visit['store_id']);
                if (! $store) {
                    continue;
                }

                $dayStart = CarbonImmutable::parse($visit['monitoring_date'].' 00:00:00', 'Asia/Manila')->utc();
                $dayEnd = CarbonImmutable::parse($visit['monitoring_date'].' 23:59:59', 'Asia/Manila')->utc();
                $finalizedAt = CarbonImmutable::parse($visit['monitoring_date'].' 10:00:00', 'Asia/Manila')->utc();

                $existingRecord = MonitoringRecord::query()
                    ->where('store_id', $store->id)
                    ->where('status', 'accepted')
                    ->whereBetween('finalized_at', [$dayStart, $dayEnd])
                    ->orderByDesc('finalized_at')
                    ->first();

                if ($existingRecord && $data['duplicate_mode'] === 'skip') {
                    $skippedVisitsCount++;
                    continue;
                }

                if ($existingRecord) {
                    $record = $existingRecord;
                    $mergedVisitsCount++;
                } else {
                    $protocol = $references->protocolAt($finalizedAt);
                    $record = MonitoringRecord::create([
                        'client_uuid' => 'excel-import-'.$store->id.'-'.$visit['monitoring_date'].'-'.Str::lower(Str::random(6)),
                        'officer_user_id' => $visit['officer_user_id'],
                        'store_id' => $store->id,
                        'offline_lease_id' => null,
                        'status' => 'accepted',
                        'started_at' => $finalizedAt->subMinutes(20),
                        'finalized_at' => $finalizedAt,
                        'received_at' => now(),
                        'latitude' => (float) ($store->latitude ?: 10.7424),
                        'longitude' => (float) ($store->longitude ?: 121.9406),
                        'location_accuracy_meters' => 10.0,
                        'location_captured_at' => $finalizedAt->subMinutes(2),
                        'representative_name' => $visit['representative_name'],
                        'representative_title' => 'Store Representative',
                        'officer_signature_disk' => $disk,
                        'officer_signature_path' => $officerSigPath,
                        'officer_signature_sha256' => $sigHash,
                        'representative_signature_disk' => $disk,
                        'representative_signature_path' => $repSigPath,
                        'representative_signature_sha256' => $sigHash,
                        'sync_source' => 'excel_import',
                        'client_version' => self::CLIENT_VERSION,
                        'protocol_mode' => $protocol['mode'],
                        'protocol_reference' => $protocol['reference'],
                        'field_verification_request_id' => null,
                    ]);
                    $createdVisitsCount++;
                }

                $lastSubjectRecord = $record;
                $visitObservedAt = $record->finalized_at;

                foreach ($visit['items'] as $srpId => $recordedPrice) {
                    $bulletin = $bulletinsById->get($srpId);
                    if (! $bulletin) {
                        continue;
                    }

                    // Resolve reference price in effect on the visit date; if historical date predates bulletin effective_date, fall back to the bulletin itself
                    $reference = $references->resolve($bulletin, $visitObservedAt);
                    if ($reference['status'] === 'unavailable' && $reference['type'] === 'standard_srp' && $bulletin->baseline_price > 0) {
                        $reference = $references->resolve($bulletin, $visitObservedAt, true);
                    }
                    $reference['reference_version'] = $references->version($reference);

                    $previous = TemporalInspection::query()
                        ->where('store_id', $store->id)
                        ->whereIn('srp_id', SrpBulletin::comparableIds($bulletin))
                        ->where('validation_status', 'verified')
                        ->where('inspection_timestamp', '>=', MonitoringPeriod::comparableSince($visitObservedAt))
                        ->where('inspection_timestamp', '<', $visitObservedAt)
                        ->orderByDesc('inspection_timestamp')
                        ->orderByDesc('id')
                        ->value('recorded_price');

                    $previous = $previous === null ? null : (float) $previous;
                    $baseline = (float) $bulletin->baseline_price;
                    $comparisonValue = $reference['value'];
                    $variance = $comparisonValue > 0 ? (($recordedPrice - $comparisonValue) / $comparisonValue) * 100 : null;
                    $breachesReference = $comparisonValue !== null && $comparisonValue > 0 && $recordedPrice > $comparisonValue;
                    $previousVariance = $previous > 0 ? (($recordedPrice - $previous) / $previous) * 100 : null;
                    $isSpike = $previous > 0 && $recordedPrice > $previous * (1 + MonitoringRecordItem::PREVIOUS_PRICE_THRESHOLD / 100);
                    $isAnomaly = $breachesReference || $isSpike;
                    $findingBasis = $breachesReference ? $reference['type'] : ($isSpike ? MonitoringRecordItem::SPIKE_BASIS : null);

                    $existingItem = MonitoringRecordItem::query()
                        ->where('monitoring_record_id', $record->id)
                        ->where('srp_id', $bulletin->id)
                        ->first();

                    $itemAttributes = [
                        'recorded_price' => $recordedPrice,
                        'baseline_price' => $baseline,
                        'previous_price' => $previous,
                        'variance_percent' => $variance,
                        'previous_price_variance_percent' => $previousVariance,
                        'is_previous_price_spike' => $isSpike,
                        'finding_basis' => $findingBasis,
                        'is_anomaly' => $isAnomaly,
                        'reference_status' => $reference['status'],
                        'reference_type' => $reference['type'],
                        'reference_label' => $reference['label'],
                        'reference_value' => $reference['value'],
                        'reference_source' => $reference['source'],
                        'reference_effective_date' => $reference['effective_date'],
                        'reference_source_id' => $reference['source_id'] ?? null,
                        'reference_version' => $reference['reference_version'] ?? null,
                    ];

                    if ($existingItem) {
                        $existingItem->update($itemAttributes);
                        $itemModel = $existingItem;
                        TemporalInspection::query()
                            ->where('monitoring_record_item_id', $itemModel->id)
                            ->update([
                                'recorded_price' => $recordedPrice,
                                'is_flagged' => $isAnomaly,
                                'inspection_timestamp' => $visitObservedAt,
                                'sync_timestamp' => now(),
                            ]);
                    } else {
                        $itemModel = MonitoringRecordItem::create([
                            'monitoring_record_id' => $record->id,
                            'srp_id' => $bulletin->id,
                            ...$itemAttributes,
                        ]);

                        TemporalInspection::create([
                            'store_id' => $store->id,
                            'srp_id' => $bulletin->id,
                            'recorded_price' => $recordedPrice,
                            'is_flagged' => $isAnomaly,
                            'inspection_timestamp' => $visitObservedAt,
                            'sync_timestamp' => now(),
                            'officer_signature' => $officerSigPath,
                            'vendor_signature' => $repSigPath,
                            'validation_status' => 'verified',
                            'validated_at' => now(),
                            'monitoring_record_id' => $record->id,
                            'monitoring_record_item_id' => $itemModel->id,
                            'officer_user_id' => $visit['officer_user_id'],
                        ]);
                    }

                    $totalItemsRecorded++;
                    if ($isAnomaly) {
                        $flaggedAnomaliesCount++;
                    }
                }
            }

            $resultSummary = [
                'created_visits' => $createdVisitsCount,
                'merged_visits' => $mergedVisitsCount,
                'skipped_visits' => $skippedVisitsCount,
                'total_items_recorded' => $totalItemsRecorded,
                'flagged_anomalies' => $flaggedAnomaliesCount,
                'created_stores' => $createdStoresCount,
                'created_commodities' => $createdCommoditiesCount,
                'learned_aliases' => $learnedAliasesCount,
            ];

            if ($lastSubjectRecord) {
                $audit->recordOrFail($request, 'monitoring.excel_imported', $lastSubjectRecord, $resultSummary);
            }

            return $resultSummary;
        });

        return response()->json(['data' => $summary], 201);
    }
}
