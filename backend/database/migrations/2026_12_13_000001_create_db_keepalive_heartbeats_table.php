<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('db_keepalive_heartbeats')) {
            Schema::create('db_keepalive_heartbeats', function (Blueprint $table) {
                $table->id();
                $table->string('token', 64)->unique();
                $table->string('source', 32);
                $table->timestamp('created_at')->index();
            });
        }

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE public.db_keepalive_heartbeats ENABLE ROW LEVEL SECURITY');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('db_keepalive_heartbeats');
    }
};
