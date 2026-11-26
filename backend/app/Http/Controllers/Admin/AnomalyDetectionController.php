<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AnomalyScanRun;
use App\Models\AnomalySignal;
use App\Models\FieldVerificationRequest;
use App\Models\SrpBulletin;
use App\Models\Store;
use App\Models\TemporalInspection;
use App\Models\User;
use App\Services\Admin\AdminAuthorizationService;
use App\Services\Admin\AuditTrailService;
use App\Services\Anomaly\AnomalyDetectionEngine;
use App\Services\Anomaly\AnomalyScoringPolicy;
use App\Services\Anomaly\StatisticalMath;
use App\Services\FieldNotificationService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class AnomalyDetectionController extends Controller
{
    public function index(Request $request, AdminAuthorizationService $auth)
    {
        $auth->requireManager($request->user());

        $filters = $request->validate([
            'triage_status' => ['nullable', Rule::in(['all', 'active', 'open', 'under_review', 'verification_dispatched', 'escalated_legal', 'dismissed'])],
            'severity' => ['nullable', Rule::in(['all', 'priority', 'critical', 'high', 'medium', 'low'])],
            'source_channel' => ['nullable', Rule::in(['all', 'field_monitoring', 'consumer_receipt', 'cross_source', 'spatial_cluster', 'telemetry'])],
            'signal_type' => ['nullable', 'string', 'max:64'],
            'store_id' => ['nullable', 'integer', 'exists:stores,id'],
            'search' => ['nullable', 'string', 'max:255'],
            'period' => ['nullable', Rule::in(['7d', '30d', '90d', 'all'])],
            'deduplicate' => ['nullable', Rule::in(['none', 'latest_item'])],
            'per_page' => ['nullable', 'integer', Rule::in([10, 25, 50])],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $query = AnomalySignal::query()
            ->with([
                'store:id,store_name,address,latitude,longitude,recidivism_index',
                'triager:id,name',
                'verificationRequest:id,status,claimed_by',
                'legalNotice:id,control_number,notice_type,status',
                'consumerReport:id,report_reference,status',
                'monitoringRecord:id,finalized_at,protocol_mode',
            ]);

        $triageFilter = $filters['triage_status'] ?? 'active';
        if ($triageFilter === 'active') {
            $query->whereIn('triage_status', AnomalySignal::ACTIVE_TRIAGE_STATUSES);
        } elseif ($triageFilter !== 'all') {
            $query->where('triage_status', $triageFilter);
        }

        $severityFilter = $filters['severity'] ?? 'all';
        if ($severityFilter === 'priority') {
            $query->whereIn('severity', ['critical', 'high']);
        } elseif ($severityFilter !== 'all') {
            $query->where('severity', $severityFilter);
        }
        if (($filters['source_channel'] ?? 'all') !== 'all') {
            $query->where('source_channel', $filters['source_channel']);
        }
        if (! empty($filters['signal_type']) && $filters['signal_type'] !== 'all') {
            $query->whereJsonContains('signal_types_json', $filters['signal_type']);
        }
        if (isset($filters['store_id'])) {
            $query->where('store_id', $filters['store_id']);
        }
        if ($search = trim((string) ($filters['search'] ?? ''))) {
            $like = DB::getDriverName() === 'pgsql' ? 'ilike' : 'like';
            $query->where(fn ($nested) => $nested
                ->where('commodity_name', $like, "%{$search}%")
                ->orWhere('summary_reason', $like, "%{$search}%")
                ->orWhereHas('store', fn ($sq) => $sq->where('store_name', $like, "%{$search}%")->orWhere('address', $like, "%{$search}%"))
            );
        }

        $period = $filters['period'] ?? 'all';
        if ($period !== 'all') {
            $days = match ($period) {
                '7d' => 7,
                '30d' => 30,
                '90d' => 90,
                default => 30,
            };
            $query->where('observed_at', '>=', now()->subDays($days));
        }

        if (($filters['deduplicate'] ?? 'none') === 'latest_item') {
            $keptIds = [];
            $seenKeys = [];
            $candidates = (clone $query)
                ->orderByDesc('observed_at')
                ->orderByDesc('risk_score')
                ->orderByDesc('id')
                ->get(['id', 'store_id', 'commodity_key', 'source_channel', 'dedup_key']);

            foreach ($candidates as $row) {
                $groupKey = $this->issueGroupKey($row);
                if (! isset($seenKeys[$groupKey])) {
                    $seenKeys[$groupKey] = true;
                    $keptIds[] = $row->id;
                }
            }

            if ($keptIds === []) {
                $query->whereRaw('1 = 0');
            } else {
                $query->whereIn('id', $keptIds);
            }
        }

        $page = $query->orderByDesc('risk_score')->orderByDesc('observed_at')->orderByDesc('id')
            ->paginate($filters['per_page'] ?? 10);

        return response()->json([
            'data' => $page,
            'summary' => $this->buildSummary(),
        ]);
    }

    public function scan(Request $request, AdminAuthorizationService $auth, AnomalyDetectionEngine $engine, AuditTrailService $audit)
    {
        $auth->requireManager($request->user());
        $data = $request->validate([
            'lookback_days' => ['nullable', 'integer', 'min:7', 'max:180'],
        ]);

        $run = $engine->scanAll($request->user(), 'manual', (int) ($data['lookback_days'] ?? 60));

        $audit->recordOrFail($request, 'anomaly.scan_completed', $run, [
            'scanned_field_items' => $run->scanned_field_items,
            'scanned_consumer_items' => $run->scanned_consumer_items,
            'signals_created' => $run->signals_created,
            'signals_updated' => $run->signals_updated,
            'clusters_detected' => $run->clusters_detected,
            'duration_ms' => $run->duration_ms,
        ]);

        return response()->json([
            'data' => $run,
            'summary' => $this->buildSummary(),
        ]);
    }

    public function show(Request $request, AnomalySignal $anomalySignal, AdminAuthorizationService $auth)
    {
        $auth->requireManager($request->user());
        $anomalySignal->load([
            'store:id,store_name,address,latitude,longitude,dti_sec_number,recidivism_index',
            'bulletin:id,commodity_name,commodity_key,unit,baseline_price',
            'triager:id,name,email',
            'verificationRequest.claimant:id,name',
            'legalNotice:id,control_number,notice_type,status',
            'monitoringRecord:id,finalized_at,protocol_mode,protocol_reference,representative_name',
            'consumerReport:id,report_reference,status,submitted_at',
        ]);

        $compIds = $anomalySignal->bulletin ? SrpBulletin::comparableIds($anomalySignal->bulletin) : ($anomalySignal->srp_id ? [$anomalySignal->srp_id] : []);
        $since = now()->subDays(60);

        $storeSeries = [];
        $ewmaBand = ['available' => false, 'ewma' => null, 'upper_control_limit' => null, 'std_dev' => null];
        if ($anomalySignal->store_id && $compIds !== []) {
            $historyRows = TemporalInspection::query()
                ->where('store_id', $anomalySignal->store_id)
                ->whereIn('srp_id', $compIds)
                ->where('validation_status', 'verified')
                ->where('inspection_timestamp', '>=', $since)
                ->orderBy('inspection_timestamp')
                ->orderBy('id')
                ->get(['recorded_price', 'inspection_timestamp', 'is_flagged']);

            $storeSeries = $historyRows->map(fn ($row) => [
                'date' => $row->inspection_timestamp->setTimezone('Asia/Manila')->toDateString(),
                'price' => (float) $row->recorded_price,
                'is_flagged' => (bool) $row->is_flagged,
            ])->values()->all();

            $priorForEwma = $historyRows
                ->filter(fn ($row) => $row->inspection_timestamp->lt($anomalySignal->observed_at))
                ->pluck('recorded_price')
                ->all();
            $ewmaBand = StatisticalMath::ewmaControlLimits($priorForEwma);
        }

        $peerDistribution = [];
        if ($compIds !== []) {
            $peerRows = TemporalInspection::query()
                ->with('store:id,store_name')
                ->whereIn('srp_id', $compIds)
                ->where('validation_status', 'verified')
                ->where('inspection_timestamp', '>=', now()->subDays(AnomalyScoringPolicy::PEER_WINDOW_DAYS))
                ->whereHas('store', fn ($q) => $q->where('is_active', true))
                ->orderByDesc('inspection_timestamp')
                ->orderByDesc('id')
                ->get()
                ->unique('store_id');

            $peerDistribution = $peerRows->map(fn ($row) => [
                'store_id' => (int) $row->store_id,
                'store_name' => $row->store?->store_name ?? 'Store #'.$row->store_id,
                'recorded_price' => (float) $row->recorded_price,
                'observed_at' => $row->inspection_timestamp->setTimezone('Asia/Manila')->toDateString(),
                'is_subject_store' => (int) $row->store_id === (int) $anomalySignal->store_id,
            ])->sortBy('recorded_price')->values()->all();
        }

        $relatedSignals = $anomalySignal->store_id
            ? AnomalySignal::query()
                ->where('store_id', $anomalySignal->store_id)
                ->where('id', '!=', $anomalySignal->id)
                ->whereIn('triage_status', AnomalySignal::ACTIVE_TRIAGE_STATUSES)
                ->orderByDesc('risk_score')
                ->limit(5)
                ->get(['id', 'commodity_name', 'risk_score', 'severity', 'source_channel', 'triage_status', 'observed_at'])
            : collect();

        return response()->json([
            'data' => [
                'signal' => $anomalySignal,
                'store_price_series' => $storeSeries,
                'ewma_band' => $ewmaBand,
                'peer_distribution' => $peerDistribution,
                'related_signals' => $relatedSignals,
            ],
        ]);
    }

    public function triage(Request $request, AnomalySignal $anomalySignal, AdminAuthorizationService $auth, AuditTrailService $audit)
    {
        $auth->requireManager($request->user());
        $data = $request->validate([
            'action' => ['required', Rule::in(['mark_review', 'dismiss'])],
            'triage_outcome' => ['nullable', Rule::in(['false_positive_ocr', 'legitimate_market_adjustment', 'packaging_unit_mismatch', 'resolved_superseded', 'other'])],
            'notes' => [$request->input('action') === 'dismiss' ? 'required' : 'nullable', 'string', 'max:2000'],
        ]);

        $updated = DB::transaction(function () use ($request, $anomalySignal, $data, $audit) {
            if ($anomalySignal->store_id) {
                Store::whereKey($anomalySignal->store_id)->lockForUpdate()->first();
            }
            $signal = AnomalySignal::query()->lockForUpdate()->findOrFail($anomalySignal->id);
            $nextStatus = $data['action'] === 'dismiss' ? AnomalySignal::STATUS_DISMISSED : AnomalySignal::STATUS_UNDER_REVIEW;

            $signal->update([
                'triage_status' => $nextStatus,
                'triage_outcome' => $data['action'] === 'dismiss' ? ($data['triage_outcome'] ?? 'other') : null,
                'triage_notes' => $data['notes'] ?? null,
                'triaged_by' => $request->user()->id,
                'triaged_at' => now(),
            ]);

            $auditAction = $data['action'] === 'dismiss' ? 'anomaly.dismissed' : 'anomaly.triaged';
            $audit->recordOrFail($request, $auditAction, $signal, [
                'store_id' => $signal->store_id,
                'triage_status' => $nextStatus,
                'triage_outcome' => $signal->triage_outcome,
                'risk_score' => $signal->risk_score,
            ]);

            return $signal->fresh(['store:id,store_name,address', 'triager:id,name']);
        });

        return response()->json(['data' => $updated]);
    }

    public function dispatchVerification(
        Request $request,
        AnomalySignal $anomalySignal,
        AdminAuthorizationService $auth,
        AuditTrailService $audit,
        FieldNotificationService $notifications
    ) {
        $auth->requireManager($request->user());
        abort_unless($anomalySignal->store_id !== null, 422, 'A store-linked anomaly is required to dispatch a field verification visit.');

        $data = $request->validate([
            'field_officer_id' => ['required', Rule::exists('users', 'id')->where(fn ($q) => $q->where('role', 'field_officer')->where('is_active', true))],
            'reason' => ['required', 'string', 'max:2000'],
        ]);
        $officer = User::findOrFail($data['field_officer_id']);

        $result = DB::transaction(function () use ($request, $anomalySignal, $officer, $data, $audit, $notifications) {
            $store = Store::whereKey($anomalySignal->store_id)->lockForUpdate()->firstOrFail();
            abort_unless($store->is_active, 422, 'An active establishment is required.');
            $signal = AnomalySignal::query()->lockForUpdate()->findOrFail($anomalySignal->id);

            $verification = FieldVerificationRequest::create([
                'consumer_report_id' => $signal->consumer_report_id,
                'source_type' => 'anomaly_directive',
                'store_id' => $store->id,
                'requested_by' => $request->user()->id,
                'claimed_by' => $officer->id,
                'status' => 'claimed',
                'reason' => $data['reason'],
                'context_json' => [
                    'anomaly_signal_id' => $signal->id,
                    'risk_score' => $signal->risk_score,
                    'severity' => $signal->severity,
                    'signals' => $signal->signal_types_json,
                ],
                'requested_at' => now(),
                'claimed_at' => now(),
            ]);

            $signal->update([
                'triage_status' => AnomalySignal::STATUS_VERIFICATION_DISPATCHED,
                'triage_outcome' => 'verification_sent',
                'triage_notes' => $data['reason'],
                'triaged_by' => $request->user()->id,
                'triaged_at' => now(),
                'linked_verification_request_id' => $verification->id,
            ]);

            $audit->recordOrFail($request, 'anomaly.verification_dispatched', $signal, [
                'store_id' => $store->id,
                'field_officer_id' => $officer->id,
                'verification_request_id' => $verification->id,
                'risk_score' => $signal->risk_score,
            ]);

            $notifications->send($officer, 'verification_assigned', [
                'verification_request_id' => $verification->id,
                'store_id' => $store->id,
                'store_name' => $store->store_name,
            ]);

            return [$signal->fresh(['store:id,store_name,address', 'triager:id,name', 'verificationRequest:id,status,claimed_by']), $verification];
        });

        return response()->json([
            'data' => $result[0],
            'verification_request' => $result[1],
        ], 201);
    }

    public function escalateLegal(Request $request, AnomalySignal $anomalySignal, AdminAuthorizationService $auth, AuditTrailService $audit)
    {
        $auth->requireManager($request->user());
        $data = $request->validate([
            'notes' => ['nullable', 'string', 'max:2000'],
        ]);

        $updated = DB::transaction(function () use ($request, $anomalySignal, $data, $audit) {
            if ($anomalySignal->store_id) {
                Store::whereKey($anomalySignal->store_id)->lockForUpdate()->first();
            }
            $signal = AnomalySignal::query()->lockForUpdate()->findOrFail($anomalySignal->id);
            $signal->update([
                'triage_status' => AnomalySignal::STATUS_ESCALATED_LEGAL,
                'triage_outcome' => 'confirmed_action',
                'triage_notes' => $data['notes'] ?? $signal->triage_notes,
                'triaged_by' => $request->user()->id,
                'triaged_at' => now(),
            ]);

            $audit->recordOrFail($request, 'anomaly.escalated', $signal, [
                'store_id' => $signal->store_id,
                'monitoring_record_id' => $signal->monitoring_record_id,
                'consumer_report_id' => $signal->consumer_report_id,
                'risk_score' => $signal->risk_score,
            ]);

            return $signal->fresh(['store:id,store_name,address', 'triager:id,name']);
        });

        return response()->json(['data' => $updated]);
    }

    private function buildSummary(): array
    {
        $active = AnomalySignal::query()
            ->with('store:id,store_name,address')
            ->whereIn('triage_status', AnomalySignal::ACTIVE_TRIAGE_STATUSES)
            ->get();

        $triaged = AnomalySignal::query()
            ->whereIn('triage_status', [
                AnomalySignal::STATUS_VERIFICATION_DISPATCHED,
                AnomalySignal::STATUS_ESCALATED_LEGAL,
                AnomalySignal::STATUS_DISMISSED,
            ])
            ->get(['triage_status', 'detected_at', 'triaged_at']);

        $totalTriaged = $triaged->count();
        $actioned = $triaged->whereIn('triage_status', [
            AnomalySignal::STATUS_VERIFICATION_DISPATCHED,
            AnomalySignal::STATUS_ESCALATED_LEGAL,
        ])->count();
        $dismissed = $triaged->where('triage_status', AnomalySignal::STATUS_DISMISSED)->count();

        $triageMinutes = $triaged
            ->filter(fn ($row) => $row->detected_at && $row->triaged_at)
            ->map(fn ($row) => max(0, $row->detected_at->diffInMinutes($row->triaged_at)));
        $avgTriageHours = $triageMinutes->isNotEmpty()
            ? round(($triageMinutes->avg() / 60.0), 1)
            : null;

        $topStores = $active
            ->filter(fn ($row) => $row->store_id !== null && $row->store !== null)
            ->groupBy('store_id')
            ->map(function ($rows) {
                $store = $rows->first()->store;

                return [
                    'store_id' => (int) $store->id,
                    'store_name' => (string) $store->store_name,
                    'open_signals' => $rows->count(),
                    'max_risk_score' => (int) $rows->max('risk_score'),
                    'highest_severity' => $rows->sortByDesc('risk_score')->first()->severity,
                ];
            })
            ->sortByDesc('max_risk_score')
            ->values()
            ->take(5)
            ->all();

        $lastScan = AnomalyScanRun::query()->latest('id')->first();

        return [
            'active_count' => $active->count(),
            'priority_count' => $active->whereIn('severity', ['critical', 'high'])->count(),
            'unique_issue_count' => $active->map(fn (AnomalySignal $row) => $this->issueGroupKey($row))->unique()->count(),
            'open_count' => $active->whereIn('triage_status', [AnomalySignal::STATUS_OPEN, AnomalySignal::STATUS_UNDER_REVIEW])->count(),
            'critical_count' => $active->where('severity', 'critical')->count(),
            'high_count' => $active->where('severity', 'high')->count(),
            'corroborated_count' => $active->filter(function ($row) {
                $types = $row->signal_types_json ?? [];

                return in_array(AnomalyScoringPolicy::CODE_CROSS_SOURCE_CORROBORATED, $types, true)
                    || in_array(AnomalyScoringPolicy::CODE_SHELF_VS_POS_DIVERGENCE, $types, true);
            })->count(),
            'cluster_count' => $active->where('source_channel', 'spatial_cluster')->count(),
            'precision_metrics' => [
                'total_triaged' => $totalTriaged,
                'confirmed_or_actioned' => $actioned,
                'dismissed_false_positives' => $dismissed,
                'actionable_precision_percent' => $totalTriaged > 0 ? round(($actioned / $totalTriaged) * 100.0, 1) : null,
                'avg_triage_hours' => $avgTriageHours,
            ],
            'top_stores' => $topStores,
            'last_scan' => $lastScan,
        ];
    }

    private function issueGroupKey(AnomalySignal $row): string
    {
        if ($row->source_channel === 'spatial_cluster') {
            return (string) $row->dedup_key;
        }

        return ($row->store_id ?? 0).'|'.($row->commodity_key ?: $row->dedup_key);
    }
}
