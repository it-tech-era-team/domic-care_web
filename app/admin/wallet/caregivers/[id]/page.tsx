'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Loader2, AlertTriangle } from 'lucide-react';

const fmtCents = (cents: number) => `€${((cents || 0) / 100).toFixed(2)}`;

const fmtDateTime = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default function AdminCaregiverWalletDetailPage() {
  const params = useParams<{ id: string }>();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    fetch(`/api/admin/wallet/caregivers/${params.id}`, { cache: 'no-store' })
      .then((res) => res.json().then((j) => ({ ok: res.ok, j })))
      .then(({ ok, j }) => {
        if (!ok) throw new Error(j.error || 'Failed to load caregiver financial profile');
        setData(j);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [params?.id]);

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
        <AlertTriangle className="mx-auto mb-2 h-7 w-7 text-rose-600" />
        <p className="font-bold text-rose-800">{error || 'Caregiver not found'}</p>
      </div>
    );
  }

  const prof = Array.isArray(data.caregiver?.profiles) ? data.caregiver.profiles[0] : data.caregiver?.profiles;
  const sum = data.summary || {};

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-12">
      <div className="flex items-center justify-between">
        <Link href="/admin/wallet" className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:underline">
          <ArrowLeft className="h-4 w-4" />
          Back to Admin Wallet
        </Link>
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-black text-slate-900">{prof?.full_name || 'Caregiver'} — Financial Profile</h1>
        <p className="text-xs font-medium text-slate-500">
          {prof?.email} • Stripe Account: {data.connectAccount?.stripe_account_id || 'Not connected'} • Status: {data.connectAccount?.onboarding_status}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-[11px] font-bold text-slate-400">Total Earned (Net)</p>
            <p className="mt-1 text-lg font-black text-emerald-700">{fmtCents(sum.total_earnings_cents || 0)}</p>
            <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
              Fees: {fmtCents((sum.platform_fees_deducted_cents || 0) + (sum.stripe_fees_deducted_cents || 0))}
            </p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-[11px] font-bold text-slate-400">Available Balance</p>
            <p className="mt-1 text-lg font-black text-blue-700">{fmtCents(sum.available_balance_cents || 0)}</p>
            <p className="mt-0.5 text-[10px] font-semibold text-slate-500">Ready on Stripe Connect</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-[11px] font-bold text-slate-400">Pending (Escrow)</p>
            <p className="mt-1 text-lg font-black text-amber-700">{fmtCents(sum.pending_earnings_cents || 0)}</p>
            <p className="mt-0.5 text-[10px] font-semibold text-slate-500">Not yet transferred</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-[11px] font-bold text-slate-400">Total Withdrawn</p>
            <p className="mt-1 text-lg font-black text-slate-900">{fmtCents(sum.total_withdrawals_cents || 0)}</p>
            <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
              {(sum.failed_payouts_count || 0) > 0
                ? `${sum.failed_payouts_count} failed payout(s)`
                : 'Paid to bank account'}
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-6">
        <h2 className="mb-3 text-base font-extrabold text-slate-900">Bookings &amp; Earnings ({data.earnings.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-400">
                <th className="py-2 pr-3">Booking</th>
                <th className="py-2 pr-3">Paid Date &amp; Time</th>
                <th className="py-2 pr-3">Gross</th>
                <th className="py-2 pr-3">12% Fee</th>
                <th className="py-2 pr-3">Stripe Fee</th>
                <th className="py-2 pr-3">Net</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.earnings.map((e: any) => (
                <tr key={e.id}>
                  <td className="py-2 pr-3 font-bold">#{e.booking_id.slice(0, 8)}</td>
                  <td className="py-2 pr-3 text-[11px] text-slate-500 whitespace-nowrap">{fmtDateTime(e.created_at)}</td>
                  <td className="py-2 pr-3">{fmtCents(e.gross_amount_cents)}</td>
                  <td className="py-2 pr-3 text-blue-700">{fmtCents(e.platform_fee_cents)}</td>
                  <td className="py-2 pr-3 text-rose-600">{fmtCents(e.stripe_fee_cents)}</td>
                  <td className="py-2 pr-3 font-bold text-emerald-700">{fmtCents(e.net_amount_cents)}</td>
                  <td className="py-2 uppercase font-bold text-[10px]">
                    <span className={`rounded-full border px-2 py-0.5 ${
                      ['paid_out', 'transferred'].includes(e.effective_status || e.status)
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : ['refunded', 'disputed'].includes(e.effective_status || e.status)
                        ? 'border-rose-200 bg-rose-50 text-rose-700'
                        : 'border-amber-200 bg-amber-50 text-amber-700'
                    }`}>
                      {(e.effective_status || e.status).replace(/_/g, ' ')}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-6">
        <h2 className="mb-3 text-base font-extrabold text-slate-900">Transfers ({(data.transfers || []).length})</h2>
        {(data.transfers || []).length === 0 ? (
          <p className="py-4 text-xs font-semibold text-slate-400">No Stripe Connect transfers yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {(data.transfers || []).map((t: any) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="font-bold">{t.stripe_transfer_id}</p>
                  <p className="text-[11px] text-slate-400">
                    Booking #{(t.booking_id || '').slice(0, 8)} • {fmtDateTime(t.created_at)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-black">{fmtCents(t.amount_cents)}</p>
                  <p className="text-[10px] font-bold uppercase text-slate-500">{t.status}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-6">
        <h2 className="mb-3 text-base font-extrabold text-slate-900">Payouts ({data.payouts.length})</h2>
        <div className="divide-y divide-slate-100 text-xs">
          {data.payouts.map((p: any) => (
            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div>
                <p className="font-bold">{p.stripe_payout_id}</p>
                <p className="text-[11px] text-slate-400">
                  Created: {fmtDateTime(p.created_at)}
                  {p.arrival_date ? ` • Arrival: ${new Date(p.arrival_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}
                </p>
                {p.friendly_failure_message && <p className="text-rose-600">{p.friendly_failure_message}</p>}
              </div>
              <div className="text-right">
                <p className="font-black">{fmtCents(p.amount_cents)}</p>
                <p className="text-[10px] font-bold uppercase text-slate-500">{p.status}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
