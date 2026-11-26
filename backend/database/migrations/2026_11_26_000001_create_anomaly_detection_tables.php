<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('anomaly_scan_runs')) {
            Schema::create('anomaly_scan_runs', function (Blueprint $table) {
                $table->id();
                $table->foreignId('triggered_by')->nullable()->constrained('users')->nullOnDelete();
                $table->string('trigger_source')->default('manual')->index(); // manual | field_sync | consumer_assess
                $table->unsignedInteger('scanned_field_items')->default(0);
                $table->unsignedInteger('scanned_consumer_items')->default(0);
                $table->unsignedInteger('signals_created')->default(0);
                $table->unsignedInteger('signals_updated')->default(0);
                $table->unsignedInteger('clusters_detected')->default(0);
                $table->unsignedInteger('duration_ms')->default(0);
                $table->timestamps();
            });
        }

        if (! Schema::hasTable('anomaly_signals')) {
            Schema::create('anomaly_signals', function (Blueprint $table) {
                $table->id();
                $table->string('dedup_key')->unique();
                $table->foreignId('store_id')->nullable()->constrained('stores')->nullOnDelete();
                $table->foreignId('srp_id')->nullable()->constrained('srp_bulletins')->nullOnDelete();
                $table->foreignId('monitoring_record_id')->nullable()->constrained('monitoring_records')->nullOnDelete();
                $table->foreignId('consumer_report_id')->nullable()->constrained('consumer_reports')->nullOnDelete();
                $table->string('commodity_key')->nullable()->index();
                $table->string('commodity_name')->nullable();
                $table->string('unit')->nullable();
                $table->string('source_channel')->index(); // field_monitoring | consumer_receipt | cross_source | spatial_cluster | telemetry
                $table->string('source_type')->nullable(); // monitoring_record_item | consumer_report_item | monitoring_record | spatial_cluster
                $table->unsignedBigInteger('source_id')->nullable();
                $table->timestamp('observed_at')->index();
                $table->decimal('observed_price', 10, 2)->nullable();
                $table->decimal('reference_price', 10, 2)->nullable();
                $table->string('reference_type')->nullable(); // standard_srp | emergency_ceiling
                $table->decimal('historical_anchor_price', 10, 2)->nullable();
                $table->decimal('peer_median_price', 10, 2)->nullable();
                $table->decimal('modified_z_score', 8, 3)->nullable();
                $table->decimal('cumulative_30d_change_percent', 8, 2)->nullable();
                $table->unsignedSmallInteger('risk_score')->default(0)->index();
                $table->string('severity')->default('low')->index(); // critical | high | medium | low
                $table->json('signal_types_json');
                $table->json('evidence_breakdown_json');
                $table->text('summary_reason');
                $table->string('triage_status')->default('open')->index(); // open | under_review | verification_dispatched | escalated_legal | dismissed
                $table->string('triage_outcome')->nullable();
                $table->text('triage_notes')->nullable();
                $table->foreignId('triaged_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('triaged_at')->nullable();
                $table->foreignId('linked_verification_request_id')->nullable()->constrained('field_verification_requests')->nullOnDelete();
                $table->foreignId('linked_legal_notice_id')->nullable()->constrained('legal_notices')->nullOnDelete();
                $table->timestamp('detected_at')->index();
                $table->timestamps();

                $table->index(['triage_status', 'risk_score']);
                $table->index(['store_id', 'triage_status']);
                $table->index(['source_type', 'source_id']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('anomaly_signals');
        Schema::dropIfExists('anomaly_scan_runs');
    }
};
