'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useCareConnect } from '@/context/useCareConnect';
import ModalPortal from '@/components/ModalPortal';
import PaymentsFaqAccordion, { CAREGIVER_PAYMENT_FAQS } from '@/components/PaymentsFaqAccordion';
import {
  Wallet,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Clock,
  RefreshCw,
  ArrowUpRight,
  Download,
  Printer,
  Search,
  ExternalLink,
  Euro,
  TrendingUp,
  ShieldAlert,
  Loader2,
  X,
  FileText,
  HelpCircle,
  Info,
} from 'lucide-react';

interface WalletSummary {
  total_earnings_cents: number;
  available_balance_cents: number;
  pending_earnings_cents: number;
  processing_earnings_cents: number;
  in_transit_payouts_cents?: number;
  total_withdrawals_cents: number;
  platform_fees_deducted_cents: number;
  stripe_fees_deducted_cents: number;
}

interface ConnectAccount {
  stripe_account_id?: string | null;
  onboarding_status: string;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  requirements_currently_due: string[];
  disabled_reason?: string | null;
}

interface EarningRow {
  id: string;
  booking_id: string;
  gross_amount_cents: number;
  platform_fee_cents: number;
  stripe_fee_cents: number;
  fee_bearer: string;
  net_amount_cents: number;
  status: string;
  effective_status?: string;
  payment_intent_id?: string | null;
  transfer_id?: string | null;
  receipt_url?: string | null;
  created_at: string;
  bookings?: {
    id: string;
    start_date: string;
    end_date: string;
    status: string;
    payment_status: string;
    family_approved_at?: string | null;
    services?: { name?: string } | { name?: string }[];
    profiles?: { full_name?: string; email?: string } | { full_name?: string; email?: string }[];
  };
}

interface PayoutRow {
  id: string;
  stripe_payout_id: string;
  amount_cents: number;
  status: string;
  arrival_date?: string | null;
  failure_code?: string | null;
  friendly_failure_message?: string | null;
  is_retryable: boolean;
  created_at: string;
}

interface WalletTransaction {
  id: string;
  booking_id?: string | null;
  type: string;
  direction: 'credit' | 'debit';
  amount_cents: number;
  status: string;
  stripe_reference_id?: string | null;
  description: string;
  failure_message?: string | null;
  created_at: string;
}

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

const statusBadgeClass = (status: string) => {
  const s = (status || '').toLowerCase();
  if (['verified', 'paid', 'paid_out', 'completed', 'transferred', 'created'].includes(s)) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (['pending', 'processing', 'in_transit', 'verification_pending', 'onboarding_pending', 'eligible', 'awaiting_family_approval'].includes(s)) {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  if (['failed', 'restricted', 'disabled', 'action_required', 'disputed', 'refunded'].includes(s)) {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  if (['accepted', 'in_progress'].includes(s)) {
    return 'bg-blue-50 text-blue-700 border-blue-200';
  }
  return 'bg-slate-100 text-slate-600 border-slate-200';
};

export default function CaregiverWalletPage() {
  const { realtimeVersion } = useCareConnect();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const [summary, setSummary] = useState<WalletSummary | null>(null);
  const [stripeLiveBalance, setStripeLiveBalance] = useState<{
    availableCents: number;
    pendingCents: number;
    currency: string;
    nextAvailableOn?: string | null;
  }>({ availableCents: 0, pendingCents: 0, currency: 'eur', nextAvailableOn: null });
  const [showPayoutGuide, setShowPayoutGuide] = useState(false);
  const [connectAccount, setConnectAccount] = useState<ConnectAccount | null>(null);
  const [minimumPayoutCents, setMinimumPayoutCents] = useState(5000);
  const [earnings, setEarnings] = useState<EarningRow[]>([]);
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);

  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [chartPeriod, setChartPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [txnFilter, setTxnFilter] = useState<string>('all');
  const [txnSearch, setTxnSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [receiptData, setReceiptData] = useState<any | null>(null);
  const [confirmRetryPayout, setConfirmRetryPayout] = useState<PayoutRow | null>(null);

  const loadWallet = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch('/api/caregiver/wallet', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load wallet');

      setSummary(data.summary);
      if (data.stripeLiveBalance) {
        setStripeLiveBalance(data.stripeLiveBalance);
      }
      setConnectAccount(data.connectAccount);
      setMinimumPayoutCents(data.policy?.minimum_payout_cents ?? 5000);
      setEarnings(data.earnings || []);
      setPayouts(data.payouts || []);
      setTransactions(data.transactions || []);
    } catch (err: any) {
      setError(err?.message || 'Could not load wallet data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('stripe_onboarding') === 'return') {
      fetch('/api/caregiver/wallet/sync', { method: 'POST' })
        .catch(() => {})
        .finally(() => loadWallet());
    } else {
      loadWallet();
    }
  }, []);

  useEffect(() => {
    if (realtimeVersion > 0) {
      loadWallet();
    }
  }, [realtimeVersion]);

  const showNotice = (type: 'success' | 'error', msg: string) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 5000);
  };

  const handleConnectStripe = async () => {
    try {
      setActionBusy('connect');
      const res = await fetch('/api/caregiver/wallet/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to start Stripe onboarding');
      if (data.onboardingUrl) {
        window.location.href = data.onboardingUrl;
      }
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not start Stripe onboarding');
    } finally {
      setActionBusy(null);
    }
  };

  const handleOpenBankPortal = async () => {
    try {
      setActionBusy('portal');
      const res = await fetch('/api/caregiver/wallet/bank-portal', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to open Stripe portal');
      if (data.url) window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not open Stripe bank portal');
    } finally {
      setActionBusy(null);
    }
  };

  const handleSyncStatus = async () => {
    try {
      setActionBusy('sync');
      const res = await fetch('/api/caregiver/wallet/sync', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sync failed');
      await loadWallet();
      showNotice('success', 'Stripe Connect status synced.');
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not sync Stripe status');
    } finally {
      setActionBusy(null);
    }
  };

  const handleRequestPayout = async () => {
    try {
      setActionBusy('payout');
      const res = await fetch('/api/caregiver/wallet/payouts', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Payout failed');
      showNotice('success', 'Payout initiated! Funds are on the way to your bank.');
      await loadWallet();
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not initiate payout');
    } finally {
      setActionBusy(null);
    }
  };

  const handleRetryPayout = async (payout: PayoutRow) => {
    try {
      setActionBusy(`retry-${payout.id}`);
      const res = await fetch(`/api/caregiver/wallet/payouts/${payout.id}/retry`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Payout retry failed');
      showNotice('success', 'Payout retry submitted successfully.');
      setConfirmRetryPayout(null);
      await loadWallet();
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not retry payout');
    } finally {
      setActionBusy(null);
    }
  };

  const handleOpenReceipt = async (bookingId: string) => {
    try {
      setActionBusy(`receipt-${bookingId}`);
      const res = await fetch(`/api/caregiver/wallet/receipts/${bookingId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load receipt');
      setReceiptData(data.receipt);
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to load receipt');
    } finally {
      setActionBusy(null);
    }
  };

  const failedPayouts = useMemo(
    () => payouts.filter((p) => p.status === 'failed' || p.status === 'canceled'),
    [payouts]
  );

  // Earnings Chart buckets
  const chartBars = useMemo(() => {
    const buckets: Record<string, number> = {};
    earnings
      .filter((e) => e.status !== 'refunded' && e.status !== 'disputed')
      .forEach((e) => {
        const d = new Date(e.created_at);
        if (dateFrom && d < new Date(dateFrom)) return;
        if (dateTo && d > new Date(`${dateTo}T23:59:59`)) return;

        let key = '';
        if (chartPeriod === 'daily') {
          key = d.toISOString().slice(0, 10);
        } else if (chartPeriod === 'weekly') {
          const weekStart = new Date(d);
          weekStart.setDate(d.getDate() - d.getDay());
          key = `Wk ${weekStart.toISOString().slice(5, 10)}`;
        } else if (chartPeriod === 'monthly') {
          key = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
        } else {
          key = String(d.getFullYear());
        }
        buckets[key] = (buckets[key] || 0) + e.net_amount_cents;
      });
    const entries = Object.entries(buckets).slice(-8);
    const maxVal = Math.max(1, ...entries.map(([, v]) => v));
    return entries.map(([label, cents]) => ({
      label,
      cents,
      pct: Math.max(8, Math.round((cents / maxVal) * 100)),
    }));
  }, [earnings, chartPeriod, dateFrom, dateTo]);

  const filteredTxns = useMemo(() => {
    return transactions.filter((t) => {
      if (txnFilter === 'earnings' && t.type !== 'earning') return false;
      if (txnFilter === 'transfers' && t.type !== 'transfer') return false;
      if (txnFilter === 'payouts' && t.type !== 'payout' && t.type !== 'payout_failure_reversal') return false;
      if (txnFilter === 'refunds' && t.type !== 'refund' && t.type !== 'dispute') return false;
      if (txnFilter === 'failed' && t.status !== 'failed') return false;
      if (dateFrom && new Date(t.created_at) < new Date(dateFrom)) return false;
      if (dateTo && new Date(t.created_at) > new Date(`${dateTo}T23:59:59`)) return false;
      if (txnSearch.trim()) {
        const q = txnSearch.toLowerCase();
        const hit =
          t.description.toLowerCase().includes(q) ||
          (t.stripe_reference_id || '').toLowerCase().includes(q) ||
          (t.booking_id || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [transactions, txnFilter, txnSearch, dateFrom, dateTo]);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(filteredTxns.length / pageSize));
  const pagedTxns = filteredTxns.slice((page - 1) * pageSize, page * pageSize);

  if (loading) {
    return (
      <div className="flex h-[65vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-9 w-9 animate-spin text-blue-600" />
        <p className="text-sm font-bold text-slate-500">Loading Caregiver Wallet...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
        <AlertTriangle className="mx-auto mb-2 h-8 w-8 text-rose-600" />
        <p className="font-bold text-rose-800">{error}</p>
        <button
          onClick={loadWallet}
          className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
        >
          Retry
        </button>
      </div>
    );
  }

  const liveAvailableCents = stripeLiveBalance.availableCents;
  const livePendingCents = stripeLiveBalance.pendingCents;
  const liveCurrency = stripeLiveBalance.currency || 'eur';

  const canManualPayout =
    Boolean(connectAccount?.payouts_enabled) &&
    liveAvailableCents >= minimumPayoutCents;

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-12">
      {toast && (
        <div
          className={`fixed right-5 top-5 z-50 flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-bold shadow-lg ${
            toast.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          <span>{toast.msg}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900">Caregiver Wallet</h1>
          <p className="text-sm font-medium text-slate-500">
            Manage Stripe Connect payouts, booking earnings (EUR), 12% commission &amp; Stripe fee receipts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPayoutGuide(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            How Payouts Work
          </button>
          <button
            onClick={handleSyncStatus}
            disabled={actionBusy === 'sync'}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${actionBusy === 'sync' ? 'animate-spin' : ''}`} />
            Sync Stripe
          </button>
          <button
            onClick={handleRequestPayout}
            disabled={!canManualPayout || actionBusy === 'payout'}
            title={
              !connectAccount?.payouts_enabled
                ? 'Complete Stripe bank verification first'
                : liveAvailableCents < minimumPayoutCents
                ? `Minimum payout is ${fmtCents(minimumPayoutCents)}`
                : 'Request manual payout'
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {actionBusy === 'payout' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUpRight className="h-3.5 w-3.5" />}
            Request Payout ({fmtCents(liveAvailableCents)})
          </button>
        </div>
      </div>

      {/* Failed Payout Alerts */}
      {failedPayouts.map((fp) => (
        <div
          key={fp.id}
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-rose-200 bg-rose-50 p-4"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div>
              <p className="text-sm font-extrabold text-rose-900">
                Payout Failed ({fmtCents(fp.amount_cents)}) — {fp.failure_code || 'bank_error'}
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-rose-500">{fmtDateTime(fp.created_at)}</p>
              <p className="mt-0.5 text-xs font-medium text-rose-700">
                {fp.friendly_failure_message || 'Your payout could not be completed. Please review your bank details.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {fp.is_retryable ? (
              <button
                onClick={() => setConfirmRetryPayout(fp)}
                className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                Retry Payout
              </button>
            ) : (
              <button
                onClick={handleOpenBankPortal}
                className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                Update Bank Details in Stripe
              </button>
            )}
          </div>
        </div>
      ))}

      {/* Bank Account Settings Card (Stripe-hosted Onboarding) */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
              <Building2 className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold text-slate-900">Bank Account Settings (Stripe Connect)</h2>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${statusBadgeClass(
                    connectAccount?.onboarding_status || 'not_started'
                  )}`}
                >
                  {(connectAccount?.onboarding_status || 'not_started').replace(/_/g, ' ')}
                </span>
              </div>
              <p className="mt-1 text-xs font-medium text-slate-500">
                {connectAccount?.payouts_enabled
                  ? 'Your bank account is verified and automatic daily payouts are enabled (EUR).'
                  : 'Connect and verify your bank account securely via Stripe-hosted onboarding to receive payouts.'}
              </p>
              {connectAccount?.requirements_currently_due && connectAccount.requirements_currently_due.length > 0 && (
                <p className="mt-2 text-xs font-bold text-amber-700">
                  Action required: {connectAccount.requirements_currently_due.join(', ')}
                </p>
              )}
              {connectAccount?.disabled_reason && (
                <p className="mt-1 text-xs font-bold text-rose-700">
                  Restriction reason: {connectAccount.disabled_reason}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!connectAccount?.stripe_account_id || !connectAccount?.details_submitted ? (
              <button
                onClick={handleConnectStripe}
                disabled={actionBusy === 'connect'}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
              >
                {actionBusy === 'connect' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                {connectAccount?.stripe_account_id ? 'Complete Stripe Onboarding' : 'Connect Bank Account'}
              </button>
            ) : (
              <button
                onClick={handleOpenBankPortal}
                disabled={actionBusy === 'portal'}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                {actionBusy === 'portal' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                Update Bank Details (Stripe)
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 4 Streamlined Caregiver Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'Total Earned (Net)',
            sub: `12% fee: ${fmtCents(summary?.platform_fees_deducted_cents || 0)} • Stripe: ${fmtCents(summary?.stripe_fees_deducted_cents || 0)}`,
            value: fmtCents(summary?.total_earnings_cents || 0),
            icon: Euro,
            tone: 'text-emerald-600 bg-emerald-50',
          },
          {
            label: 'Available Balance',
            sub: `Ready for bank payout (min ${fmtCents(minimumPayoutCents)})`,
            value: fmtCents(liveAvailableCents),
            icon: Wallet,
            tone: 'text-blue-600 bg-blue-50',
          },
          {
            label: 'Pending / Clearing',
            sub: (() => {
              const parts: string[] = [];
              if ((summary?.pending_earnings_cents || 0) > 0) parts.push(`Escrow: ${fmtCents(summary?.pending_earnings_cents || 0)}`);
              if (livePendingCents > 0) parts.push(`Clearing: ${fmtCents(livePendingCents)}`);
              if ((summary?.in_transit_payouts_cents || 0) > 0) parts.push(`In transit: ${fmtCents(summary?.in_transit_payouts_cents || 0)}`);
              return parts.length > 0 ? parts.join(' • ') : 'No funds pending or clearing';
            })(),
            value: fmtCents((summary?.pending_earnings_cents || 0) + livePendingCents + (summary?.in_transit_payouts_cents || 0)),
            icon: Clock,
            tone: 'text-amber-600 bg-amber-50',
          },
          {
            label: 'Total Withdrawn',
            sub: 'Paid to your bank account',
            value: fmtCents(summary?.total_withdrawals_cents || 0),
            icon: CheckCircle2,
            tone: 'text-teal-600 bg-teal-50',
          },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{card.label}</span>
              <div className={`rounded-xl p-2 ${card.tone}`}>
                <card.icon className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-black text-slate-900">{card.value}</p>
            <p className="mt-1 text-[11px] font-semibold text-slate-500">{card.sub}</p>
          </div>
        ))}
      </div>

      {/* Live Stripe Clearing Notice */}
      {livePendingCents > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3.5 text-xs text-indigo-950">
          <div className="flex items-start gap-2.5">
            <Info className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed font-medium">
              <strong className="font-extrabold">{fmtCents(livePendingCents)}</strong> is currently clearing on Stripe (standard card settlement period — up to 7 days for first-time accounts, 2–3 business days thereafter).
              {stripeLiveBalance.nextAvailableOn && (
                <>
                  {' '}Estimated availability:{' '}
                  <strong className="font-extrabold text-indigo-700">
                    {new Date(stripeLiveBalance.nextAvailableOn).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </strong>.
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPayoutGuide(true)}
            className="shrink-0 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
          >
            Learn Why →
          </button>
        </div>
      )}

      {/* Earnings Chart */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-extrabold text-slate-900">Earnings Overview</h2>
          <div className="flex flex-wrap items-center gap-2">
            {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setChartPeriod(p)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold capitalize ${
                  chartPeriod === p ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {p}
              </button>
            ))}
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700"
            />
          </div>
        </div>
        {chartBars.length === 0 ? (
          <p className="py-10 text-center text-xs font-semibold text-slate-400">No earnings data for selected range.</p>
        ) : (
          <div className="flex items-end gap-4 border-b border-slate-200/80 pt-6 pb-2 px-2">
            {chartBars.map((b) => (
              <div key={b.label} className="flex flex-1 flex-col items-center gap-2 min-w-[48px]">
                <span className="text-[11px] font-extrabold text-slate-700">{fmtCents(b.cents)}</span>
                <div className="flex h-36 w-full max-w-[52px] items-end justify-center rounded-xl bg-slate-50 p-1">
                  <div
                    className="w-full rounded-lg bg-gradient-to-t from-blue-600 to-indigo-500 shadow-xs transition-all duration-300"
                    style={{ height: `${b.pct}%` }}
                  />
                </div>
                <span className="text-[10px] font-bold text-slate-400">{b.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bookings & Earnings Table */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="mb-4 text-base font-extrabold text-slate-900">Jobs &amp; Booking Earnings Breakdown</h2>
        {earnings.length === 0 ? (
          <p className="py-8 text-center text-xs font-semibold text-slate-400">No paid bookings recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-400">
                  <th className="py-3 pr-3">Booking</th>
                  <th className="py-3 pr-3">Paid Date &amp; Time</th>
                  <th className="py-3 pr-3">Family</th>
                  <th className="py-3 pr-3">Service</th>
                  <th className="py-3 pr-3">Gross</th>
                  <th className="py-3 pr-3">12% Fee</th>
                  <th className="py-3 pr-3">Stripe Fee</th>
                  <th className="py-3 pr-3">Net Earnings</th>
                  <th className="py-3 pr-3">Status</th>
                  <th className="py-3 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {earnings.map((e) => {
                  const b = e.bookings;
                  const fam = Array.isArray(b?.profiles) ? b?.profiles[0] : b?.profiles;
                  const svc = Array.isArray(b?.services) ? b?.services[0] : b?.services;
                  return (
                    <tr key={e.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-3 font-bold text-slate-900">#{e.booking_id.slice(0, 8)}</td>
                      <td className="py-3 pr-3 text-[11px] text-slate-500 whitespace-nowrap">
                        <p className="font-semibold text-slate-700">{fmtDateTime(e.created_at)}</p>
                        {b?.family_approved_at && (
                          <p className="text-[10px] text-emerald-600">Approved: {fmtDateTime(b.family_approved_at)}</p>
                        )}
                      </td>
                      <td className="py-3 pr-3 font-semibold text-slate-700">{fam?.full_name || 'Family'}</td>
                      <td className="py-3 pr-3 font-medium text-slate-600">{svc?.name || 'Care'}</td>
                      <td className="py-3 pr-3 font-bold text-slate-800">{fmtCents(e.gross_amount_cents)}</td>
                      <td className="py-3 pr-3 font-semibold text-rose-600">-{fmtCents(e.platform_fee_cents)}</td>
                      <td className="py-3 pr-3 font-semibold text-rose-600">-{fmtCents(e.stripe_fee_cents)}</td>
                      <td className="py-3 pr-3 font-black text-emerald-700">{fmtCents(e.net_amount_cents)}</td>
                      <td className="py-3 pr-3">
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadgeClass(e.effective_status || e.status)}`}>
                          {(b?.status === 'awaiting_family_approval' && !['transferred', 'paid_out'].includes(e.effective_status || e.status)
                            ? 'Awaiting Family Approval'
                            : (e.effective_status || e.status)
                          ).replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          onClick={() => handleOpenReceipt(e.booking_id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                        >
                          <FileText className="h-3 w-3" />
                          Receipt
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Transaction History */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-extrabold text-slate-900">Transaction History</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={txnSearch}
                onChange={(e) => { setTxnSearch(e.target.value); setPage(1); }}
                placeholder="Search reference or description..."
                className="rounded-xl border border-slate-200 py-1.5 pl-8 pr-3 text-xs font-semibold text-slate-700"
              />
            </div>
            {(['all', 'earnings', 'transfers', 'payouts', 'refunds', 'failed'] as const).map((f) => (
              <button
                key={f}
                onClick={() => { setTxnFilter(f); setPage(1); }}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold capitalize ${
                  txnFilter === f ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {pagedTxns.length === 0 ? (
          <p className="py-8 text-center text-xs font-semibold text-slate-400">No wallet transactions found.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {pagedTxns.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-xs font-bold text-slate-900">{t.description}</p>
                  <p className="text-[11px] font-medium text-slate-400">
                    {new Date(t.created_at).toLocaleString()} {t.stripe_reference_id ? `• ${t.stripe_reference_id}` : ''}
                  </p>
                  {t.failure_message && (
                    <p className="mt-0.5 text-[11px] font-bold text-rose-600">{t.failure_message}</p>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadgeClass(t.status)}`}>
                    {t.status}
                  </span>
                  <span className={`text-sm font-black ${t.direction === 'credit' ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {t.direction === 'credit' ? '+' : '-'}{fmtCents(t.amount_cents)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-bold disabled:opacity-40"
            >
              Prev
            </button>
            <span className="text-xs font-bold text-slate-500">
              Page {page} of {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-bold disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </div>

      {/* Caregiver Payment FAQs */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Payment &amp; Payout FAQs</h2>
            <p className="text-xs font-medium text-slate-500">Common questions about fees, clearing windows, and bank payouts.</p>
          </div>
          <Link href="/how-payments-work" className="text-xs font-bold text-blue-600 hover:underline">
            Full Guide →
          </Link>
        </div>
        <PaymentsFaqAccordion items={CAREGIVER_PAYMENT_FAQS} compact />
      </div>

      {/* Retry Payout Confirmation Modal */}
      {confirmRetryPayout && (
        <ModalPortal>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-black text-slate-900">Confirm Payout Retry</h3>
            <p className="mt-2 text-xs font-medium text-slate-600">
              Retry payout of <strong>{fmtCents(confirmRetryPayout.amount_cents)}</strong>? DomiCare will verify with Stripe that the previous payout did not succeed before issuing a new payout.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setConfirmRetryPayout(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                onClick={() => handleRetryPayout(confirmRetryPayout)}
                disabled={actionBusy === `retry-${confirmRetryPayout.id}`}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
              >
                {actionBusy === `retry-${confirmRetryPayout.id}` ? 'Retrying...' : 'Confirm Retry'}
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Printable Receipt Modal */}
      {receiptData && (
        <ModalPortal>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-black text-slate-900">{receiptData.issuer}</h3>
                <p className="text-[11px] font-bold text-slate-400">Booking #{receiptData.bookingId.slice(0, 8)} • Currency: EUR</p>
              </div>
              <button onClick={() => setReceiptData(null)} className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between"><span className="text-slate-500">Service</span><span className="font-bold">{receiptData.serviceName}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Family</span><span className="font-bold">{receiptData.familyName}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Payment Date</span><span className="font-bold">{new Date(receiptData.paymentDate).toLocaleString()}</span></div>
              <hr className="border-slate-100" />
              <div className="flex justify-between"><span className="text-slate-500">Gross Booking Amount</span><span className="font-bold">{fmtCents(receiptData.grossAmountCents)}</span></div>
              <div className="flex justify-between text-rose-600"><span>DomiCare Commission (12%)</span><span className="font-bold">-{fmtCents(receiptData.platformFeeCents)}</span></div>
              <div className="flex justify-between text-rose-600"><span>Stripe Processing Fee</span><span className="font-bold">-{fmtCents(receiptData.stripeFeeCents)}</span></div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-black text-emerald-700">
                <span>Net Caregiver Earnings</span>
                <span>{fmtCents(receiptData.netCaregiverEarningsCents)}</span>
              </div>
              <hr className="border-slate-100" />
              <div className="flex justify-between text-[11px]"><span className="text-slate-400">PaymentIntent</span><span className="font-mono">{receiptData.paymentIntentId || '—'}</span></div>
              <div className="flex justify-between text-[11px]"><span className="text-slate-400">Transfer Ref</span><span className="font-mono">{receiptData.transferId || 'Pending'}</span></div>
              <div className="flex justify-between text-[11px]"><span className="text-slate-400">Payout Ref / Status</span><span className="font-mono">{receiptData.payoutId || '—'} ({receiptData.payoutStatus})</span></div>
            </div>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              {receiptData.stripeReceiptUrl && (
                <a
                  href={receiptData.stripeReceiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Stripe Receipt
                </a>
              )}
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                <Printer className="h-3.5 w-3.5" />
                Print / Save PDF
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Payout & Wallet Status Help Guide Modal */}
      {showPayoutGuide && (
        <ModalPortal>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                  <HelpCircle className="h-5 w-5 text-blue-600" />
                  How Payouts &amp; Wallet Statuses Work
                </h2>
                <p className="text-xs font-medium text-slate-500 mt-0.5">
                  Understand every stage of your earnings from family payment to your bank account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPayoutGuide(false)}
                className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* 4-Step Lifecycle */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  step: '1. Pending Earnings (Escrow)',
                  tone: 'border-amber-200 bg-amber-50/60',
                  badge: 'text-amber-700',
                  desc: 'The family has paid. Funds are held safely in DomiCare escrow until you mark the job Completed and the family approves.',
                },
                {
                  step: '2. Processing (Stripe Clearing)',
                  tone: 'border-indigo-200 bg-indigo-50/60',
                  badge: 'text-indigo-700',
                  desc: 'Once approved, your net payout is transferred to Stripe Connect. Stripe clears card payments in up to 7 days for first-time accounts (2–3 business days thereafter).',
                },
                {
                  step: '3. Available Balance (Ready)',
                  tone: 'border-blue-200 bg-blue-50/60',
                  badge: 'text-blue-700',
                  desc: `Funds have cleared on Stripe. Automatic daily payouts send them to your bank automatically, or use Request Payout once available balance reaches ${fmtCents(minimumPayoutCents)}.`,
                },
                {
                  step: '4. Total Withdrawals (Paid)',
                  tone: 'border-emerald-200 bg-emerald-50/60',
                  badge: 'text-emerald-700',
                  desc: 'Payouts successfully sent to your connected bank account. Bank arrival typically takes 1–2 business days.',
                },
              ].map((s) => (
                <div key={s.step} className={`rounded-2xl border p-3.5 space-y-1 ${s.tone}`}>
                  <p className={`text-xs font-extrabold ${s.badge}`}>{s.step}</p>
                  <p className="text-[11px] font-medium text-slate-700 leading-relaxed">{s.desc}</p>
                </div>
              ))}
            </div>

            {/* Common Questions */}
            <div className="space-y-2.5 border-t border-slate-100 pt-4">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">Frequently Asked Questions</h3>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                <p className="text-xs font-extrabold text-slate-900">Why is my payment in Processing instead of Available Balance?</p>
                <p className="text-[11px] font-medium text-slate-600 leading-relaxed">
                  Stripe applies a mandatory card-clearing window before funds become withdrawable — up to 7 days for your first payout on a new account, and usually 2–3 business days for subsequent payouts. Neither DomiCare nor manual payout can bypass Stripe&apos;s clearing window.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                <p className="text-xs font-extrabold text-slate-900">Why is the Request Payout button disabled?</p>
                <p className="text-[11px] font-medium text-slate-600 leading-relaxed">
                  Manual payout requires a verified Stripe Connect bank account and an Available Balance of at least <strong>{fmtCents(minimumPayoutCents)}</strong>. Smaller cleared balances are still paid out automatically via Stripe&apos;s daily payout schedule.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                <p className="text-xs font-extrabold text-slate-900">What fees are deducted?</p>
                <p className="text-[11px] font-medium text-slate-600 leading-relaxed">
                  DomiCare deducts a 12% platform commission plus the Stripe card processing fee. Click <strong>Receipt</strong> on any job row to view the exact itemized breakdown.
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowPayoutGuide(false)}
                className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
}
