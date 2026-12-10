const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "https://api.thefactory23.com/api/v1";

export type ServerSessionState = {
  isAuthenticated: boolean;
  onboardingCompleted: boolean;
  hasActiveSubscription: boolean;
  hasPaidSubscription: boolean;
  billingEnforced: boolean;
  subscriptionStatus: string | null;
  role: string | null;
};

/** Where to send a session that has lost dashboard access. */
export function subscribeRedirectPath(session: ServerSessionState): string {
  // Only the owner and admins see billing. Everyone else gets the neutral
  // "workspace temporarily unavailable" screen.
  if (session.role !== "owner" && session.role !== "admin") {
    return "/workspace-paused";
  }

  const status = session.subscriptionStatus;
  const neverSubscribed = !status || status === "none" || status === "pending_payment";

  return neverSubscribed ? "/subscribe" : "/subscribe?reason=expired";
}

export async function getServerSessionState(
  token: string | null | undefined,
  options: { support?: boolean } = {},
): Promise<ServerSessionState> {
  if (!token) {
    return {
      isAuthenticated: false,
      onboardingCompleted: false,
      hasActiveSubscription: false,
      hasPaidSubscription: false,
      billingEnforced: true,
      subscriptionStatus: null,
      role: null,
    };
  }

  try {
    const response = await fetch(`${API_BASE_URL}/user/me`, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      cache: "no-store",
    });

    if (!response.ok) {
      return {
        isAuthenticated: false,
        onboardingCompleted: false,
        hasActiveSubscription: false,
        hasPaidSubscription: false,
        billingEnforced: true,
        subscriptionStatus: null,
        role: null,
      };
    }

    const payload = await response.json();
    const data = payload?.data ?? {};
    const billing = data?.billing ?? {};
    const activeCompany = data?.active_company ?? {};

    return {
      isAuthenticated: true,
      onboardingCompleted: Boolean(data?.onboarding_completed),
      hasActiveSubscription: options.support
        ? true
        : Boolean(
            billing?.has_active_subscription ?? activeCompany?.has_active_subscription
          ),
      hasPaidSubscription: Boolean(
        billing?.has_paid_subscription ?? activeCompany?.has_paid_subscription
      ),
      billingEnforced: options.support
        ? false
        : Boolean(
            billing?.billing_enforced ?? activeCompany?.billing_enforced ?? true
          ),
      subscriptionStatus:
        typeof (billing?.subscription_status ?? activeCompany?.subscription_status) === "string"
          ? (billing?.subscription_status ?? activeCompany?.subscription_status)
          : null,
      role: typeof activeCompany?.role === "string" ? activeCompany.role : null,
    };
  } catch {
    return {
      isAuthenticated: false,
      onboardingCompleted: false,
      hasActiveSubscription: false,
      hasPaidSubscription: false,
      billingEnforced: true,
      subscriptionStatus: null,
      role: null,
    };
  }
}
