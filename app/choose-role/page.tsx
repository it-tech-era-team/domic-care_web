'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { User, HeartHandshake, Loader2, AlertCircle, ArrowRight } from 'lucide-react';

export default function ChooseRolePage() {
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [submittingRole, setSubmittingRole] = useState<'user' | 'caregiver' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/auth/google/role', { cache: 'no-store' })
      .then((res) => res.json().then((d) => ({ ok: res.ok, d })))
      .then(({ ok, d }) => {
        if (!ok) {
          setError(d.error || 'Session expired. Please sign in with Google again.');
        } else {
          setEmail(d.email || '');
          setFullName(d.fullName || '');
        }
      })
      .catch(() => setError('Could not load Google session.'))
      .finally(() => setLoading(false));
  }, []);

  const handleSelectRole = async (role: 'user' | 'caregiver') => {
    try {
      setError(null);
      setSubmittingRole(role);
      const res = await fetch('/api/auth/google/role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not set account type.');
        return;
      }
      window.location.href = data.redirectUrl || (role === 'caregiver' ? '/caregiver/dashboard' : '/user/dashboard');
    } catch {
      setError('Network error while selecting account type.');
    } finally {
      setSubmittingRole(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-indigo-50/60 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-3xl bg-white border border-slate-200 shadow-xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-black text-slate-900">
            Welcome{fullName ? `, ${fullName.split(' ')[0]}` : ''}!
          </h1>
          <p className="text-xs font-medium text-slate-500">
            {email
              ? `Choose how you want to use DomiCare with ${email}:`
              : 'Choose how you want to use DomiCare:'}
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-bold text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <p>{error}</p>
              <Link href="/login" className="underline mt-1 inline-block">
                Back to Login
              </Link>
            </div>
          </div>
        )}

        {email && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              disabled={submittingRole !== null}
              onClick={() => handleSelectRole('user')}
              className="group rounded-3xl border-2 border-slate-200 hover:border-blue-600 hover:bg-blue-50/50 p-6 text-left transition-all cursor-pointer disabled:opacity-60 space-y-3"
            >
              <div className="h-12 w-12 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center">
                {submittingRole === 'user' ? <Loader2 className="h-6 w-6 animate-spin" /> : <User className="h-6 w-6" />}
              </div>
              <div>
                <h2 className="text-base font-black text-slate-900 flex items-center justify-between">
                  Family Account
                  <ArrowRight className="h-4 w-4 text-blue-600 opacity-0 group-hover:opacity-100 transition" />
                </h2>
                <p className="text-xs font-medium text-slate-500 mt-1">
                  Find verified caregivers, book home care sessions, and manage payments.
                </p>
              </div>
            </button>

            <button
              type="button"
              disabled={submittingRole !== null}
              onClick={() => handleSelectRole('caregiver')}
              className="group rounded-3xl border-2 border-slate-200 hover:border-emerald-600 hover:bg-emerald-50/50 p-6 text-left transition-all cursor-pointer disabled:opacity-60 space-y-3"
            >
              <div className="h-12 w-12 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center">
                {submittingRole === 'caregiver' ? (
                  <Loader2 className="h-6 w-6 animate-spin" />
                ) : (
                  <HeartHandshake className="h-6 w-6" />
                )}
              </div>
              <div>
                <h2 className="text-base font-black text-slate-900 flex items-center justify-between">
                  Caregiver Account
                  <ArrowRight className="h-4 w-4 text-emerald-600 opacity-0 group-hover:opacity-100 transition" />
                </h2>
                <p className="text-xs font-medium text-slate-500 mt-1">
                  Offer care services, accept bookings, and receive payouts via Stripe.
                </p>
              </div>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
