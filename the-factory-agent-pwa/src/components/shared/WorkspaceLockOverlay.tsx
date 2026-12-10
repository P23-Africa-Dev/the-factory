'use client';

import React from 'react';
import { Lock, PauseCircle, UserRound } from 'lucide-react';
import { client } from '@/lib/api/client';
import { useAuth } from '@/features/auth';
import { workspaceLockEvents, type WorkspaceLock } from '@/lib/auth/workspaceLockEvents';
import { RenewPlanPanel } from '@/features/billing/RenewPlanPanel';

const RECHECK_MS = 60_000;

type BillingStatusResponse = {
  data?: {
    has_active_subscription?: boolean;
    company_name?: string;
    workspace_contacts?: { name: string; role: string }[];
  };
};

function roleLabel(role: string): string {
  return role === 'owner' ? 'Owner' : role === 'admin' ? 'Admin' : role;
}

/**
 * Full screen notice shown while the workspace is locked. It cannot be
 * dismissed. Supervisors, members and agents see neutral wording and who to
 * contact; owners and admins are told to renew. It checks every minute (and
 * when the app comes back to the foreground) and reloads once access is back.
 */
export function WorkspaceLockOverlay(): React.ReactElement | null {
  const { logout, isSignedIn } = useAuth();
  const [lock, setLock] = React.useState<WorkspaceLock | null>(workspaceLockEvents.state);

  React.useEffect(() => workspaceLockEvents.on(setLock), []);

  React.useEffect(() => {
    if (!lock || !isSignedIn) return;

    let cancelled = false;
    const recheck = async () => {
      try {
        const res = await client.get<BillingStatusResponse>('/billing/status');
        if (cancelled) return;
        if (res.data?.data?.has_active_subscription) {
          workspaceLockEvents.unlock();
          window.location.reload();
        }
      } catch {
        // Still locked, or offline: keep the screen up and try again later.
      }
    };

    const timer = window.setInterval(recheck, RECHECK_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void recheck();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [lock, isSignedIn]);

  if (!lock || !isSignedIn) return null;

  const companyName = lock.companyName ?? 'your workspace';

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="workspace-lock-title"
      className="fixed inset-0 z-[10001] flex items-start justify-center overflow-y-auto bg-[#051014]/95 backdrop-blur-md px-5 py-10"
    >
      <div className="my-auto w-full max-w-sm rounded-[28px] border border-white/10 bg-[#0B2330] p-6 text-left shadow-2xl">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white/80">
          {lock.canRenew ? <Lock size={22} /> : <PauseCircle size={22} />}
        </div>

        {lock.canRenew ? (
          <>
            <h3 id="workspace-lock-title" className="text-xl font-bold text-white">
              Your workspace is locked
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-white/65">
              {`The plan for ${companyName} wasn’t renewed during the grace period. Your whole team, including agents, can’t use Factory 23 until it’s renewed. All your data is safe and comes back the moment you renew.`}
            </p>
            {/* Same renewal as the web: current plan first, other options on request. */}
            <div className="mt-5">
              <RenewPlanPanel showTimeline={false} />
            </div>
          </>
        ) : (
          <>
            <h3 id="workspace-lock-title" className="text-xl font-bold text-white">
              Workspace temporarily unavailable
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-white/65">
              {`Access to ${companyName} has been paused because of an issue with the workspace account. Your saved work is safe. Contact your workspace owner or admin to restore access.`}
            </p>

            <p className="mt-5 text-[11px] font-bold uppercase tracking-wider text-white/40">Who to contact</p>
            {lock.contacts.length > 0 ? (
              <ul className="mt-2 divide-y divide-white/10 rounded-2xl border border-white/10">
                {lock.contacts.map((contact) => (
                  <li key={`${contact.role}-${contact.name}`} className="flex items-center gap-3 px-3.5 py-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/60">
                      <UserRound size={14} />
                    </span>
                    <span className="flex-1 truncate text-sm font-medium text-white">{contact.name}</span>
                    <span className="text-xs text-white/50">{roleLabel(contact.role)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-white/65">Your workspace owner or an admin.</p>
            )}
          </>
        )}

        <p className="mt-5 text-xs text-white/40">This screen closes by itself once access is restored.</p>

        <button
          type="button"
          onClick={() => {
            workspaceLockEvents.unlock();
            logout();
          }}
          className="mt-4 rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-white/80"
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
