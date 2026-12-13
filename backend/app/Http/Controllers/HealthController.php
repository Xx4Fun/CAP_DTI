<?php

namespace App\Http\Controllers;

use App\Services\DatabaseKeepaliveService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

class HealthController extends Controller
{
    private const MIN_KEEPALIVE_TOKEN_LENGTH = 24;

    public function ready(): JsonResponse
    {
        try {
            DB::selectOne('select 1');

            return response()->json([
                'status' => 'ready',
                'checks' => [
                    'app' => 'ok',
                    'database' => 'ok',
                ],
                'checked_at' => now()->toIso8601String(),
            ])->header('Cache-Control', 'no-store, private');
        } catch (Throwable) {
            return response()->json([
                'status' => 'not_ready',
                'checks' => [
                    'app' => 'ok',
                    'database' => 'error',
                ],
                'checked_at' => now()->toIso8601String(),
            ], 503)->header('Cache-Control', 'no-store, private');
        }
    }

    public function keepalive(Request $request, DatabaseKeepaliveService $keepalive): JsonResponse
    {
        $expectedToken = trim((string) config('services.db_keepalive.token'));
        if ($expectedToken === '' || strlen($expectedToken) < self::MIN_KEEPALIVE_TOKEN_LENGTH) {
            return response()->json([
                'status' => 'unavailable',
                'message' => 'Keepalive endpoint is not configured.',
            ], 503)->header('Cache-Control', 'no-store, private');
        }

        $providedToken = (string) $request->header('X-Keepalive-Token', '');
        if ($providedToken === '' || ! hash_equals($expectedToken, $providedToken)) {
            return response()->json([
                'status' => 'unauthorized',
                'message' => 'Invalid keepalive token.',
            ], 401)->header('Cache-Control', 'no-store, private');
        }

        try {
            $result = $keepalive->pulse('http');

            return response()->json([
                'status' => 'ok',
                'checks' => [
                    'app' => 'ok',
                    'database_write' => $result['inserted'] && $result['verified'] ? 'ok' : 'error',
                    'database_cleanup' => $result['deleted'] ? 'ok' : 'error',
                ],
                'duration_ms' => $result['duration_ms'],
                'stale_pruned' => $result['stale_pruned'],
                'pulsed_at' => $result['pulsed_at'],
            ])->header('Cache-Control', 'no-store, private');
        } catch (Throwable $exception) {
            Log::error('db.keepalive_failed', [
                'exception' => $exception::class,
            ]);

            return response()->json([
                'status' => 'error',
                'checks' => [
                    'app' => 'ok',
                    'database_write' => 'error',
                    'database_cleanup' => 'error',
                ],
                'pulsed_at' => now()->toIso8601String(),
            ], 503)->header('Cache-Control', 'no-store, private');
        }
    }
}
