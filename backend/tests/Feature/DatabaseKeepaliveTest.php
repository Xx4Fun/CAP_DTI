<?php

namespace Tests\Feature;

use App\Services\DatabaseKeepaliveService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Tests\TestCase;

class DatabaseKeepaliveTest extends TestCase
{
    use RefreshDatabase;

    private const VALID_TOKEN = 'test-keepalive-token-0123456789abcdef';

    public function test_keepalive_endpoint_inserts_verifies_deletes_and_leaves_zero_rows(): void
    {
        config()->set('services.db_keepalive.token', self::VALID_TOKEN);

        $response = $this->withHeaders([
            'X-Keepalive-Token' => self::VALID_TOKEN,
        ])->postJson('/api/health/keepalive');

        $response
            ->assertOk()
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('status', 'ok')
            ->assertJsonPath('checks.app', 'ok')
            ->assertJsonPath('checks.database_write', 'ok')
            ->assertJsonPath('checks.database_cleanup', 'ok')
            ->assertJsonPath('stale_pruned', 0)
            ->assertJsonStructure(['duration_ms', 'pulsed_at']);

        $this->assertSame(0, DB::table(DatabaseKeepaliveService::TABLE)->count());
    }

    public function test_keepalive_prunes_stale_orphaned_rows_while_preserving_in_flight_rows(): void
    {
        config()->set('services.db_keepalive.token', self::VALID_TOKEN);
        config()->set('services.db_keepalive.stale_minutes', 15);

        DB::table(DatabaseKeepaliveService::TABLE)->insert([
            [
                'token' => 'stale-orphan-row',
                'source' => 'http',
                'created_at' => now()->subMinutes(30),
            ],
            [
                'token' => 'fresh-in-flight-row',
                'source' => 'http',
                'created_at' => now()->subMinute(),
            ],
        ]);

        $response = $this->withHeaders([
            'X-Keepalive-Token' => self::VALID_TOKEN,
        ])->postJson('/api/health/keepalive');

        $response
            ->assertOk()
            ->assertJsonPath('status', 'ok')
            ->assertJsonPath('stale_pruned', 1);

        $this->assertDatabaseMissing(DatabaseKeepaliveService::TABLE, [
            'token' => 'stale-orphan-row',
        ]);
        $this->assertDatabaseHas(DatabaseKeepaliveService::TABLE, [
            'token' => 'fresh-in-flight-row',
        ]);
        $this->assertSame(1, DB::table(DatabaseKeepaliveService::TABLE)->count());
    }

    public function test_keepalive_endpoint_rejects_missing_or_invalid_token_without_writing(): void
    {
        config()->set('services.db_keepalive.token', self::VALID_TOKEN);

        $this->postJson('/api/health/keepalive')
            ->assertStatus(401)
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('status', 'unauthorized');

        $this->withHeaders([
            'X-Keepalive-Token' => 'wrong-keepalive-token-0123456789abcdef',
        ])->postJson('/api/health/keepalive')
            ->assertStatus(401)
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('status', 'unauthorized');

        $this->assertSame(0, DB::table(DatabaseKeepaliveService::TABLE)->count());
    }

    public function test_keepalive_endpoint_fails_closed_when_token_is_unconfigured_or_too_short(): void
    {
        config()->set('services.db_keepalive.token', '');

        $this->withHeaders([
            'X-Keepalive-Token' => self::VALID_TOKEN,
        ])->postJson('/api/health/keepalive')
            ->assertStatus(503)
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('status', 'unavailable');

        config()->set('services.db_keepalive.token', 'too-short');

        $this->withHeaders([
            'X-Keepalive-Token' => 'too-short',
        ])->postJson('/api/health/keepalive')
            ->assertStatus(503)
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('status', 'unavailable');

        $this->assertSame(0, DB::table(DatabaseKeepaliveService::TABLE)->count());
    }

    public function test_keepalive_endpoint_returns_sanitized_503_when_database_fails(): void
    {
        config()->set('services.db_keepalive.token', self::VALID_TOKEN);

        $mock = $this->mock(DatabaseKeepaliveService::class);
        $mock->shouldReceive('pulse')
            ->once()
            ->with('http')
            ->andThrow(new RuntimeException('pgsql host=db.internal.example password=do-not-leak'));

        $response = $this->withHeaders([
            'X-Keepalive-Token' => self::VALID_TOKEN,
        ])->postJson('/api/health/keepalive');

        $response
            ->assertStatus(503)
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertJsonPath('status', 'error')
            ->assertJsonPath('checks.app', 'ok')
            ->assertJsonPath('checks.database_write', 'error')
            ->assertJsonPath('checks.database_cleanup', 'error')
            ->assertJsonMissing(['exception'])
            ->assertDontSee('db.internal.example')
            ->assertDontSee('do-not-leak');
    }

    public function test_keepalive_artisan_command_succeeds_and_leaves_zero_rows(): void
    {
        $this->artisan('db:keepalive', ['--source' => 'cli'])
            ->expectsOutputToContain('Database keepalive pulse succeeded')
            ->assertSuccessful();

        $this->assertSame(0, DB::table(DatabaseKeepaliveService::TABLE)->count());
    }
}
