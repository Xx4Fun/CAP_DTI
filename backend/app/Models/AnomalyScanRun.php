<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AnomalyScanRun extends Model
{
    protected $fillable = [
        'triggered_by',
        'trigger_source',
        'scanned_field_items',
        'scanned_consumer_items',
        'signals_created',
        'signals_updated',
        'clusters_detected',
        'duration_ms',
    ];

    protected $casts = [
        'scanned_field_items' => 'integer',
        'scanned_consumer_items' => 'integer',
        'signals_created' => 'integer',
        'signals_updated' => 'integer',
        'clusters_detected' => 'integer',
        'duration_ms' => 'integer',
    ];

    public function triggerUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'triggered_by');
    }
}
