<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Precise place of a stop: precision (house / street / area), plus code,
     * town, nearest landmark with its distance, and which source answered.
     */
    public function up(): void
    {
        if (! Schema::hasColumn('field_stops', 'place')) {
            Schema::table('field_stops', function (Blueprint $table): void {
                $table->json('place')->nullable()->after('address');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('field_stops', 'place')) {
            Schema::table('field_stops', function (Blueprint $table): void {
                $table->dropColumn('place');
            });
        }
    }
};
