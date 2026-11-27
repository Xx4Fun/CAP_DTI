<?php

namespace App\Services\Anomaly;

/**
 * Transparent weighted anomaly risk scoring policy aligned with R.A. 7581 (Philippine Price Act).
 */
final class AnomalyScoringPolicy
{
    public const CODE_EMERGENCY_CEILING_BREACH = 'EMERGENCY_CEILING_BREACH';
    public const CODE_SRP_BREACH = 'SRP_BREACH';
    public const CODE_PREVIOUS_VISIT_SPIKE = 'PREVIOUS_VISIT_SPIKE';
    public const CODE_CREEPING_30D_VELOCITY = 'CREEPING_30D_VELOCITY';
    public const CODE_EWMA_VOLATILITY_BREAK = 'EWMA_VOLATILITY_BREAK';
    public const CODE_PEER_MAD_OUTLIER = 'PEER_MAD_OUTLIER';
    public const CODE_CROSS_SOURCE_CORROBORATED = 'CROSS_SOURCE_CORROBORATED';
    public const CODE_SHELF_VS_POS_DIVERGENCE = 'SHELF_VS_POS_DIVERGENCE';
    public const CODE_CONSUMER_UNVERIFIED_STORE_SURGE = 'CONSUMER_UNVERIFIED_STORE_SURGE';
    public const CODE_SPATIAL_CLUSTER_SURGE = 'SPATIAL_CLUSTER_SURGE';
    public const CODE_SYSTEMIC_BASKET_BREADTH = 'SYSTEMIC_BASKET_BREADTH';
    public const CODE_TELEMETRY_GPS_DRIFT = 'TELEMETRY_GPS_DRIFT';

    public const DEFAULT_VELOCITY_THRESHOLD_PERCENT = 10.0;
    public const MODIFIED_Z_THRESHOLD = 2.5;
    public const MODIFIED_Z_SEVERE = 3.5;
    public const CLUSTER_RADIUS_METERS = 1000.0;
    public const CORROBORATION_WINDOW_DAYS = 14;
    public const PEER_WINDOW_DAYS = 28;
    public const CREEP_WINDOW_DAYS = 30;
    public const GPS_DRIFT_METERS = 150.0;
    public const BASKET_BREADTH_RATIO = 0.30;
    public const SHELF_POS_DIVERGENCE_PERCENT = 5.0;

    public const LABELS = [
        self::CODE_EMERGENCY_CEILING_BREACH => 'Above Price Freeze Ceiling',
        self::CODE_SRP_BREACH => 'Above SRP Baseline',
        self::CODE_PREVIOUS_VISIT_SPIKE => 'Sharp Visit-over-Visit Spike',
        self::CODE_CREEPING_30D_VELOCITY => '30-Day Cumulative Price Creep',
        self::CODE_EWMA_VOLATILITY_BREAK => 'Above Store\'s Historical Price Ceiling',
        self::CODE_PEER_MAD_OUTLIER => 'Priced Above San Jose Store Median',
        self::CODE_CROSS_SOURCE_CORROBORATED => 'Corroborated by Field & Consumer Evidence',
        self::CODE_SHELF_VS_POS_DIVERGENCE => 'Shelf-Tag vs. POS Receipt Discrepancy',
        self::CODE_CONSUMER_UNVERIFIED_STORE_SURGE => 'Multi-Receipt Alert on Unmonitored Store',
        self::CODE_SPATIAL_CLUSTER_SURGE => 'Localized Spatial Surge Cluster',
        self::CODE_SYSTEMIC_BASKET_BREADTH => 'Systemic Basket-Wide Overpricing',
        self::CODE_TELEMETRY_GPS_DRIFT => 'Visit GPS Location Drift (>150 m)',
    ];

    public const CATEGORY_STATUTORY = 'statutory';
    public const CATEGORY_TEMPORAL = 'temporal';
    public const CATEGORY_PEER_MARKET = 'peer_market';
    public const CATEGORY_CORROBORATION = 'corroboration';

    public const CATEGORY_LABELS = [
        self::CATEGORY_STATUTORY => 'Price Act & Statutory Breach',
        self::CATEGORY_TEMPORAL => 'Longitudinal Price Variance',
        self::CATEGORY_PEER_MARKET => 'Municipal Market Comparison',
        self::CATEGORY_CORROBORATION => 'Cross-Source & Integrity',
    ];

    public static function categoryFor(string $code): string
    {
        return match ($code) {
            self::CODE_EMERGENCY_CEILING_BREACH,
            self::CODE_SRP_BREACH => self::CATEGORY_STATUTORY,

            self::CODE_CREEPING_30D_VELOCITY,
            self::CODE_PREVIOUS_VISIT_SPIKE,
            self::CODE_EWMA_VOLATILITY_BREAK => self::CATEGORY_TEMPORAL,

            self::CODE_PEER_MAD_OUTLIER => self::CATEGORY_PEER_MARKET,

            default => self::CATEGORY_CORROBORATION,
        };
    }

    /**
     * Calculate deterministic 0–100 composite risk score, severity tier, and explainable score breakdown.
     *
     * @param  array<int, string>  $signalCodes
     * @param  array<string, mixed>  $metrics
     * @return array{risk_score: int, severity: string, components: array<int, array{code: string, label: string, category: string, category_label: string, points: int, detail: string}>}
     */
    public static function score(array $signalCodes, array $metrics = []): array
    {
        $unique = array_values(array_unique($signalCodes));
        $total = 0;
        $components = [];

        foreach ($unique as $code) {
            [$points, $detail] = self::pointsFor($code, $metrics);
            $total += $points;
            $category = self::categoryFor($code);
            $components[] = [
                'code' => $code,
                'label' => self::LABELS[$code] ?? $code,
                'category' => $category,
                'category_label' => self::CATEGORY_LABELS[$category] ?? 'Regulatory Finding',
                'points' => $points,
                'detail' => $detail,
            ];
        }

        $score = min(100, max(0, (int) round($total)));
        $severity = match (true) {
            $score >= 75 => 'critical',
            $score >= 55 => 'high',
            $score >= 30 => 'medium',
            default => 'low',
        };

        return [
            'risk_score' => $score,
            'severity' => $severity,
            'components' => $components,
        ];
    }

    /** @return array{0: int, 1: string} */
    private static function pointsFor(string $code, array $metrics): array
    {
        $excessPct = max(0.0, (float) ($metrics['reference_variance_percent'] ?? 0.0));

        return match ($code) {
            self::CODE_EMERGENCY_CEILING_BREACH => [
                55 + (int) min(15, round($excessPct * 1.5)),
                sprintf('Exceeded active Price Freeze / APC ceiling by %.1f%%', $excessPct),
            ],
            self::CODE_SRP_BREACH => [
                35 + (int) min(15, round($excessPct * 1.5)),
                sprintf('Exceeded official SRP baseline by %.1f%%', $excessPct),
            ],
            self::CODE_SHELF_VS_POS_DIVERGENCE => [
                30,
                sprintf(
                    'Consumer receipt price exceeds compliant field shelf check by %.1f%%',
                    (float) ($metrics['shelf_pos_divergence_percent'] ?? 0.0)
                ),
            ],
            self::CODE_TELEMETRY_GPS_DRIFT => [
                25,
                sprintf('Signed %.0f m away from registered store coordinates', (float) ($metrics['gps_excess_meters'] ?? 0.0)),
            ],
            self::CODE_CREEPING_30D_VELOCITY => [
                22,
                sprintf('Cumulative +%.1f%% rise over 30-day verified baseline (R.A. 7581 Sec. 5(2))', (float) ($metrics['cumulative_30d_change_percent'] ?? 0.0)),
            ],
            self::CODE_PREVIOUS_VISIT_SPIKE => [
                20,
                sprintf('Single-interval surge of +%.1f%% over previous verified price', (float) ($metrics['previous_variance_percent'] ?? 0.0)),
            ],
            self::CODE_PEER_MAD_OUTLIER => [
                ((float) ($metrics['modified_z_score'] ?? 0.0)) >= self::MODIFIED_Z_SEVERE ? 28 : 20,
                self::formatPeerOutlierDetail($metrics),
            ],
            self::CODE_CROSS_SOURCE_CORROBORATED => [
                20,
                'Independently flagged by both field officer monitoring and consumer receipts within 14 days',
            ],
            self::CODE_CONSUMER_UNVERIFIED_STORE_SURGE => [
                18,
                sprintf('%d consumer reports flagged this unvisited establishment within 14 days', (int) ($metrics['consumer_report_count'] ?? 2)),
            ],
            self::CODE_EWMA_VOLATILITY_BREAK => [
                15,
                self::formatEwmaDetail($metrics),
            ],
            self::CODE_SPATIAL_CLUSTER_SURGE => [
                15,
                sprintf('%d nearby stores within %.0f m show concurrent anomalies on this commodity', (int) ($metrics['cluster_store_count'] ?? 2), self::CLUSTER_RADIUS_METERS),
            ],
            self::CODE_SYSTEMIC_BASKET_BREADTH => [
                12,
                sprintf('%.0f%% of commodities checked in this store visit were flagged', ((float) ($metrics['basket_flagged_ratio'] ?? 0.30)) * 100),
            ],
            default => [10, $code],
        };
    }

    /** @param array<string, mixed> $metrics */
    private static function formatEwmaDetail(array $metrics): string
    {
        $limit = (float) ($metrics['ewma_upper_limit'] ?? 0.0);
        $observed = (float) ($metrics['observed_price'] ?? 0.0);
        $diff = $observed > 0 && $limit > 0 ? max(0.0, $observed - $limit) : null;

        if ($diff !== null && $diff > 0.01) {
            return sprintf(
                'Store price (₱%.2f) rose +₱%.2f above its 60-day historical ceiling (₱%.2f), showing an unusual price jump compared to this store\'s normal pricing pattern.',
                $observed,
                $diff,
                $limit
            );
        }

        return sprintf(
            'Store price rose above its 60-day historical price ceiling (₱%.2f), showing an unusual price jump for this store.',
            $limit
        );
    }

    /** @param array<string, mixed> $metrics */
    private static function formatPeerOutlierDetail(array $metrics): string
    {
        $z = (float) ($metrics['modified_z_score'] ?? 0.0);
        $median = (float) ($metrics['peer_median_price'] ?? 0.0);
        $observed = (float) ($metrics['observed_price'] ?? 0.0);
        $diff = $observed > 0 && $median > 0 ? max(0.0, $observed - $median) : null;
        $diffPct = $median > 0 && $diff !== null ? ($diff / $median) * 100.0 : null;

        if ($diff !== null && $diff > 0.01 && $diffPct !== null) {
            return sprintf(
                'Store is charging ₱%.2f more (+%.1f%%) than the prevailing San Jose store median of ₱%.2f. This indicates an isolated price markup compared to local competitors (Z = %.2f).',
                $diff,
                $diffPct,
                $median,
                $z
            );
        }

        return sprintf(
            'Store price is significantly higher than other San Jose retailers (San Jose median: ₱%.2f, Z = %.2f).',
            $median,
            $z
        );
    }
}
