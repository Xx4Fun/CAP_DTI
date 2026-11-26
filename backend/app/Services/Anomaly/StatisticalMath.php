<?php

namespace App\Services\Anomaly;

/**
 * Pure-PHP deterministic statistical and spatial primitives shared across SQLite and PostgreSQL.
 */
final class StatisticalMath
{
    private const EARTH_RADIUS_METERS = 6_371_000.0;

    /** Minimum noise floor (in PHP Pesos) for EWMA control bands so sub-peso rounding never creates false sigma spikes. */
    private const MIN_VOLATILITY_FLOOR = 0.25;

    /** @param array<int, float|int> $values */
    public static function median(array $values): ?float
    {
        $clean = array_values(array_map('floatval', array_filter($values, fn ($v) => $v !== null && is_numeric($v))));
        $count = count($clean);
        if ($count === 0) {
            return null;
        }
        sort($clean, SORT_NUMERIC);
        $mid = intdiv($count, 2);

        return $count % 2 === 1
            ? $clean[$mid]
            : ($clean[$mid - 1] + $clean[$mid]) / 2.0;
    }

    /** Linear-interpolated quantile ($q in [0, 1]) over already-sorted numeric values. */
    public static function quantile(array $sorted, float $q): ?float
    {
        $n = count($sorted);
        if ($n === 0) {
            return null;
        }
        if ($n === 1) {
            return (float) $sorted[0];
        }
        $pos = $q * ($n - 1);
        $lower = (int) floor($pos);
        $upper = (int) ceil($pos);
        if ($lower === $upper) {
            return (float) $sorted[$lower];
        }

        return (float) ($sorted[$lower] + ($pos - $lower) * ($sorted[$upper] - $sorted[$lower]));
    }

    /**
     * Tukey IQR bounds for cross-store market prices.
     *
     * @param  array<int, float|int>  $values
     * @return array{q1: float|null, q3: float|null, iqr: float|null, upper_fence: float|null}
     */
    public static function iqrBounds(array $values): array
    {
        $clean = array_values(array_map('floatval', array_filter($values, fn ($v) => $v !== null && is_numeric($v))));
        if (count($clean) < 3) {
            return ['q1' => null, 'q3' => null, 'iqr' => null, 'upper_fence' => null];
        }
        sort($clean, SORT_NUMERIC);
        $q1 = self::quantile($clean, 0.25);
        $q3 = self::quantile($clean, 0.75);
        $iqr = round($q3 - $q1, 4);

        return [
            'q1' => round($q1, 2),
            'q3' => round($q3, 2),
            'iqr' => round($iqr, 2),
            'upper_fence' => round($q3 + 1.5 * $iqr, 2),
        ];
    }

    /**
     * Iglewicz & Hoaglin Modified Z-Score against peer market prices, including Zero-MAD MeanAD fallback.
     * Only upward price deviations above peer median qualify as overpricing outliers.
     *
     * @param  array<int, float|int>  $peerValues
     * @return array{
     *     available: bool,
     *     peer_count: int,
     *     median: float|null,
     *     mad: float|null,
     *     z_score: float|null,
     *     is_high_outlier: bool,
     *     method: string,
     *     iqr: array{q1: float|null, q3: float|null, iqr: float|null, upper_fence: float|null}
     * }
     */
    public static function modifiedZScore(float $value, array $peerValues, float $threshold = 2.5): array
    {
        $clean = array_values(array_map('floatval', array_filter($peerValues, fn ($v) => $v !== null && is_numeric($v))));
        $count = count($clean);
        $iqr = self::iqrBounds($clean);

        if ($count < 3) {
            return [
                'available' => false,
                'peer_count' => $count,
                'median' => self::median($clean),
                'mad' => null,
                'z_score' => null,
                'is_high_outlier' => false,
                'method' => 'insufficient_peers',
                'iqr' => $iqr,
            ];
        }

        $median = (float) self::median($clean);
        $absDevs = array_map(fn (float $x) => abs($x - $median), $clean);
        $mad = (float) self::median($absDevs);

        if ($mad > 0.005) {
            $z = (0.6745 * ($value - $median)) / $mad;
            $method = 'mad';
        } else {
            // Iglewicz & Hoaglin zero-MAD specification: substitute Mean Absolute Deviation scaled by 1.253314.
            $meanAd = array_sum($absDevs) / $count;
            if ($meanAd > 0.005) {
                $z = ($value - $median) / (1.253314 * $meanAd);
                $method = 'mean_ad_fallback';
            } elseif ($median > 0 && $value > $median * 1.05) {
                // Every peer sits on the exact same price while this candidate broke >5% above unanimous peers.
                $pctAbove = (($value - $median) / $median) * 100.0;
                $z = max($threshold + 0.5, $pctAbove / 3.0);
                $method = 'unanimous_peer_breakaway';
            } else {
                $z = 0.0;
                $method = 'unanimous';
            }
        }

        $roundedZ = round($z, 3);

        return [
            'available' => true,
            'peer_count' => $count,
            'median' => round($median, 2),
            'mad' => round($mad, 4),
            'z_score' => $roundedZ,
            'is_high_outlier' => $value > $median + 0.005 && $roundedZ >= $threshold,
            'method' => $method,
            'iqr' => $iqr,
        ];
    }

    /**
     * Exponentially Weighted Moving Average & upper 2-sigma Statistical Process Control band.
     *
     * @param  array<int, float|int>  $chronologicalPriorPrices  Ordered oldest -> newest before current observation.
     * @return array{available: bool, sample_size: int, ewma: float|null, std_dev: float|null, upper_control_limit: float|null}
     */
    public static function ewmaControlLimits(array $chronologicalPriorPrices, float $alpha = 0.35, float $sigmaMultiplier = 2.0): array
    {
        $prices = array_values(array_map('floatval', array_filter($chronologicalPriorPrices, fn ($v) => $v !== null && is_numeric($v) && $v > 0)));
        $n = count($prices);
        if ($n < 3) {
            return [
                'available' => false,
                'sample_size' => $n,
                'ewma' => null,
                'std_dev' => null,
                'upper_control_limit' => null,
            ];
        }

        $ewma = $prices[0];
        for ($i = 1; $i < $n; $i++) {
            $ewma = ($alpha * $prices[$i]) + ((1.0 - $alpha) * $ewma);
        }

        $mean = array_sum($prices) / $n;
        $sumSq = 0.0;
        foreach ($prices as $p) {
            $sumSq += ($p - $mean) ** 2;
        }
        $sampleStdDev = sqrt($sumSq / ($n - 1));
        $effectiveSigma = max($sampleStdDev, self::MIN_VOLATILITY_FLOOR, $mean * 0.01);

        return [
            'available' => true,
            'sample_size' => $n,
            'ewma' => round($ewma, 2),
            'std_dev' => round($effectiveSigma, 2),
            'upper_control_limit' => round($ewma + ($sigmaMultiplier * $effectiveSigma), 2),
        ];
    }

    /**
     * Great-circle distance in meters between two WGS84 coordinates.
     */
    public static function haversineMeters(float $lat1, float $lon1, float $lat2, float $lon2): float
    {
        $phi1 = deg2rad($lat1);
        $phi2 = deg2rad($lat2);
        $dPhi = deg2rad($lat2 - $lat1);
        $dLambda = deg2rad($lon2 - $lon1);

        $a = sin($dPhi / 2) ** 2 + cos($phi1) * cos($phi2) * (sin($dLambda / 2) ** 2);
        $c = 2 * atan2(sqrt($a), sqrt(max(0.0, 1.0 - $a)));

        return self::EARTH_RADIUS_METERS * $c;
    }
}
