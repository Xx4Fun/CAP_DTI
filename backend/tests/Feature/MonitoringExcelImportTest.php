<?php

namespace Tests\Feature;

use App\Models\ItemAlias;
use App\Models\MonitoringRecord;
use App\Models\MonitoringRecordItem;
use App\Models\SrpBulletin;
use App\Models\Store;
use App\Models\TemporalInspection;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MonitoringExcelImportTest extends TestCase
{
    use RefreshDatabase;

    public function test_admin_can_fetch_monitoring_import_catalog(): void
    {
        $evaluator = User::create([
            'name' => 'DTI Evaluator',
            'email' => 'evaluator@dti.test',
            'password' => 'password',
            'role' => 'dti_evaluator',
        ]);
        $officer = User::create([
            'name' => 'Field Officer',
            'email' => 'officer@dti.test',
            'password' => 'password',
            'role' => 'field_officer',
        ]);

        $store = Store::create([
            'store_name' => 'Gaisano Grand Antique',
            'address' => 'San Jose de Buenavista',
            'latitude' => 10.7450,
            'longitude' => 121.9410,
            'is_active' => true,
        ]);

        $srp = SrpBulletin::create([
            'commodity_name' => 'Lucky Me! Instant Mami Beef na Beef (55g)',
            'unit' => '55g',
            'category' => 'Instant Noodles',
            'regulatory_classification' => 'BASIC_NECESSITY',
            'baseline_price' => 8.75,
            'is_active' => true,
            'effective_date' => '2026-01-01',
        ]);

        ItemAlias::create([
            'alias_name' => 'LUCKY ME BEEF 55G',
            'srp_bulletin_id' => $srp->id,
        ]);

        Sanctum::actingAs($evaluator, ['dti-admin']);

        $response = $this->getJson('/api/admin/monitoring-records-import/catalog');

        $response->assertOk()
            ->assertJsonPath('data.stores.0.store_name', 'Gaisano Grand Antique')
            ->assertJsonPath('data.commodities.0.id', $srp->id)
            ->assertJsonPath('data.commodities.0.baseline_price', 8.75)
            ->assertJsonPath('data.aliases.0.alias_name', 'LUCKY ME BEEF 55G')
            ->assertJsonPath('data.aliases.0.srp_bulletin_id', $srp->id);
    }

    public function test_import_creates_new_entities_learns_aliases_and_computes_srp_and_spike_anomalies(): void
    {
        $evaluator = User::create([
            'name' => 'DTI Evaluator',
            'email' => 'evaluator@dti.test',
            'password' => 'password',
            'role' => 'dti_evaluator',
        ]);
        $officer = User::create([
            'name' => 'Officer Maria',
            'email' => 'maria@dti.test',
            'password' => 'password',
            'role' => 'field_officer',
        ]);

        $store = Store::create([
            'store_name' => 'Gaisano Grand Antique',
            'address' => 'San Jose de Buenavista',
            'latitude' => 10.7450,
            'longitude' => 121.9410,
            'is_active' => true,
        ]);

        // Commodity with 0.00 baseline_price -> tests previous_price_spike (>10% jump between visits)
        $noSrpBulletin = SrpBulletin::create([
            'commodity_name' => '555 Sardines Tomato Sauce (155g)',
            'unit' => '155g',
            'category' => 'Canned Sardines in Tomato Sauce',
            'regulatory_classification' => 'BASIC_NECESSITY',
            'baseline_price' => 0.00,
            'is_active' => true,
            'effective_date' => '2026-01-01',
        ]);

        Sanctum::actingAs($evaluator, ['dti-admin']);

        $payload = [
            'duplicate_mode' => 'merge',
            'officer_user_id' => $officer->id,
            'new_stores' => [
                [
                    'temp_key' => 'new_store_1',
                    'store_name' => 'Robinsons Place Antique',
                    'address' => 'San Jose de Buenavista, Antique',
                ],
            ],
            'new_commodities' => [
                [
                    'temp_key' => 'new_comm_1',
                    'commodity_name' => 'Bear Brand Fortified Powdered Milk Drink',
                    'unit' => '135g',
                    'category' => 'Processed Milk',
                    'regulatory_classification' => 'BASIC_NECESSITY',
                    'baseline_price' => 50.00,
                ],
            ],
            'learned_aliases' => [
                [
                    'alias_name' => '555 SARDINES RED 155G',
                    'srp_id' => $noSrpBulletin->id,
                ],
            ],
            'visits' => [
                // Intentionally out-of-order to verify chronological sorting inside controller
                [
                    'store_id' => $store->id,
                    'monitoring_date' => '2026-10-08',
                    'items' => [
                        [
                            'srp_id' => $noSrpBulletin->id,
                            'recorded_price' => 23.00, // >10% jump over 20.00 from 2026-10-01
                        ],
                        [
                            'commodity_temp_key' => 'new_comm_1',
                            'recorded_price' => 54.00, // Exceeds 50.00 SRP -> standard_srp anomaly
                        ],
                    ],
                ],
                [
                    'store_id' => $store->id,
                    'monitoring_date' => '2026-10-01',
                    'items' => [
                        [
                            'srp_id' => $noSrpBulletin->id,
                            'recorded_price' => 20.00,
                        ],
                        [
                            'commodity_temp_key' => 'new_comm_1',
                            'recorded_price' => 50.00, // Within 50.00 SRP
                        ],
                    ],
                ],
                [
                    'store_temp_key' => 'new_store_1',
                    'monitoring_date' => '2026-10-08',
                    'items' => [
                        [
                            'commodity_temp_key' => 'new_comm_1',
                            'recorded_price' => 49.75,
                        ],
                    ],
                ],
            ],
        ];

        $response = $this->postJson('/api/admin/monitoring-records-import', $payload);

        $response->assertCreated()
            ->assertJsonPath('data.created_stores', 1)
            ->assertJsonPath('data.created_commodities', 1)
            ->assertJsonPath('data.learned_aliases', 1)
            ->assertJsonPath('data.created_visits', 3)
            ->assertJsonPath('data.total_items_recorded', 5)
            ->assertJsonPath('data.flagged_anomalies', 2);

        $this->assertDatabaseHas('stores', [
            'store_name' => 'Robinsons Place Antique',
        ]);

        $newCommodity = SrpBulletin::where('commodity_name', 'like', 'Bear Brand Fortified Powdered Milk Drink%')->first();
        $this->assertNotNull($newCommodity);

        $this->assertDatabaseHas('item_aliases', [
            'alias_name' => '555 SARDINES RED 155G',
            'srp_bulletin_id' => $noSrpBulletin->id,
        ]);

        // Verify 2026-10-08 visit at Gaisano Grand Antique has both anomalies flagged
        $oct8Record = MonitoringRecord::query()
            ->where('store_id', $store->id)
            ->whereDate('finalized_at', '2026-10-08')
            ->firstOrFail();

        $spikeItem = MonitoringRecordItem::query()
            ->where('monitoring_record_id', $oct8Record->id)
            ->where('srp_id', $noSrpBulletin->id)
            ->firstOrFail();

        $this->assertTrue($spikeItem->is_anomaly);
        $this->assertSame(MonitoringRecordItem::SPIKE_BASIS, $spikeItem->finding_basis);
        $this->assertEquals(20.00, (float) $spikeItem->previous_price);

        $srpAnomalyItem = MonitoringRecordItem::query()
            ->where('monitoring_record_id', $oct8Record->id)
            ->where('srp_id', $newCommodity->id)
            ->firstOrFail();

        $this->assertTrue($srpAnomalyItem->is_anomaly);
        $this->assertSame('standard_srp', $srpAnomalyItem->finding_basis);

        $this->assertEquals(5, TemporalInspection::count());
    }

    public function test_import_duplicate_mode_merge_versus_skip(): void
    {
        $evaluator = User::create([
            'name' => 'DTI Evaluator',
            'email' => 'evaluator@dti.test',
            'password' => 'password',
            'role' => 'dti_evaluator',
        ]);

        $store = Store::create([
            'store_name' => 'Unitop General Merchandise',
            'address' => 'San Jose de Buenavista',
            'latitude' => 10.7450,
            'longitude' => 121.9410,
            'is_active' => true,
        ]);

        $srp = SrpBulletin::create([
            'commodity_name' => 'Argentina Corned Beef (150g)',
            'unit' => '150g',
            'category' => 'Canned Meat',
            'regulatory_classification' => 'PRIME_COMMODITY',
            'baseline_price' => 38.00,
            'is_active' => true,
            'effective_date' => '2026-01-01',
        ]);

        Sanctum::actingAs($evaluator, ['dti-admin']);

        // Initial import
        $this->postJson('/api/admin/monitoring-records-import', [
            'duplicate_mode' => 'merge',
            'visits' => [
                [
                    'store_id' => $store->id,
                    'monitoring_date' => '2026-10-15',
                    'items' => [
                        ['srp_id' => $srp->id, 'recorded_price' => 37.50],
                    ],
                ],
            ],
        ])->assertCreated()
            ->assertJsonPath('data.created_visits', 1);

        // Re-import with skip mode -> should skip existing store+date
        $this->postJson('/api/admin/monitoring-records-import', [
            'duplicate_mode' => 'skip',
            'visits' => [
                [
                    'store_id' => $store->id,
                    'monitoring_date' => '2026-10-15',
                    'items' => [
                        ['srp_id' => $srp->id, 'recorded_price' => 42.00],
                    ],
                ],
            ],
        ])->assertCreated()
            ->assertJsonPath('data.skipped_visits', 1)
            ->assertJsonPath('data.merged_visits', 0);

        $itemAfterSkip = MonitoringRecordItem::firstOrFail();
        $this->assertEquals(37.50, (float) $itemAfterSkip->recorded_price);

        // Re-import with merge mode -> should update existing visit price to 42.00 and flag anomaly
        $this->postJson('/api/admin/monitoring-records-import', [
            'duplicate_mode' => 'merge',
            'visits' => [
                [
                    'store_id' => $store->id,
                    'monitoring_date' => '2026-10-15',
                    'items' => [
                        ['srp_id' => $srp->id, 'recorded_price' => 42.00],
                    ],
                ],
            ],
        ])->assertCreated()
            ->assertJsonPath('data.merged_visits', 1)
            ->assertJsonPath('data.flagged_anomalies', 1);

        $this->assertEquals(1, MonitoringRecord::count());
        $itemAfterMerge = MonitoringRecordItem::firstOrFail();
        $this->assertEquals(42.00, (float) $itemAfterMerge->recorded_price);
        $this->assertTrue($itemAfterMerge->is_anomaly);
    }
}
