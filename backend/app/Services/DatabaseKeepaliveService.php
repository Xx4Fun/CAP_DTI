<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

class DatabaseKeepaliveService
{
    public const TABLE = 'db_keepalive_heartbeats';

    /**
     * Execute a real write -> verify -> delete heartbeat cycle on an isolated table
     * so PostgreSQL records genuine user database activity while leaving zero rows behind.
     *
     * @return array{
     *     inserted: bool,
     *     verified: bool,
     *     deleted: bool,
     *     stale_pruned: int,
     *     duration_ms: int,
     *     pulsed_at: string
     * }
     */
    public function pulse(string $source = 'http'): array
    {
        $startedAt = microtime(true);
        $now = now();
        $token = (string) Str::uuid();
        $normalizedSource = $this->normalizeSource($source);

        $inserted = false;
        $verified = false;
        $deletedCount = 0;

        try {
            DB::table(self::TABLE)->insert([
                'token' => $token,
                'source' => $normalizedSource,
                'created_at' => $now,
            ]);
            $inserted = true;

            $row = DB::table(self::TABLE)
                ->where('token', $token)
                ->first(['id', 'token']);

            if ($row === null || (string) $row->token !== $token) {
                throw new RuntimeException('Keepalive heartbeat row verification failed.');
            }

            $verified = true;
        } finally {
            if ($inserted) {
                if ($verified) {
                    $deletedCount = DB::table(self::TABLE)
                        ->where('token', $token)
                        ->delete();
                } else {
                    try {
                        DB::table(self::TABLE)
                            ->where('token', $token)
                            ->delete();
                    } catch (Throwable) {
                        // Preserve the primary failure if best-effort cleanup also fails.
                    }
                }
            }
        }

        if ($deletedCount < 1) {
            throw new RuntimeException('Keepalive heartbeat row cleanup failed.');
        }

        $staleMinutes = max(1, (int) config('services.db_keepalive.stale_minutes', 15));
        $stalePruned = DB::table(self::TABLE)
            ->where('created_at', '<', $now->copy()->subMinutes($staleMinutes))
            ->delete();

        $durationMs = (int) round((microtime(true) - $startedAt) * 1000);

        return [
            'inserted' => true,
            'verified' => true,
            'deleted' => true,
            'stale_pruned' => $stalePruned,
            'duration_ms' => $durationMs,
            'pulsed_at' => $now->toIso8601String(),
        ];
    }

    private function normalizeSource(string $source): string
    {
        $cleaned = preg_replace('/[^a-z0-9_-]+/', '', strtolower(trim($source))) ?? '';
        $cleaned = substr($cleaned, 0, 32);

        return $cleaned !== '' ? $cleaned : 'unknown';
    }
}
