<?php

namespace Tests\Feature;

use App\Models\AnomalySignal;
use App\Models\AuditEvent;
use App\Models\ConsumerReport;
use App\Models\ConsumerReportItem;
use App\Models\FieldVerificationRequest;
use App\Models\MonitoringRecord;
use App\Models\MonitoringRecordItem;
use App\Models\SrpBulletin;
use App\Models\Store;
use App\Models\TemporalInspection;
use App\Models\User;
use App\Services\Anomaly\AnomalyDetectionEngine;
use App\Services\Anomaly\AnomalyScoringPolicy;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AnomalyDetectionWorkflowTest extends TestCase
{
    use RefreshDatabase;

    private User $evaluator;

    private User $officer;

    private int $uuidCounter = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(CarbonImmutable::parse('2026-11-26 10:00', 'Asia/Manila'));
        $this->evaluator = User::create([
            'name' => 'DTI Evaluator',
            'email' => 'evaluator@dti.test',
            'password' => 'secret-password',
            'role' => 'dti_evaluator',
            'is_active' => true,
        ]);
        $this->officer = User::create([
            'name' => 'Field Officer',
            'email' => 'officer@dti.test',
            'password' => 'secret-password',
            'role' => 'field_officer',
            'is_active' => true,
        ]);
    }

    private function createStore(string $name, float $lat = 10.7424, float $lng = 121.9406): Store
    {
        return Store::create([
            'dti_sec_number' => 'SEC-'.++$this->uuidCounter,
            'store_name' => $name,
            'owner_name' => 'Proprietor',
            'latitude' => $lat,
            'longitude' => $lng,
            'address' => 'San Jose de Buenavista, Antique',
            'is_active' => true,
            'is_verified' => true,
            'is_public' => true,
        ]);
    }

    private function recordFieldVisit(
        Store $store,
        SrpBulletin $bulletin,
        CarbonImmutable $atManila,
        float $recordedPrice,
        ?float $previousPrice = null,
        bool $isFlagged = false,
        ?float $refValue = 25.00,
        ?float $visitLat = null,
        ?float $visitLng = null
    ): MonitoringRecord {
        $at = $atManila->utc();
        $record = MonitoringRecord::create([
            'client_uuid' => sprintf('50000000-0000-4000-8000-%012d', ++$this->uuidCounter),
            'officer_user_id' => $this->officer->id,
            'store_id' => $store->id,
            'status' => 'accepted',
            'started_at' => $at->subMinutes(20),
            'finalized_at' => $at,
            'received_at' => $at,
            'latitude' => $visitLat ?? (float) $store->latitude,
            'longitude' => $visitLng ?? (float) $store->longitude,
            'location_accuracy_meters' => 10,
            'location_captured_at' => $at,
            'representative_name' => 'Rep',
            'protocol_mode' => 'standard',
            'officer_signature_disk' => 'local',
            'officer_signature_path' => 'officer.sig',
            'officer_signature_sha256' => str_repeat('a', 64),
            'representative_signature_disk' => 'local',
            'representative_signature_path' => 'rep.sig',
            'representative_signature_sha256' => str_repeat('b', 64),
            'sync_source' => 'online',
        ]);

        $item = MonitoringRecordItem::create([
            'monitoring_record_id' => $record->id,
            'srp_id' => $bulletin->id,
            'recorded_price' => $recordedPrice,
            'baseline_price' => (float) $bulletin->baseline_price,
            'previous_price' => $previousPrice,
            'variance_percent' => $refValue ? round((($recordedPrice - $refValue) / $refValue) * 100, 2) : null,
            'is_anomaly' => $isFlagged,
            'reference_status' => $refValue !== null ? 'available' : 'unavailable',
            'reference_type' => $refValue !== null ? 'standard_srp' : null,
            'reference_value' => $refValue,
            'reference_effective_date' => $bulletin->effective_date?->toDateString(),
        ]);

        TemporalInspection::create([
            'store_id' => $store->id,
            'srp_id' => $bulletin->id,
            'recorded_price' => $recordedPrice,
            'is_flagged' => $isFlagged,
            'inspection_timestamp' => $at,
            'sync_timestamp' => $at,
            'officer_signature' => 'officer.sig',
            'vendor_signature' => 'rep.sig',
            'validation_status' => 'verified',
            'validated_at' => $at,
            'monitoring_record_id' => $record->id,
            'monitoring_record_item_id' => $item->id,
            'officer_user_id' => $this->officer->id,
        ]);

        return $record;
    }

    public function test_detects_creeping_30d_velocity_and_peer_mad_outliers_without_srp(): void
    {
        // Commodity has no published SRP baseline (baseline_price = 0)
        $rice = SrpBulletin::create([
            'commodity_name' => 'Local Special Rice',
            'commodity_key' => 'local-special-rice-1kg',
            'unit' => '1kg',
            'baseline_price' => 0,
            'effective_date' => '2026-01-01',
            'is_active' => true,
        ]);

        // Store A increases price by ~6.5% weekly across 3 weeks: 45 -> 47.90 -> 51.00 -> 54.30 (+20.7% in 21 days, never >10% week-over-week!)
        $creepingStore = $this->createStore('Creeping Store');
        $this->recordFieldVisit($creepingStore, $rice, CarbonImmutable::parse('2026-11-01 09:00', 'Asia/Manila'), 45.00, null, false, null);
        $this->recordFieldVisit($creepingStore, $rice, CarbonImmutable::parse('2026-11-08 09:00', 'Asia/Manila'), 47.90, 45.00, false, null);
        $this->recordFieldVisit($creepingStore, $rice, CarbonImmutable::parse('2026-11-15 09:00', 'Asia/Manila'), 51.00, 47.90, false, null);
        $latestRecord = $this->recordFieldVisit($creepingStore, $rice, CarbonImmutable::parse('2026-11-22 09:00', 'Asia/Manila'), 54.30, 51.00, false, null);
        $latestItem = $latestRecord->items->first();

        // 4 Municipal peers sit calmly around 45.00–45.50
        foreach ([45.00, 45.25, 45.50, 45.00] as $idx => $peerPrice) {
            $peer = $this->createStore('Peer Store '.$idx);
            $this->recordFieldVisit($peer, $rice, CarbonImmutable::parse('2026-11-21 10:00', 'Asia/Manila'), $peerPrice, null, false, null);
        }

        Sanctum::actingAs($this->evaluator, ['dti-admin']);
        $scanResponse = $this->postJson('/api/admin/anomalies/scan')->assertOk();
        $this->assertGreaterThan(0, $scanResponse->json('data.signals_created'));

        $signal = AnomalySignal::where('dedup_key', "field_item:{$latestItem->id}")->first();
        $this->assertNotNull($signal);
        $this->assertContains(AnomalyScoringPolicy::CODE_CREEPING_30D_VELOCITY, $signal->signal_types_json);
        $this->assertContains(AnomalyScoringPolicy::CODE_PEER_MAD_OUTLIER, $signal->signal_types_json);
        $this->assertGreaterThan(2.5, $signal->modified_z_score);
        $this->assertGreaterThan(15.0, $signal->cumulative_30d_change_percent);
        $this->assertEquals(45.00, $signal->historical_anchor_price);
        $this->assertContains($signal->severity, ['medium', 'high', 'critical']);
    }

    public function test_detects_shelf_vs_pos_divergence_spatial_cluster_and_gps_drift(): void
    {
        $sardines = SrpBulletin::create([
            'commodity_name' => '555 Sardines',
            'commodity_key' => '555-sardines-155g',
            'unit' => '155g',
            'baseline_price' => 25.00,
            'effective_date' => '2026-01-01',
            'is_active' => true,
        ]);

        // Two stores ~300 meters apart in San Jose
        $storeA = $this->createStore('Market Store A', 10.7424, 121.9406);
        $storeB = $this->createStore('Market Store B', 10.7448, 121.9406);

        // Store A had a compliant field inspection at 24.50, PLUS GPS pin drift (~350m away!)
        $this->recordFieldVisit(
            $storeA,
            $sardines,
            CarbonImmutable::parse('2026-11-20 09:00', 'Asia/Manila'),
            24.50,
            null,
            false,
            25.00,
            10.7458,
            121.9406
        );
        // Store B had an overpriced field inspection at 29.00
        $this->recordFieldVisit($storeB, $sardines, CarbonImmutable::parse('2026-11-21 09:00', 'Asia/Manila'), 29.00, null, true, 25.00);

        // Consumer receipt at Store A reveals POS price 28.50 (above SRP & +16% higher than compliant shelf check!)
        $report = ConsumerReport::create([
            'report_reference' => 'RPT-ANOM-1',
            'tracking_token_hash' => hash('sha256', 'tok-1'),
            'submission_uuid' => 'sub-anom-1',
            'store_id' => $storeA->id,
            'status' => 'Submitted',
            'submitted_at' => CarbonImmutable::parse('2026-11-22 14:00', 'Asia/Manila')->utc(),
            'raw_ocr_json' => ['transaction_date' => '2026-11-22'],
        ]);
        $reportItem = ConsumerReportItem::create([
            'consumer_report_id' => $report->id,
            'sequence' => 1,
            'item_name' => '555 SARDINES',
            'quantity' => 1,
            'observed_price' => 28.50,
            'unit_price' => 28.50,
            'srp_id' => $sardines->id,
            'srp_match_json' => ['auto_matched' => true],
        ]);

        app(AnomalyDetectionEngine::class)->scanAll($this->evaluator, 'manual');

        $consumerSignal = AnomalySignal::where('dedup_key', "consumer_item:{$reportItem->id}")->first();
        $this->assertNotNull($consumerSignal);
        $this->assertContains(AnomalyScoringPolicy::CODE_SRP_BREACH, $consumerSignal->signal_types_json);
        $this->assertContains(AnomalyScoringPolicy::CODE_SHELF_VS_POS_DIVERGENCE, $consumerSignal->signal_types_json);
        $this->assertContains(AnomalyScoringPolicy::CODE_SPATIAL_CLUSTER_SURGE, $consumerSignal->signal_types_json);

        // Spatial cluster signal + GIS monitoring payload check
        $cluster = AnomalySignal::where('source_channel', 'spatial_cluster')->first();
        $this->assertNotNull($cluster);
        $this->assertEqualsCanonicalizing([$storeA->id, $storeB->id], $cluster->evidence_breakdown_json['member_store_ids']);

        // GPS Drift telemetry signal check
        $gpsSignal = AnomalySignal::where('source_channel', 'telemetry')->first();
        $this->assertNotNull($gpsSignal);
        $this->assertContains(AnomalyScoringPolicy::CODE_TELEMETRY_GPS_DRIFT, $gpsSignal->signal_types_json);

        Sanctum::actingAs($this->evaluator, ['dti-admin']);
        $gis = $this->getJson('/api/admin/gis/monitoring')->assertOk()->json('data');
        $this->assertNotEmpty($gis['anomaly_clusters']);
        $gisStoreA = collect($gis['stores'])->firstWhere('id', $storeA->id);
        $this->assertGreaterThan(0, $gisStoreA['anomaly_summary']['open_count']);
        $this->assertTrue($gisStoreA['anomaly_summary']['in_spatial_cluster']);
    }

    public function test_triage_dismissal_is_preserved_across_scans_and_supports_verification_dispatch(): void
    {
        $sugar = SrpBulletin::create([
            'commodity_name' => 'Refined Sugar',
            'commodity_key' => 'refined-sugar-1kg',
            'unit' => '1kg',
            'baseline_price' => 70.00,
            'effective_date' => '2026-01-01',
            'is_active' => true,
        ]);
        $store = $this->createStore('Alpha Trading');
        $record = $this->recordFieldVisit($store, $sugar, CarbonImmutable::parse('2026-11-24 10:00', 'Asia/Manila'), 82.00, null, true, 70.00);
        $item = $record->items->first();

        Sanctum::actingAs($this->evaluator, ['dti-admin']);
        $this->postJson('/api/admin/anomalies/scan')->assertOk();
        $signal = AnomalySignal::where('dedup_key', "field_item:{$item->id}")->firstOrFail();

        // Dispatch verification to active field officer
        $this->postJson("/api/admin/anomalies/{$signal->id}/dispatch-verification", [
            'field_officer_id' => $this->officer->id,
            'reason' => 'Confirm posted shelf price against SRP.',
        ])->assertCreated();

        $signal->refresh();
        $this->assertSame(AnomalySignal::STATUS_VERIFICATION_DISPATCHED, $signal->triage_status);
        $this->assertNotNull($signal->linked_verification_request_id);
        $this->assertDatabaseHas('field_verification_requests', [
            'id' => $signal->linked_verification_request_id,
            'source_type' => 'anomaly_directive',
            'claimed_by' => $this->officer->id,
        ]);

        // Dismiss a separate signal and re-scan -> must stay dismissed
        $store2 = $this->createStore('Beta Mart');
        $record2 = $this->recordFieldVisit($store2, $sugar, CarbonImmutable::parse('2026-11-25 10:00', 'Asia/Manila'), 75.00, null, true, 70.00);
        $this->postJson('/api/admin/anomalies/scan')->assertOk();
        $signal2 = AnomalySignal::where('dedup_key', 'field_item:'.$record2->items->first()->id)->firstOrFail();

        $this->postJson("/api/admin/anomalies/{$signal2->id}/triage", [
            'action' => 'dismiss',
            'triage_outcome' => 'packaging_unit_mismatch',
            'notes' => 'Pack weighed 1.1kg imported variety.',
        ])->assertOk();

        // Re-scan must not undo dismissal when risk score did not jump +10
        $this->postJson('/api/admin/anomalies/scan')->assertOk();
        $this->assertSame(AnomalySignal::STATUS_DISMISSED, $signal2->fresh()->triage_status);

        // Verify ISO 25010 precision metrics in summary & audit log
        $list = $this->getJson('/api/admin/anomalies?triage_status=all')->assertOk();
        $precision = $list->json('summary.precision_metrics');
        $this->assertSame(2, $precision['total_triaged']);
        $this->assertSame(1, $precision['confirmed_or_actioned']);
        $this->assertSame(1, $precision['dismissed_false_positives']);
        $this->assertEquals(50.0, $precision['actionable_precision_percent']);
        $this->assertTrue(AuditEvent::where('action', 'anomaly.dismissed')->exists());
        $this->assertTrue(AuditEvent::where('action', 'anomaly.verification_dispatched')->exists());

        // Detail endpoint includes store price series and peer distribution
        $this->getJson("/api/admin/anomalies/{$signal->id}")
            ->assertOk()
            ->assertJsonStructure(['data' => ['signal', 'store_price_series', 'ewma_band', 'peer_distribution', 'related_signals']]);

        // Field officer role must remain blocked
        Sanctum::actingAs($this->officer, ['field-monitoring']);
        $this->getJson('/api/admin/anomalies')->assertForbidden();
    }

    public function test_index_supports_priority_severity_and_latest_item_deduplication_filters(): void
    {
        $rice = SrpBulletin::create([
            'commodity_name' => 'Regular Rice',
            'commodity_key' => 'regular-rice-1kg',
            'unit' => '1kg',
            'baseline_price' => 45.00,
            'effective_date' => '2026-01-01',
            'is_active' => true,
        ]);
        $store = $this->createStore('Central Store');

        // Clean anchor + two breaches on the same store+commodity (High & Critical) plus one Low GPS drift
        $this->recordFieldVisit($store, $rice, CarbonImmutable::parse('2026-11-01 09:00', 'Asia/Manila'), 45.00, null, false, 45.00);
        $rec1 = $this->recordFieldVisit($store, $rice, CarbonImmutable::parse('2026-11-10 09:00', 'Asia/Manila'), 56.00, 45.00, true, 45.00);
        $rec2 = $this->recordFieldVisit($store, $rice, CarbonImmutable::parse('2026-11-24 09:00', 'Asia/Manila'), 68.00, 56.00, true, 45.00);
        // Off-pin visit triggers low GPS drift telemetry
        $this->recordFieldVisit($store, $rice, CarbonImmutable::parse('2026-11-25 09:00', 'Asia/Manila'), 45.00, null, false, 45.00, 10.748, 121.945);

        Sanctum::actingAs($this->evaluator, ['dti-admin']);
        $this->postJson('/api/admin/anomalies/scan')->assertOk();

        // Full active queue includes low telemetry signal + both weekly breaches
        $allActive = $this->getJson('/api/admin/anomalies?triage_status=active')->assertOk();
        $this->assertSame(3, $allActive->json('data.total'));

        // Priority + latest_item keeps only the newest high/critical breach for Central Store + Regular Rice
        $filtered = $this->getJson('/api/admin/anomalies?triage_status=active&severity=priority&deduplicate=latest_item')->assertOk();
        $this->assertSame(1, $filtered->json('data.total'));
        $this->assertSame($rec2->id, $filtered->json('data.data.0.monitoring_record_id'));
        $this->assertSame(2, $filtered->json('summary.priority_count'));
        $this->assertSame(2, $filtered->json('summary.unique_issue_count'));
    }
}
