<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AnomalySignal extends Model
{
    public const STATUS_OPEN = 'open';
    public const STATUS_UNDER_REVIEW = 'under_review';
    public const STATUS_VERIFICATION_DISPATCHED = 'verification_dispatched';
    public const STATUS_ESCALATED_LEGAL = 'escalated_legal';
    public const STATUS_DISMISSED = 'dismissed';

    public const ACTIVE_TRIAGE_STATUSES = [
        self::STATUS_OPEN,
        self::STATUS_UNDER_REVIEW,
        self::STATUS_VERIFICATION_DISPATCHED,
    ];

    protected $fillable = [
        'dedup_key',
        'store_id',
        'srp_id',
        'monitoring_record_id',
        'consumer_report_id',
        'commodity_key',
        'commodity_name',
        'unit',
        'source_channel',
        'source_type',
        'source_id',
        'observed_at',
        'observed_price',
        'reference_price',
        'reference_type',
        'historical_anchor_price',
        'peer_median_price',
        'modified_z_score',
        'cumulative_30d_change_percent',
        'risk_score',
        'severity',
        'signal_types_json',
        'evidence_breakdown_json',
        'summary_reason',
        'triage_status',
        'triage_outcome',
        'triage_notes',
        'triaged_by',
        'triaged_at',
        'linked_verification_request_id',
        'linked_legal_notice_id',
        'detected_at',
    ];

    protected $casts = [
        'observed_at' => 'datetime',
        'observed_price' => 'float',
        'reference_price' => 'float',
        'historical_anchor_price' => 'float',
        'peer_median_price' => 'float',
        'modified_z_score' => 'float',
        'cumulative_30d_change_percent' => 'float',
        'risk_score' => 'integer',
        'signal_types_json' => 'array',
        'evidence_breakdown_json' => 'array',
        'triaged_at' => 'datetime',
        'detected_at' => 'datetime',
    ];

    public function store(): BelongsTo
    {
        return $this->belongsTo(Store::class);
    }

    public function bulletin(): BelongsTo
    {
        return $this->belongsTo(SrpBulletin::class, 'srp_id');
    }

    public function monitoringRecord(): BelongsTo
    {
        return $this->belongsTo(MonitoringRecord::class, 'monitoring_record_id');
    }

    public function consumerReport(): BelongsTo
    {
        return $this->belongsTo(ConsumerReport::class, 'consumer_report_id');
    }

    public function triager(): BelongsTo
    {
        return $this->belongsTo(User::class, 'triaged_by');
    }

    public function verificationRequest(): BelongsTo
    {
        return $this->belongsTo(FieldVerificationRequest::class, 'linked_verification_request_id');
    }

    public function legalNotice(): BelongsTo
    {
        return $this->belongsTo(LegalNotice::class, 'linked_legal_notice_id');
    }
}
