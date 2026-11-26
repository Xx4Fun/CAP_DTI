<?php

namespace Tests\Unit;

use App\Services\Anomaly\AnomalyScoringPolicy;
use App\Services\Anomaly\StatisticalMath;
use PHPUnit\Framework\TestCase;

class StatisticalMathTest extends TestCase
{
    public function test_modified_z_score_detects_high_peer_outliers_while_ignoring_discounts(): void
    {
        $peers = [24.0, 24.5, 25.0, 24.25, 24.75];

        $highOutlier = StatisticalMath::modifiedZScore(31.0, $peers, 2.5);
        $this->assertTrue($highOutlier['available']);
        $this->assertTrue($highOutlier['is_high_outlier']);
        $this->assertGreaterThan(2.5, $highOutlier['z_score']);
        $this->assertSame('mad', $highOutlier['method']);

        // Bargain store below market median should never trigger an overpricing outlier.
        $lowDiscount = StatisticalMath::modifiedZScore(15.0, $peers, 2.5);
        $this->assertTrue($lowDiscount['available']);
        $this->assertFalse($lowDiscount['is_high_outlier']);
    }

    public function test_modified_z_score_handles_zero_mad_with_mean_ad_and_unanimous_breakaway(): void
    {
        // Majority of peers exact at 25.00 -> MAD = 0, MeanAD > 0
        $zeroMadPeers = [25.0, 25.0, 25.0, 25.25, 24.75];
        $res = StatisticalMath::modifiedZScore(29.0, $zeroMadPeers, 2.5);
        $this->assertTrue($res['available']);
        $this->assertSame('mean_ad_fallback', $res['method']);
        $this->assertTrue($res['is_high_outlier']);

        // Unanimous peers identical at 25.00
        $identicalPeers = [25.0, 25.0, 25.0, 25.0];
        $breakaway = StatisticalMath::modifiedZScore(28.0, $identicalPeers, 2.5);
        $this->assertSame('unanimous_peer_breakaway', $breakaway['method']);
        $this->assertTrue($breakaway['is_high_outlier']);
    }

    public function test_ewma_control_limits_flag_sudden_volatility_break(): void
    {
        $stableHistory = [48.0, 48.2, 47.9, 48.1, 48.0];
        $limits = StatisticalMath::ewmaControlLimits($stableHistory, 0.35, 2.0);

        $this->assertTrue($limits['available']);
        $this->assertSame(5, $limits['sample_size']);
        $this->assertGreaterThan(48.0, $limits['upper_control_limit']);
        $this->assertLessThan(52.0, $limits['upper_control_limit']);
    }

    public function test_haversine_distance_calculates_san_jose_proximity_accurately(): void
    {
        // Same point
        $this->assertEqualsWithDelta(0.0, StatisticalMath::haversineMeters(10.7424, 121.9406, 10.7424, 121.9406), 0.1);

        // ~0.0045 degrees latitude ≈ ~500m
        $dist = StatisticalMath::haversineMeters(10.7424, 121.9406, 10.7469, 121.9406);
        $this->assertGreaterThan(450, $dist);
        $this->assertLessThan(550, $dist);
    }

    public function test_anomaly_scoring_policy_assigns_weighted_scores_and_severity_tiers(): void
    {
        $low = AnomalyScoringPolicy::score([AnomalyScoringPolicy::CODE_EWMA_VOLATILITY_BREAK]);
        $this->assertSame('low', $low['severity']);
        $this->assertSame(15, $low['risk_score']);

        $critical = AnomalyScoringPolicy::score([
            AnomalyScoringPolicy::CODE_SRP_BREACH,
            AnomalyScoringPolicy::CODE_CREEPING_30D_VELOCITY,
            AnomalyScoringPolicy::CODE_CROSS_SOURCE_CORROBORATED,
        ], [
            'reference_variance_percent' => 14.0,
            'cumulative_30d_change_percent' => 18.0,
        ]);

        $this->assertSame('critical', $critical['severity']);
        $this->assertGreaterThanOrEqual(75, $critical['risk_score']);
        $this->assertCount(3, $critical['components']);
    }
}
