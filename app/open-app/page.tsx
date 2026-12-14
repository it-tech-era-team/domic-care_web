'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Smartphone, Globe, ArrowRight, Download } from 'lucide-react';
import {
  sanitizeAppPath,
  buildCustomSchemeUrl,
  PLAY_STORE_URL,
} from '@/lib/deep-links';

function OpenAppBridgeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const safePath = sanitizeAppPath(searchParams.get('path'), '/');
  const customSchemeUrl = buildCustomSchemeUrl(safePath);

  const [deviceType, setDeviceType] = useState<'android' | 'ios' | 'desktop'>('desktop');
  const [fallbackReady, setFallbackReady] = useState(false);

  useEffect(() => {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isAndroid = /Android/i.test(ua);
    const isIOS = /iPhone|iPad|iPod/i.test(ua);

    if (!isAndroid && !isIOS) {
      // Desktop web: seamlessly go straight to the web portal route
      setDeviceType('desktop');
      router.replace(safePath);
      return;
    }

    setDeviceType(isAndroid ? 'android' : 'ios');

    // Attempt custom scheme launch on mobile in case OS Universal/App Links didn't auto-intercept
    let appOpened = false;
    const handleVisibility = () => {
      if (document.hidden) appOpened = true;
    };
    document.addEventListener('visibilitychange', handleVisibility);

    try {
      window.location.href = customSchemeUrl;
    } catch {
      // Ignore browser protocol block errors
    }

    const timer = setTimeout(() => {
      if (!appOpened && !document.hidden) {
        setFallbackReady(true);
        router.replace(safePath);
      }
    }, 1400);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [safePath, customSchemeUrl, router]);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full rounded-3xl bg-white border border-slate-200 p-6 sm:p-8 shadow-lg text-center space-y-5">
        <div className="mx-auto h-14 w-14 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center">
          <Smartphone className="h-7 w-7 text-blue-600" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-black text-slate-900">Opening DomicCare</h1>
          <p className="text-xs sm:text-sm text-slate-600 font-medium">
            {fallbackReady
              ? 'Redirecting you to the DomicCare web portal...'
              : 'Launching the DomicCare app. If it is not installed, we will open the web portal automatically.'}
          </p>
        </div>

        <div className="space-y-2.5 pt-2">
          <a
            href={customSchemeUrl}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm py-3 px-4 transition-all shadow-sm"
          >
            <Smartphone className="h-4 w-4" />
            <span>Open in DomicCare App</span>
          </a>

          <Link
            href={safePath}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm py-3 px-4 transition-all"
          >
            <Globe className="h-4 w-4 text-blue-600" />
            <span>Continue in Web Browser</span>
            <ArrowRight className="h-4 w-4" />
          </Link>

          {deviceType === 'android' && (
            <a
              href={PLAY_STORE_URL}
              target="_blank"
              rel="noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs py-2.5 px-4 transition-all"
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" />
              <span>Get DomicCare on Google Play</span>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

export default function OpenAppPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 text-sm font-bold text-slate-500">
          Opening DomicCare...
        </div>
      }
    >
      <OpenAppBridgeContent />
    </Suspense>
  );
}
