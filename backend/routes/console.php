<?php

use App\Jobs\CleanAbandonedScansJob;
use App\Jobs\PurgeAbandonedReceiptCaptures;
use App\Services\Anomaly\AnomalyDetectionEngine;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;
use Illuminate\Support\Facades\Schema;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::job(new CleanAbandonedScansJob)->hourly();
Schedule::job(new PurgeAbandonedReceiptCaptures((int) config('services.receipt_capture.abandoned_retention_hours', 24)))->hourly();
Schedule::command('db:keepalive --source=schedule')->dailyAt('02:00')->withoutOverlapping();
Schedule::call(function (): void {
    if (! Schema::hasTable('anomaly_signals')) {
        return;
    }
    try {
        app(AnomalyDetectionEngine::class)->scanAll(null, 'scheduled', 60);
    } catch (\Throwable $exception) {
        report($exception);
    }
})->name('anomaly-detection-hourly-scan')->hourly()->withoutOverlapping();
