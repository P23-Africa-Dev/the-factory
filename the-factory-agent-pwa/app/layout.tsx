'use client';

import React, { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';

import { AuthProvider } from '@/features/auth';
import { useSessionRevalidation } from '@/session/useSessionRevalidation';
import { queryClient } from '@/lib/queryClient';
import { SessionExpiredModal } from '@/components/shared/SessionExpiredModal';
import { WorkspaceLockOverlay } from '@/components/shared/WorkspaceLockOverlay';
import { PwaInstallBanner } from '@/components/shared/PwaInstallBanner';
import { PwaAccessGuard } from '@/components/guards/PwaAccessGuard';
import { BrokenImageGuard } from '@/components/shared/BrokenImageGuard';
import { ModalScrollLock } from '@/components/shared/ModalScrollLock';
import { trackNotificationReturnPath } from '@/features/notifications/notificationReturnStore';
import '@/lib/pwa/installPromptStore';
import './globals.css';

function SessionRevalidator(): null {
  useSessionRevalidation();
  return null;
}

function NotificationReturnTracker(): null {
  const pathname = usePathname();
  useEffect(() => {
    trackNotificationReturnPath(pathname);
  }, [pathname]);
  return null;
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    const shouldRegister =
      process.env.NODE_ENV === 'production' ||
      process.env.NEXT_PUBLIC_ENABLE_PWA === 'true' ||
      process.env.NEXT_PUBLIC_PWA_ONLY_MODE === 'true';

    if (!shouldRegister) return;

    const registerServiceWorker = () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then((registration) => {
          console.log('PWA Service Worker registered with scope:', registration.scope);
        })
        .catch((error) => {
          console.error('PWA Service Worker registration failed:', error);
        });
    };

    registerServiceWorker();

    if (document.readyState !== 'complete') {
      window.addEventListener('load', registerServiceWorker);
      return () => window.removeEventListener('load', registerServiceWorker);
    }
  }, []);

  return (
    <html lang="en" className="h-full antialiased dark" suppressHydrationWarning>
      <head>
        <title>Factory 23 Agent</title>
        <meta name="description" content="Field agent management app for tasks, tracking, CRM, and communication all in one app" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#0A1D25" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="F23 Agent" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" type="image/svg+xml" href="/assets/fac-mob-logo.svg" />
        <link rel="apple-touch-icon" href="/icons/icon-192x192.png" />
      </head>
      <body
        className="min-h-full flex flex-col bg-[#0A1D25] text-white overflow-x-hidden selection:bg-[#75ADAF]/30"
        suppressHydrationWarning
      >
        <BrokenImageGuard />
        <ModalScrollLock />
        <NotificationReturnTracker />
        <AuthProvider>
          <SessionRevalidator />
          <QueryClientProvider client={queryClient}>
            <PwaAccessGuard>
              <main className="flex flex-col flex-1 min-h-screen">
                {children}
              </main>
            </PwaAccessGuard>
            <SessionExpiredModal />
            <WorkspaceLockOverlay />
            <PwaInstallBanner />
          </QueryClientProvider>
          <Toaster
            theme="dark"
            position="top-center"
            toastOptions={{
              style: {
                background: '#0B2330',
                border: '1px solid rgba(255,255,255,0.08)',
                color: '#FAFAFA',
              }
            }}
          />
        </AuthProvider>
      </body>
    </html>
  );
}
