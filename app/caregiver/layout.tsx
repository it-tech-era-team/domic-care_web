'use client';

import React, { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import { useCareConnect } from '@/context/useCareConnect';
import { ShieldAlert } from 'lucide-react';

export default function CaregiverLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, authLoading } = useCareConnect();

  const isMessagesPage = pathname?.includes('/messages');

  useEffect(() => {
    if (!authLoading && currentUser === null) {
      let cancelled = false;
      fetch('/api/auth/logout', { method: 'POST' })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) {
            window.location.replace('/login?expired=1');
          }
        });
      return () => {
        cancelled = true;
      };
    }
  }, [authLoading, currentUser]);

  if (authLoading && !currentUser) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="text-center space-y-4">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
          <p className="text-sm font-semibold text-slate-500">Checking authorization...</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <div className="text-center space-y-4">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
          <p className="text-sm font-semibold text-slate-500">Redirecting to login portal...</p>
        </div>
      </div>
    );
  }

  if (currentUser.role !== 'caregiver') {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 p-4">
        <div className="max-w-md bg-white border border-red-100 rounded-3xl p-8 text-center space-y-4 shadow-xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-500">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">Access Denied</h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            This account is registered as a <span className="font-bold capitalize text-slate-800">{currentUser.role}</span>. You do not have permissions to access the Caregiver Portal.
          </p>
          <button
            onClick={() => router.push(currentUser.role === 'user' ? '/user/dashboard' : '/admin/dashboard')}
            className="w-full rounded-xl nav-pill-active py-2.5 text-xs font-bold text-white cursor-pointer"
          >
            Go to My Portal
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col md:flex-row h-screen h-[100dvh] w-full overflow-hidden bg-slate-50 text-slate-900">
      {/* Sidebar Navigation */}
      <Sidebar role="caregiver" />

      {/* Main Content Area */}
      <main className={`flex-1 min-w-0 min-h-0 w-full ${isMessagesPage ? 'p-0 md:p-6 lg:p-8 overflow-hidden flex flex-col' : 'overflow-y-auto px-4 py-6 md:p-8'}`}>
        {children}
      </main>
    </div>
  );
}
