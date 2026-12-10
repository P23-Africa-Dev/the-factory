/**
 * Workspace lock signal.
 *
 * The API answers 402 when the company's workspace is locked (its plan was
 * not renewed within the grace period). Supervisors, members and agents get a
 * neutral `workspace_paused` code with the names of the people who can
 * restore access; owners and admins get one of the `subscription_*` codes.
 *
 * Like sessionEvents, this lives outside React so the Axios interceptor can
 * raise it and a top level overlay can react.
 */

export type WorkspaceContact = { name: string; role: string };

export type WorkspaceLock = {
  /** True for owner/admin codes: they can renew. */
  canRenew: boolean;
  companyName: string | null;
  contacts: WorkspaceContact[];
};

export const WORKSPACE_LOCK_CODES = new Set([
  'workspace_paused',
  'subscription_required',
  'subscription_suspended',
  'subscription_grace_expired',
  'subscription_past_due',
]);

type Listener = (lock: WorkspaceLock | null) => void;

class WorkspaceLockEmitter {
  private listeners: Set<Listener> = new Set();
  private current: WorkspaceLock | null = null;

  get state(): WorkspaceLock | null {
    return this.current;
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  lock(lock: WorkspaceLock): void {
    this.current = lock;
    this.listeners.forEach((l) => l(lock));
  }

  unlock(): void {
    if (this.current === null) return;
    this.current = null;
    this.listeners.forEach((l) => l(null));
  }
}

export const workspaceLockEvents = new WorkspaceLockEmitter();

export function lockFromResponse(code: string, data: Record<string, unknown> | undefined): WorkspaceLock {
  const rawContacts = Array.isArray(data?.contacts) ? (data?.contacts as unknown[]) : [];
  const contacts = rawContacts
    .map((c) => c as Partial<WorkspaceContact>)
    .filter((c): c is WorkspaceContact => typeof c?.name === 'string' && typeof c?.role === 'string');

  return {
    canRenew: code !== 'workspace_paused',
    companyName: typeof data?.company_name === 'string' ? (data.company_name as string) : null,
    contacts,
  };
}
