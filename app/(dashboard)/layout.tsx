import { Navbar } from "@/components/layout/navbar";
import { AdminGuard } from "@/components/auth/admin-guard";
import { FloatingAIButton } from "@/components/layout/floating-ai-button";
import { LowCreditWatcher } from "@/components/map-credits/low-credit-watcher";
import { GlobalTrackingWsBridge } from "@/components/tracking/global-tracking-ws-bridge";
import { TrackingStartWatcher } from "@/components/tracking/tracking-start-watcher";
import { AUTH_TOKEN_COOKIE } from "@/lib/auth/session";
import { getServerSessionState, subscribeRedirectPath } from "@/lib/auth/server-session";
import { SUPPORT_TOKEN_COOKIE } from "@/lib/auth/support-session";
import { SupportAccessBanner } from "@/components/support/support-access-banner";
import { SubscriptionStatusBanner } from "@/components/billing/subscription-status-banner";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const supportToken = cookieStore.get(SUPPORT_TOKEN_COOKIE)?.value;
  const token = supportToken ?? cookieStore.get(AUTH_TOKEN_COOKIE)?.value;

  if (!token) {
    redirect("/login");
  }

  const session = await getServerSessionState(token, { support: Boolean(supportToken) });

  if (!session.isAuthenticated) {
    redirect("/login");
  }

  if (session.role === "agent") {
    redirect("/agent/dashboard");
  }

  if (!session.onboardingCompleted) {
    redirect("/complete-onboarding");
  }

  if (session.billingEnforced && !session.hasActiveSubscription) {
    redirect(subscribeRedirectPath(session));
  }

  return (
    <div className="min-h-screen flex flex-col">
      <SupportAccessBanner />
      <Navbar />
      <SubscriptionStatusBanner />
      <main className="flex-1 overflow-auto">
        <AdminGuard>{children}</AdminGuard>
      </main>
      <FloatingAIButton />
      <LowCreditWatcher />
      <GlobalTrackingWsBridge />
      <TrackingStartWatcher />
    </div>
  );
}
