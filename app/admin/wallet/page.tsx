'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useCareConnect } from '@/context/useCareConnect';
import ModalPortal from '@/components/ModalPortal';
import PaymentsFaqAccordion, { ADMIN_WALLET_FAQS } from '@/components/PaymentsFaqAccordion';
import {
  Euro,
  TrendingUp,
  Users,
  AlertTriangle,
  Download,
  Printer,
  Search,
  RefreshCw,
  Loader2,
  ShieldAlert,
  ArrowUpRight,
  Settings,
  CheckCircle2,
  HelpCircle,
  X,
} from 'lucide-react';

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

const statusBadge = (status: string) => {
  const s = (status || '').toLowerCase();
  if (['verified', 'paid', 'completed', 'transferred', 'created'].includes(s)) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  if (['pending', 'in_transit', 'verification_pending', 'onboarding_pending', 'awaiting_family_approval'].includes(s)) {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  if (['failed', 'restricted', 'disabled', 'action_required', 'disputed', 'refunded'].includes(s)) {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  return 'bg-slate-100 text-slate-600 border-slate-200';
};

export default function AdminWalletPage() {
  const { realtimeVersion } = useCareConnect();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [rangePreset, setRangePreset] = useState<'all' | 'today' | 'week' | 'month' | 'year' | 'custom'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [feePolicy, setFeePolicy] = useState<'caregiver_bears' | 'platform_absorbs'>('caregiver_bears');
  const [minPayoutEUR, setMinPayoutEUR] = useState('50');
  const [penaltyPercent, setPenaltyPercent] = useState('10');
  const [lateGraceMins, setLateGraceMins] = useState('15');
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showAdminGuide, setShowAdminGuide] = useState(false);
  const [adminGuideTab, setAdminGuideTab] = useState<'overview' | 'faqs'>('overview');

  const computeDates = (preset: typeof rangePreset) => {
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    if (preset === 'today') return { from: todayStr, to: todayStr };
    if (preset === 'week') {
      const w = new Date(now);
      w.setDate(now.getDate() - 7);
      return { from: w.toISOString().slice(0, 10), to: todayStr };
    }
    if (preset === 'month') {
      const m = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: m.toISOString().slice(0, 10), to: todayStr };
    }
    if (preset === 'year') {
      const y = new Date(now.getFullYear(), 0, 1);
      return { from: y.toISOString().slice(0, 10), to: todayStr };
    }
    if (preset === 'custom') return { from: fromDate, to: toDate };
    return { from: '', to: '' };
  };

  const loadAdminWallet = async (overridePreset?: typeof rangePreset) => {
    try {
      setLoading(true);
      setError(null);
      const { from, to } = computeDates(overridePreset ?? rangePreset);
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);

      const res = await fetch(`/api/admin/wallet?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load admin wallet');
      setData(json);
      if (json.policy) {
        setFeePolicy(json.policy.stripe_fee_policy || 'caregiver_bears');
        setMinPayoutEUR(String(Math.round((json.policy.minimum_payout_cents || 5000) / 100)));
        setPenaltyPercent(String(Math.round((json.policy.penalty_bps ?? 1000) / 100)));
        setLateGraceMins(String(json.policy.late_grace_minutes ?? 15));
      }
    } catch (err: any) {
      setError(err?.message || 'Could not load admin wallet');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdminWallet();
  }, [realtimeVersion]);

  const handleSavePolicy = async () => {
    try {
      setSavingPolicy(true);
      const res = await fetch('/api/admin/wallet/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stripe_fee_policy: feePolicy,
          minimum_payout_cents: Math.max(100, Math.round(Number(minPayoutEUR || 50) * 100)),
          penalty_bps: Math.min(5000, Math.max(0, Math.round(Number(penaltyPercent || 10) * 100))),
          late_grace_minutes: Math.min(120, Math.max(0, Math.round(Number(lateGraceMins || 15)))),
        }),
      });
      if (res.ok) {
        setToast('Platform financial policy saved.');
        setTimeout(() => setToast(null), 4000);
        await loadAdminWallet();
      }
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleDownloadCsv = () => {
    const { from, to } = computeDates(rangePreset);
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    if (statusFilter !== 'all') qs.set('paymentStatus', statusFilter);
    window.location.href = `/api/admin/wallet/export?${qs.toString()}`;
  };

  const filteredCaregivers = useMemo(() => {
    const rows = data?.caregivers || [];
    if (!search.trim()) return rows;
    const q = search.toLowerCase();
    return rows.filter(
      (c: any) =>
        (c.fullName || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.stripeAccountId || '').toLowerCase().includes(q)
    );
  }, [data, search]);

  const filteredBookings = useMemo(() => {
    const rows = data?.recentBookings || [];
    return rows.filter((b: any) => {
      if (statusFilter !== 'all' && b.payment_status !== statusFilter && b.status !== statusFilter) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const fam = Array.isArray(b.profiles) ? b.profiles[0]?.full_name : b.profiles?.full_name;
        const cg = Array.isArray(b.caregiver_profiles)
          ? b.caregiver_profiles[0]?.profiles?.full_name
          : b.caregiver_profiles?.profiles?.full_name;
        return (
          b.id.toLowerCase().includes(q) ||
          (fam || '').toLowerCase().includes(q) ||
          (cg || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data, search, statusFilter]);

  if (loading && !data) {
    return (
      <div className="flex h-[65vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-9 w-9 animate-spin text-blue-600" />
        <p className="text-sm font-bold text-slate-500">Loading Admin Financial Wallet...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
        <AlertTriangle className="mx-auto mb-2 h-8 w-8 text-rose-600" />
        <p className="font-bold text-rose-800">{error}</p>
      </div>
    );
  }

  const ov = data?.overview || {};

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-12">
      {toast && (
        <div className="fixed right-5 top-5 z-50 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800 shadow-lg">
          <CheckCircle2 className="h-4 w-4" />
          <span>{toast}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900">Admin Marketplace Wallet</h1>
          <p className="text-sm font-medium text-slate-500">
            Consolidated EUR ledger: 12% platform commissions, Stripe Connect payouts, refunds &amp; disputes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAdminGuide(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Admin Wallet Guide
          </button>
          <button
            onClick={() => loadAdminWallet()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Report
          </button>
        </div>
      </div>

      {/* Date Range Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'today', 'week', 'month', 'year', 'custom'] as const).map((preset) => (
            <button
              key={preset}
              onClick={() => {
                setRangePreset(preset);
                if (preset !== 'custom') loadAdminWallet(preset);
              }}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold capitalize ${
                rangePreset === preset ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {preset === 'all' ? 'All Time' : preset === 'week' ? 'This Week' : preset === 'month' ? 'This Month' : preset === 'year' ? 'This Year' : preset}
            </button>
          ))}
          {rangePreset === 'custom' && (
            <div className="flex items-center gap-2">
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-xl border border-slate-200 px-2.5 py-1 text-xs" />
              <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-xl border border-slate-200 px-2.5 py-1 text-xs" />
              <button onClick={() => loadAdminWallet('custom')} className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white">Apply</button>
            </div>
          )}
          {(data?.appliedRange?.from || data?.appliedRange?.to) && (
            <span className="text-[11px] font-semibold text-slate-500 ml-1">
              {data.appliedRange.from || 'Start'} → {data.appliedRange.to || 'Today'}
            </span>
          )}
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search caregiver, family, booking..."
            className="rounded-xl border border-slate-200 py-1.5 pl-8 pr-3 text-xs font-semibold"
          />
        </div>
      </div>

      {/* 6 Streamlined Admin Overview KPI Cards (3x2) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[
          {
            label: 'Total Booking Revenue',
            sub: `${ov.activeBookingsCount ?? 0} active paid bookings (excl. refunds)`,
            val: fmtCents(ov.totalBookingRevenueCents),
          },
          {
            label: 'Platform Revenue (12%)',
            sub: 'DomiCare net share after platform-borne fees',
            val: fmtCents(ov.netPlatformRevenueCents ?? ov.totalPlatformCommissionCents),
            accent: 'text-blue-700',
          },
          {
            label: 'Caregiver Earnings',
            sub: 'Net after 12% & caregiver Stripe fees',
            val: fmtCents(ov.totalCaregiverEarningsCents),
            accent: 'text-emerald-700',
          },
          {
            label: 'In Escrow (Pending)',
            sub: 'Paid jobs awaiting approval or transfer',
            val: fmtCents(ov.activeEscrowCents || 0),
            accent: 'text-amber-700',
          },
          {
            label: 'Paid to Banks',
            sub: 'Settled in selected range (by payout date)',
            val: fmtCents(ov.totalBankPayoutsCents),
            accent: 'text-teal-700',
          },
          {
            label: 'Stripe Fees',
            sub: 'Actual card processing fees',
            val: fmtCents(ov.totalStripeFeesCents),
          },
        ].map((c) => (
          <div key={c.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{c.label}</p>
            <p className={`mt-2 text-2xl font-black ${c.accent || 'text-slate-900'}`}>{c.val}</p>
            <p className="mt-1 text-[11px] font-semibold text-slate-500">{c.sub}</p>
          </div>
        ))}
      </div>

      {/* Policy Settings */}
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl bg-slate-100 p-2.5 text-slate-700">
            <Settings className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">Marketplace Fee &amp; Payout Policy</h2>
            <p className="text-xs text-slate-500">12% fixed platform commission; configure Stripe processing fee bearer and minimum payout.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={feePolicy}
            onChange={(e) => setFeePolicy(e.target.value as any)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-800"
          >
            <option value="caregiver_bears">Caregiver Bears Stripe Fee</option>
            <option value="platform_absorbs">Platform Absorbs Stripe Fee</option>
          </select>
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-slate-500">Min Payout €</span>
            <input
              type="number"
              min={1}
              value={minPayoutEUR}
              onChange={(e) => setMinPayoutEUR(e.target.value)}
              className="w-20 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-slate-500">Penalty %</span>
            <input
              type="number"
              min={0}
              max={50}
              value={penaltyPercent}
              onChange={(e) => setPenaltyPercent(e.target.value)}
              className="w-16 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-slate-500">Late Grace (m)</span>
            <input
              type="number"
              min={0}
              max={120}
              value={lateGraceMins}
              onChange={(e) => setLateGraceMins(e.target.value)}
              className="w-16 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-bold"
            />
          </div>
          <button
            onClick={handleSavePolicy}
            disabled={savingPolicy}
            className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
          >
            {savingPolicy ? 'Saving...' : 'Save Policy'}
          </button>
        </div>
      </div>

      {/* Failed Payouts & Disputes Monitor */}
      {(data?.failedPayouts?.length > 0 || data?.disputesAndRefunds?.length > 0) && (
        <div className="rounded-3xl border border-rose-200 bg-rose-50/70 p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-rose-900">
            <ShieldAlert className="h-4 w-4" />
            Financial Alerts: Failed Payouts ({data.failedPayouts.length}) &amp; Refunds/Disputes ({data.disputesAndRefunds.length})
          </h2>
          <div className="space-y-2">
            {data.failedPayouts.map((fp: any) => (
              <div key={fp.id} className="flex flex-wrap items-center justify-between rounded-xl bg-white p-3 text-xs">
                <div>
                  <span className="font-bold text-slate-800">
                    Payout {fp.stripe_payout_id} ({fmtCents(fp.amount_cents)}) — {fp.failure_code || 'failed'}
                  </span>
                  <p className="text-[11px] font-medium text-slate-400">{fmtDateTime(fp.created_at)}</p>
                </div>
                <Link href={`/admin/wallet/caregivers/${fp.caregiver_id}`} className="font-bold text-blue-600 hover:underline">
                  Inspect Caregiver →
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Caregivers Wallet Table */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="mb-4 flex items-center gap-2 text-base font-extrabold text-slate-900">
          <Users className="h-5 w-5 text-blue-600" />
          Caregivers Wallet Management
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-400">
                <th className="py-3 pr-3">Caregiver</th>
                <th className="py-3 pr-3">Stripe ID</th>
                <th className="py-3 pr-3">Onboarding</th>
                <th className="py-3 pr-3">Jobs</th>
                <th className="py-3 pr-3">Revenue</th>
                <th className="py-3 pr-3">Net Earned</th>
                <th className="py-3 pr-3">Pending</th>
                <th className="py-3 pr-3">Withdrawn</th>
                <th className="py-3 pr-3">Available</th>
                <th className="py-3 pr-3">Last Activity</th>
                <th className="py-3 pr-3">Failed</th>
                <th className="py-3 text-right">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCaregivers.map((c: any) => (
                <tr key={c.caregiverId} className="hover:bg-slate-50/70">
                  <td className="py-3 pr-3">
                    <p className="font-bold text-slate-900">{c.fullName}</p>
                    <p className="text-[11px] text-slate-400">{c.email}</p>
                  </td>
                  <td className="py-3 pr-3 font-mono text-[11px] text-slate-600">{c.stripeAccountId || '—'}</td>
                  <td className="py-3 pr-3">
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadge(c.onboardingStatus)}`}>
                      {c.onboardingStatus.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="py-3 pr-3 font-bold">{c.totalJobs}</td>
                  <td className="py-3 pr-3 font-bold">{fmtCents(c.totalRevenueCents)}</td>
                  <td className="py-3 pr-3 font-bold text-emerald-700">{fmtCents(c.totalEarningsCents)}</td>
                  <td className="py-3 pr-3 font-semibold text-amber-700">{fmtCents(c.pendingEarningsCents)}</td>
                  <td className="py-3 pr-3 font-semibold">{fmtCents(c.totalWithdrawalsCents)}</td>
                  <td className="py-3 pr-3 font-black text-blue-700">{fmtCents(c.availableBalanceCents)}</td>
                  <td className="py-3 pr-3 text-[11px] font-medium text-slate-500 whitespace-nowrap">{fmtDateTime(c.lastActivityAt)}</td>
                  <td className="py-3 pr-3 font-bold text-rose-600">{c.failedPayoutsCount}</td>
                  <td className="py-3 text-right">
                    <Link
                      href={`/admin/wallet/caregivers/${c.caregiverId}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      Details
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bookings Financial Explorer */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
            <TrendingUp className="h-5 w-5 text-emerald-600" />
            Bookings Payment Breakdown
          </h2>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700"
          >
            <option value="all">All Payment Statuses</option>
            <option value="paid">Paid</option>
            <option value="transferred">Transferred</option>
            <option value="payout_pending">Payout Pending</option>
            <option value="refunded">Refunded</option>
            <option value="unpaid">Unpaid</option>
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-400">
                <th className="py-3 pr-3">Booking</th>
                <th className="py-3 pr-3">Date &amp; Time</th>
                <th className="py-3 pr-3">Family</th>
                <th className="py-3 pr-3">Caregiver</th>
                <th className="py-3 pr-3">Gross</th>
                <th className="py-3 pr-3">12% Fee</th>
                <th className="py-3 pr-3">Stripe Fee</th>
                <th className="py-3 pr-3">Net Caregiver</th>
                <th className="py-3 pr-3">Booking Status</th>
                <th className="py-3">Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredBookings.slice(0, 50).map((b: any) => {
                const fam = Array.isArray(b.profiles) ? b.profiles[0]?.full_name : b.profiles?.full_name;
                const cg = Array.isArray(b.caregiver_profiles)
                  ? b.caregiver_profiles[0]?.profiles?.full_name
                  : b.caregiver_profiles?.profiles?.full_name;
                return (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 font-bold">#{b.id.slice(0, 8)}</td>
                    <td className="py-2.5 pr-3 text-[11px] text-slate-500 whitespace-nowrap">
                      <p className="font-semibold text-slate-700">{fmtDateTime(b.created_at)}</p>
                      {b.family_approved_at && (
                        <p className="text-[10px] text-emerald-600">Approved: {fmtDateTime(b.family_approved_at)}</p>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">{fam || 'Family'}</td>
                    <td className="py-2.5 pr-3">{cg || 'Caregiver'}</td>
                    <td className="py-2.5 pr-3 font-bold">€{Number(b.total_amount || 0).toFixed(2)}</td>
                    <td className="py-2.5 pr-3 text-blue-700 font-semibold">€{Number(b.platform_fee || 0).toFixed(2)}</td>
                    <td className="py-2.5 pr-3 text-rose-600 font-semibold">€{Number(b.stripe_fee || 0).toFixed(2)}</td>
                    <td className="py-2.5 pr-3 text-emerald-700 font-bold">€{Number(b.caregiver_payout || 0).toFixed(2)}</td>
                    <td className="py-2.5 pr-3">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadge(b.status)}`}>
                        {b.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-2.5">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadge(b.payment_status)}`}>
                        {b.payment_status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {/* Admin Internal Wallet Guide Modal (Not Public) */}
      {showAdminGuide && (
        <ModalPortal>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
            <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-lg font-black text-slate-900">Admin Wallet Guide &amp; FAQs (Internal)</h3>
                  <p className="text-xs font-medium text-slate-500">KPI formulas, date filter behavior, and internal troubleshooting FAQs.</p>
                </div>
                <button onClick={() => setShowAdminGuide(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="mt-4 flex items-center gap-2 border-b border-slate-100 pb-3">
                <button
                  type="button"
                  onClick={() => setAdminGuideTab('overview')}
                  className={`rounded-xl px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                    adminGuideTab === 'overview' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Overview &amp; Formulas
                </button>
                <button
                  type="button"
                  onClick={() => setAdminGuideTab('faqs')}
                  className={`rounded-xl px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                    adminGuideTab === 'faqs' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Admin FAQs ({ADMIN_WALLET_FAQS.length})
                </button>
              </div>
              {adminGuideTab === 'overview' ? (
                <div className="mt-4 space-y-4 text-xs text-slate-700">
                  <div className="rounded-2xl bg-slate-50 p-4 space-y-2">
                    <p className="font-extrabold text-slate-900">6 KPI Card Formulas (Active = excl. refunded &amp; disputed)</p>
                    <ul className="list-disc pl-4 space-y-1">
                      <li><strong>Total Booking Revenue:</strong> Gross paid bookings (<code>caregiver_earnings.created_at</code>).</li>
                      <li><strong>Platform Revenue (12%):</strong> 12% commission minus platform-borne Stripe fees.</li>
                      <li><strong>Caregiver Earnings:</strong> Strict formula <code>Gross − 12% − caregiver Stripe fee</code>.</li>
                      <li><strong>In Escrow (Pending):</strong> Active paid jobs not yet transferred to Stripe Connect.</li>
                      <li><strong>Paid to Banks:</strong> Settled Stripe payouts (<code>stripe_payouts.created_at</code>).</li>
                      <li><strong>Stripe Fees:</strong> Actual card processing fees from Stripe BalanceTransaction.</li>
                    </ul>
                  </div>
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-1">
                    <p className="font-extrabold text-amber-900">Why &ldquo;This Week&rdquo; can show €0.00 Revenue and a Paid to Banks amount</p>
                    <p className="text-amber-800">
                      Bookings are filtered by <strong>payment date</strong> (<code>earnings.created_at</code>), while bank payouts are filtered by <strong>payout settlement date</strong> (<code>payouts.created_at</code>). If a booking was paid last week and its bank payout settled this week, it appears in Paid to Banks this week.
                    </p>
                  </div>
                  <div className="rounded-2xl bg-blue-50 border border-blue-200 p-4 space-y-1">
                    <p className="font-extrabold text-blue-900">Policy Settings Note</p>
                    <p className="text-blue-800">
                      You can configure <strong>Stripe Fee Bearer</strong> and <strong>Minimum Payout (€)</strong> from this page for future bookings.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mt-4">
                  <PaymentsFaqAccordion items={ADMIN_WALLET_FAQS} compact />
                </div>
              )}
              <div className="mt-5 flex justify-end">
                <button
                  onClick={() => setShowAdminGuide(false)}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer"
                >
                  Close Guide
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
