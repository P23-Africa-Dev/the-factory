'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { useManagerPermissions } from '@/features/auth';
import { RenewPlanPanel } from '@/features/billing/RenewPlanPanel';

/** Owner and admin billing screen: renew, switch interval or change plan. */
export default function ManagerBillingPage(): React.ReactElement {
  const { isOwner, isAdmin } = useManagerPermissions();

  return (
    <div className="px-4 pt-6 pb-8">
      <Link href="/manager/profile" className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white/60">
        <ArrowLeft size={14} />
        Back
      </Link>
      <h1 className="text-xl font-bold text-white">Billing</h1>
      <p className="mt-1 mb-5 text-sm text-white/55">Your workspace plan and renewal.</p>

      {isOwner || isAdmin ? (
        <RenewPlanPanel />
      ) : (
        <p className="text-sm text-white/60">Only the workspace owner or an admin can manage billing.</p>
      )}
    </div>
  );
}
