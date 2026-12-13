<?php

namespace App\Console\Commands;

use App\Services\DatabaseKeepaliveService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Throwable;

class DatabaseKeepaliveCommand extends Command
{
    protected $signature = 'db:keepalive {--source=cli : Label identifying the pulse trigger}';

    protected $description = 'Insert, verify, and delete an isolated heartbeat row to keep the database active.';

    public function handle(DatabaseKeepaliveService $keepalive): int
    {
        $source = (string) ($this->option('source') ?: 'cli');

        try {
            $result = $keepalive->pulse($source);
        } catch (Throwable $exception) {
            Log::error('db.keepalive_command_failed', [
                'source' => $source,
                'exception' => $exception::class,
            ]);
            $this->error('Database keepalive pulse failed.');

            return self::FAILURE;
        }

        $this->info(sprintf(
            'Database keepalive pulse succeeded in %dms (stale pruned: %d, at %s).',
            $result['duration_ms'],
            $result['stale_pruned'],
            $result['pulsed_at'],
        ));

        return self::SUCCESS;
    }
}
