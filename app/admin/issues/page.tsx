'use client';

import React, { useEffect, useState } from 'react';
import { formatCurrency } from '@/lib/currency';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User,
} from 'lucide-react';

interface AdminIssueItem {
  bookingId: string;
  status: string;
  paymentStatus: string;
  serviceName: string;
  familyName: string;
  familyEmail: string;
  caregiverName: string;
  caregiverEmail: string;
  startDate: string;
  endDate: string;
  location: string;
  visitStatus: string;
  enRouteAt: string | null;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  visitNotes: string;
  lateMinutes: number;
  familyThumbsRating: string | null;
  familyDisputeReason: string;
  penaltyBps: number;
  penaltyAmountCents: number;
  penaltyReason: string;
  penaltyStatus: string;
  grossCents: number;
  platformFeeCents: number;
  stripeFeeCents: number;
  baseNetCents: number;
  penalizedNetCents: number;
  totalAmount: number;
  disputeResolvedAt: string | null;
  disputeResolutionAction: string | null;
  disputeResolutionNote: string;
  isOpen: boolean;
  updatedAt: string;
}

function fmtDateTimeAmPm(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const timePart = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} • ${timePart}`;
}

export default function AdminReportedIssuesPage() {
  const [loading, setLoading] = useState(true);
  const [issues, setIssues] = useState<AdminIssueItem[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [resolvedCount, setResolvedCount] = useState(0);
  const [tab, setTab] = useState<'open' | 'resolved' | 'all'>('open');
  const [notesByBooking, setNotesByBooking] = useState<Record<string, string>>({});
  const [penaltyPctByBooking, setPenaltyPctByBooking] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const getCustomPenaltyPreview = (item: AdminIssueItem) => {
    const raw = penaltyPctByBooking[item.bookingId];
    const defaultPct = Number(((item.penaltyBps || 1000) / 100).toFixed(2));
    const parsed = raw !== undefined && raw.trim() !== '' ? Number(raw) : defaultPct;
    const pct = Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : defaultPct;
    const bps = Math.round(pct * 100);
    const penaltyCents = Math.round((item.grossCents * bps) / 10000);
    const netAfterCents = Math.max(0, item.baseNetCents - penaltyCents);
    return { pct, bps, penaltyCents, netAfterCents, pctLabel: Number(pct.toFixed(2)).toString() };
  };

  const loadIssues = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/issues', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok) {
        setIssues(data.issues || []);
        setOpenCount(data.openCount || 0);
        setResolvedCount(data.resolvedCount || 0);
      } else {
        setBanner({ type: 'error', text: data.error || 'Could not load reported issues.' });
      }
    } catch {
      setBanner({ type: 'error', text: 'Network error while loading reported issues.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadIssues();
  }, []);

  const handleResolve = async (
    item: AdminIssueItem,
    action: 'apply_penalty_and_release' | 'waive_and_release'
  ) => {
    const preview = getCustomPenaltyPreview(item);
    const confirmLabels: Record<typeof action, string> = {
      apply_penalty_and_release: `Apply ${preview.pctLabel}% penalty (${formatCurrency(preview.penaltyCents / 100)}) and release ${formatCurrency(preview.netAfterCents / 100)} to ${item.caregiverName}?`,
      waive_and_release: `Waive penalty and release full payout (${formatCurrency(item.baseNetCents / 100)}) to ${item.caregiverName}?`,
    };
    if (!window.confirm(confirmLabels[action])) return;

    setBusyId(item.bookingId);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/issues/${item.bookingId}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          penaltyPercent: action === 'apply_penalty_and_release' ? preview.pct : 0,
          note: (notesByBooking[item.bookingId] || '').trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        setBanner({
          type: 'error',
          text: data?.error?.message || data?.error || 'Failed to resolve issue.',
        });
      } else {
        setBanner({
          type: 'success',
          text: `Issue #${item.bookingId.slice(0, 8)} resolved (${action.replace(/_/g, ' ')}).`,
        });
        await loadIssues();
      }
    } catch {
      setBanner({ type: 'error', text: 'Network error while resolving issue.' });
    } finally {
      setBusyId(null);
    }
  };

  const filtered = issues.filter((i) => {
    if (tab === 'open') return i.isOpen;
    if (tab === 'resolved') return !i.isOpen;
    return true;
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 flex items-center gap-2.5">
            <ShieldAlert className="h-7 w-7 text-rose-600" />
            Reported Issues &amp; Disputes
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Review family-reported visit issues and late check-in penalties, then decide caregiver payout release.
          </p>
        </div>
        <button
          type="button"
          onClick={loadIssues}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-extrabold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Open Issues</p>
          <p className="mt-1 text-2xl font-black text-rose-900">{openCount}</p>
          <p className="text-[11px] font-semibold text-rose-700/80">Awaiting Admin payout decision</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Resolved Cases</p>
          <p className="mt-1 text-2xl font-black text-emerald-900">{resolvedCount}</p>
          <p className="text-[11px] font-semibold text-emerald-700/80">Penalty applied or waived &amp; released</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Flagged</p>
          <p className="mt-1 text-2xl font-black text-slate-900">{issues.length}</p>
          <p className="text-[11px] font-semibold text-slate-500">All reported &amp; late-penalty bookings</p>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-2xl border p-3.5 text-xs font-bold flex items-center gap-2 ${
            banner.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {banner.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {([
          { id: 'open', label: `Open (${openCount})` },
          { id: 'resolved', label: `Resolved (${resolvedCount})` },
          { id: 'all', label: `All (${issues.length})` },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-xl px-4 py-2 text-xs font-extrabold cursor-pointer transition-all ${
              tab === t.id
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex h-48 flex-col items-center justify-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
          <p className="text-xs font-bold text-slate-500">Loading reported issues...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center space-y-2">
          <ShieldCheck className="h-10 w-10 text-emerald-500 mx-auto" />
          <h3 className="text-base font-black text-slate-900">No Issues Found</h3>
          <p className="text-xs text-slate-500">
            There are no bookings in this category right now.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => (
            <div
              key={item.bookingId}
              className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs space-y-4"
            >
              {/* Top Row */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-black text-slate-900">
                      Booking #{item.bookingId.slice(0, 8)} • {item.serviceName}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase border ${
                        item.isOpen
                          ? 'bg-rose-50 text-rose-700 border-rose-300'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {item.isOpen ? 'Action Needed' : 'Resolved'}
                    </span>
                    {item.lateMinutes > 0 && (
                      <span className="rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-900">
                        Late Check-In (+{item.lateMinutes} min)
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5 text-blue-600" />
                      <strong>Family:</strong> {item.familyName} ({item.familyEmail})
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5 text-emerald-600" />
                      <strong>Caregiver:</strong> {item.caregiverName} ({item.caregiverEmail})
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold text-slate-500">Family Paid</div>
                  <div className="text-lg font-black text-slate-900">
                    {formatCurrency(item.grossCents / 100)}
                  </div>
                </div>
              </div>

              {/* Reported Reason & Handover Notes */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5 space-y-1">
                  <div className="text-[10.5px] font-black uppercase tracking-wider text-rose-800 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Reported Issue / Flag Reason
                  </div>
                  <p className="text-xs text-rose-950 font-medium whitespace-normal break-words">
                    {item.familyDisputeReason || item.penaltyReason || 'Flagged for Admin review.'}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                  <div className="text-[10.5px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 text-blue-600" />
                    Caregiver Visit Timeline &amp; Handover
                  </div>
                  <div className="text-[11px] text-slate-600 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3 w-3 text-slate-400" />
                      <span>Scheduled: {fmtDateTimeAmPm(item.startDate)}</span>
                    </div>
                    {item.checkedInAt && <div>Checked In: {fmtDateTimeAmPm(item.checkedInAt)}</div>}
                    {item.checkedOutAt && <div>Checked Out: {fmtDateTimeAmPm(item.checkedOutAt)}</div>}
                  </div>
                  {item.visitNotes && (
                    <p className="text-xs text-slate-800 italic pt-1 whitespace-normal break-words">
                      &ldquo;{item.visitNotes}&rdquo;
                    </p>
                  )}
                </div>
              </div>

              {/* Payout Breakdown Preview (live-synced with custom penalty %) */}
              {(() => {
                const live = item.isOpen
                  ? getCustomPenaltyPreview(item)
                  : {
                      pct: item.penaltyBps / 100,
                      pctLabel: Number((item.penaltyBps / 100).toFixed(2)).toString(),
                      penaltyCents: item.penaltyAmountCents,
                      netAfterCents: item.penalizedNetCents,
                    };
                return (
                  <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-500">Full Net Payout</div>
                      <div className="font-black text-slate-900">{formatCurrency(item.baseNetCents / 100)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-rose-600">
                        Penalty ({live.pctLabel}%)
                      </div>
                      <div className="font-black text-rose-700">-{formatCurrency(live.penaltyCents / 100)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-emerald-700">Net After Penalty</div>
                      <div className="font-black text-emerald-800">{formatCurrency(live.netAfterCents / 100)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-500">Payment State</div>
                      <div className="font-extrabold text-slate-800 capitalize">{item.paymentStatus.replace(/_/g, ' ')}</div>
                    </div>
                  </div>
                );
              })()}

              {/* Admin Action Panel OR Resolution Record */}
              {item.isOpen ? (() => {
                const live = getCustomPenaltyPreview(item);
                const inputVal =
                  penaltyPctByBooking[item.bookingId] ??
                  Number(((item.penaltyBps || 1000) / 100).toFixed(2)).toString();
                return (
                  <div className="space-y-3 pt-1">
                    {/* Custom Penalty % Control */}
                    <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="text-[11px] font-black text-amber-950">
                          Custom Penalty % (Case-Specific)
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[5, 10, 15, 20, 25].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                setPenaltyPctByBooking((prev) => ({
                                  ...prev,
                                  [item.bookingId]: String(preset),
                                }))
                              }
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold border cursor-pointer transition-all ${
                                Math.abs(live.pct - preset) < 0.01
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-white text-slate-700 border-amber-200 hover:bg-amber-100'
                              }`}
                            >
                              {preset}%
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <label
                          htmlFor={`penalty-${item.bookingId}`}
                          className="text-[11px] font-bold text-slate-700"
                        >
                          Custom %:
                        </label>
                        <input
                          id={`penalty-${item.bookingId}`}
                          type="number"
                          min={0}
                          max={100}
                          step={0.5}
                          value={inputVal}
                          onChange={(e) =>
                            setPenaltyPctByBooking((prev) => ({
                              ...prev,
                              [item.bookingId]: e.target.value,
                            }))
                          }
                          className="w-20 rounded-xl border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-black text-slate-900 focus:border-amber-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <input
                      type="text"
                      value={notesByBooking[item.bookingId] || ''}
                      onChange={(e) =>
                        setNotesByBooking((prev) => ({ ...prev, [item.bookingId]: e.target.value }))
                      }
                      placeholder="Optional admin resolution note (shared with Family & Caregiver)..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        disabled={busyId === item.bookingId}
                        onClick={() => handleResolve(item, 'apply_penalty_and_release')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-2.5 text-xs font-extrabold text-white cursor-pointer disabled:opacity-60"
                      >
                        {busyId === item.bookingId ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        )}
                        Apply {live.pctLabel}% Penalty &amp; Release ({formatCurrency(live.netAfterCents / 100)})
                      </button>

                      <button
                        type="button"
                        disabled={busyId === item.bookingId}
                        onClick={() => handleResolve(item, 'waive_and_release')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-extrabold text-white cursor-pointer disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Waive Penalty &amp; Release Full ({formatCurrency(item.baseNetCents / 100)})
                      </button>
                    </div>
                  </div>
                );
              })() : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 space-y-1">
                  <div className="font-black flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Resolved ({(item.disputeResolutionAction || item.penaltyStatus).replace(/_/g, ' ')})
                    {item.disputeResolvedAt ? ` • ${fmtDateTimeAmPm(item.disputeResolvedAt)}` : ''}
                  </div>
                  {item.disputeResolutionNote && (
                    <p className="text-slate-700 whitespace-normal break-words">{item.disputeResolutionNote}</p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
