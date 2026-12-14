'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2, AlertTriangle, Loader2, X, Lock } from 'lucide-react';
import { useCareConnect } from '@/context/useCareConnect';
import ModalPortal from '@/components/ModalPortal';

export default function DeleteAccountCard() {
  const router = useRouter();
  const { logout } = useCareConnect();
  const [isOpen, setIsOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [usePhraseFallback, setUsePhraseFallback] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState('');

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsDeleting(true);

    try {
      const res = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: password.trim() || undefined,
          confirmation: confirmation.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok || json.success === false) {
        const code = json?.error?.code;
        if (code === 'CONFIRMATION_REQUIRED') {
          setUsePhraseFallback(true);
        }
        setError(json?.error?.message || json?.error || 'Could not delete your account.');
        return;
      }

      await logout();
      setIsOpen(false);
      router.replace('/login?deleted=true');
    } catch {
      setError('Network error while deleting your account. Please try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <div className="bg-white rounded-3xl border border-rose-200 p-6 sm:p-8 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-black uppercase tracking-wider text-rose-700 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              Danger Zone — Delete Account
            </h3>
            <p className="text-xs text-slate-600 font-medium leading-relaxed max-w-xl">
              Permanently delete your DomicCare account and anonymize your personal profile data. Active paid bookings must be completed or cancelled first.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setError('');
              setPassword('');
              setConfirmation('');
              setIsOpen(true);
            }}
            className="shrink-0 inline-flex items-center justify-center gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-5 py-2.5 text-xs font-extrabold text-rose-700 hover:bg-rose-600 hover:text-white transition-all cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
            Delete Account
          </button>
        </div>
      </div>

      {isOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5 animate-fade-in">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900">Delete Account Permanently?</h2>
                  <p className="text-[11px] font-medium text-slate-500">This action cannot be undone.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isDeleting && setIsOpen(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleDelete} className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Your profile details will be anonymized and you will be signed out immediately. Completed financial records are retained strictly for legal/tax compliance.
              </p>

              {!usePhraseFallback ? (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Current Password (or leave blank if Google-only)
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      autoComplete="current-password"
                      className="w-full rounded-2xl border border-slate-200 bg-slate-50 pl-10 pr-4 py-2.5 text-xs font-semibold text-slate-900 focus:border-rose-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Type <span className="text-rose-600 font-black">DELETE</span> to confirm
                </label>
                <input
                  type="text"
                  required
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                  placeholder="DELETE"
                  autoComplete="off"
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-extrabold tracking-widest text-slate-900 focus:border-rose-500 focus:bg-white focus:outline-none"
                />
              </div>

              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setIsOpen(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isDeleting || confirmation.trim().toUpperCase() !== 'DELETE'}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                  {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                </button>
              </div>
            </form>
          </div>
        </div>
        </ModalPortal>
      )}
    </>
  );
}
