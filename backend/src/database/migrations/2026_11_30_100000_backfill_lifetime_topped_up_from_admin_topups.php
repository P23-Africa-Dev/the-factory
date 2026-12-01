<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Control-dashboard top-ups (admin adjustments) were not counted in
 * lifetime_topped_up, so "Lifetime Top ups" stayed at 0 after a top-up.
 * Recompute it from the ledger: purchases plus positive admin adjustments.
 */
return new class extends Migration
{
    public function up(): void
    {
        $totals = DB::table('map_credit_transactions')
            ->where(function ($q): void {
                $q->where('type', 'topup')
                    ->orWhere(function ($q): void {
                        $q->where('type', 'admin_adjust')->where('credits', '>', 0);
                    });
            })
            ->selectRaw('company_id, SUM(credits) AS total')
            ->groupBy('company_id')
            ->pluck('total', 'company_id');

        foreach ($totals as $companyId => $total) {
            DB::table('company_map_credits')
                ->where('company_id', $companyId)
                ->update(['lifetime_topped_up' => round((float) $total, 4)]);
        }
    }

    public function down(): void
    {
        // Data correction only.
    }
};
