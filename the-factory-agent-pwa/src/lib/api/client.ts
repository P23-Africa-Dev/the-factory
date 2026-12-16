/**
 * Axios HTTP client — unified dual-mode PWA client (Agent & Manager).
 *
 * Defense-in-depth Layer 4:
 * - Automatically injects Bearer token
 * - Attaches X-Company-ID header for manager sessions
 * - Fail-closed mode-boundary interceptor prevents cross-mode endpoint calls:
 *   agents cannot call /admin/*; managers cannot call /agent/*
 */
import axios, { AxiosError } from 'axios';
import type { ApiError } from '@/types';
import { env } from '@/constants/env';
import { appStore, getActiveCompanyId } from '@/lib/storage/stores';
import { waitForAuthReady } from '@/lib/auth/authReady';
import { sessionEvents } from '@/lib/auth/sessionEvents';
import { WORKSPACE_LOCK_CODES, lockFromResponse, workspaceLockEvents } from '@/lib/auth/workspaceLockEvents';
import { resolveApiErrorMessage } from '@/lib/api/errors';
import { readSession } from '@/session/sessionStore';
import { homeFor } from '@/session/appMode';

declare module 'axios' {
  export interface AxiosRequestConfig {
    /** When true, failed responses reject without a global toast (default for all requests). */
    suppressErrorToast?: boolean;
  }
}

const ACCOUNT_STATUS_CODES = new Set([
  'deactivated',
  'suspended_temporary',
  'suspended_permanent',
]);

function isAccountStatusCode(code: string | undefined): boolean {
  return code != null && ACCOUNT_STATUS_CODES.has(code);
}

// Prevents multiple concurrent session events from stacking modals
let sessionExpiredPending = false;
let accountBlockedPending = false;

export const client = axios.create({
  baseURL: env.API_BASE_URL,
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json' },
});

client.interceptors.request.use(async (config) => {
  // Never send a request before the sign-in has been restored at start-up:
  // a stale token would get a 401, and a 401 signs the user out.
  await waitForAuthReady();
  try {
    const token = appStore.getString('auth_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    const session = readSession();
    const mode = session?.app_mode;
    const url = config.url ?? '';

    // Mode-boundary fail-closed enforcement
    if (mode === 'agent') {
      if (url.includes('/admin/') || url.startsWith('admin/')) {
        return Promise.reject(
          new Error(`[ModeGuard] Agent session is not permitted to access manager endpoint: ${url}`),
        );
      }
    } else if (mode === 'manager') {
      if (url.includes('/agent/') || url.startsWith('agent/')) {
        return Promise.reject(
          new Error(`[ModeGuard] Manager session is not permitted to access agent endpoint: ${url}`),
        );
      }
      const companyId = getActiveCompanyId();
      if (companyId && !config.headers['X-Company-ID']) {
        config.headers['X-Company-ID'] = String(companyId);
      }
    }
  } catch {
    // Non-fatal
  }
  return config;
});

client.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    const responseData = error.response?.data as Record<string, unknown> | undefined;
    const errors = responseData?.errors as Record<string, string[]> | undefined;
    const apiError: ApiError = {
      status: error.response?.status ?? 0,
      message: resolveApiErrorMessage(
        (responseData?.message as string) ?? error.message ?? 'An unexpected error occurred',
        errors,
      ),
      code:
        (responseData?.code as string) ??
        ((responseData?.data as Record<string, unknown> | undefined)?.account_status as string | undefined),
      errors,
    };

    if (process.env.NODE_ENV === 'development') {
      console.log('[API Error]', error.config?.method?.toUpperCase(), error.config?.url);
      console.log('[API Error] status:', apiError.status, '| message:', apiError.message);
      console.log('[API Error] raw response:', JSON.stringify(responseData, null, 2));
    }

    // Account blocked (suspended/deactivated) — force logout with server message
    if (apiError.status === 403 && isAccountStatusCode(apiError.code) && !accountBlockedPending) {
      accountBlockedPending = true;
      setTimeout(() => {
        accountBlockedPending = false;
      }, 5_500);

      try {
        appStore.delete('auth_token');
      } catch {
        // Non-fatal
      }

      const params = new URLSearchParams();
      if (apiError.code) params.set('account_status', apiError.code);
      if (apiError.message) params.set('message', apiError.message);
      const query = params.toString();
      window.location.href = query ? `/login?${query}` : '/login';
      return Promise.reject(apiError);
    }

    // Workspace locked (plan not renewed after the grace period). Show the
    // full screen lock; it clears itself once access is restored.
    if (apiError.status === 402 && apiError.code && WORKSPACE_LOCK_CODES.has(apiError.code)) {
      workspaceLockEvents.lock(
        lockFromResponse(apiError.code, responseData?.data as Record<string, unknown> | undefined),
      );
      return Promise.reject(apiError);
    }

    // Role / Ability permission failure on mode boundary
    if (
      apiError.status === 403 &&
      (apiError.message?.toLowerCase().includes('insufficient token ability') ||
        apiError.code === 'insufficient_ability' ||
        apiError.code === 'role_denied')
    ) {
      console.error('[ModeGuard] Endpoint rejected due to token scope violation:', apiError.message);
      const session = readSession();
      if (session?.app_mode) {
        window.location.href = homeFor(session.app_mode);
      }
      return Promise.reject(apiError);
    }

    // 401 Unauthenticated — show session-expired modal then auto-logout.
    // Only for the CURRENT sign-in: a 401 for a request sent with an older token
    // (or while nobody is signed in) must not wipe the session.
    const sentAuth = String(error.config?.headers?.Authorization ?? '');
    const currentToken = appStore.getString('auth_token');
    const forCurrentSession = !!currentToken && sentAuth === `Bearer ${currentToken}`;
    if (apiError.status === 401 && forCurrentSession && !sessionExpiredPending) {
      sessionExpiredPending = true;
      // Reset flag after the modal's countdown (4s + small buffer)
      setTimeout(() => {
        sessionExpiredPending = false;
      }, 5_500);
      sessionEvents.emit();
    }

    return Promise.reject(apiError);
  },
);
