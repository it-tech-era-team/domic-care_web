'use client';

import React, { useState } from 'react';
import {
  Navigation,
  LogIn,
  LogOut,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ThumbsUp,
  ThumbsDown,
  Star,
  FileText,
  Loader2,
} from 'lucide-react';
import { Booking } from '@/context/useCareConnect';

interface VisitTrackingPanelProps {
  booking: Booking;
  role: 'user' | 'caregiver' | 'admin';
  onUpdated: () => Promise<void> | void;
}

const STEPS = [
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'en_route', label: 'En Route' },
  { key: 'checked_in', label: 'Checked In' },
  { key: 'checked_out', label: 'Checked Out' },
] as const;

function fmtDateTime(iso?: string | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const datePart = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const timePart = d.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    return `${datePart} • ${timePart}`;
  } catch {
    return '';
  }
}

export default function VisitTrackingPanel({
  booking,
  role,
  onUpdated,
}: VisitTrackingPanelProps) {
  const [handoverNotes, setHandoverNotes] = useState(booking.visitNotes || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Family completion feedback state (rating + like/dislike + comment)
  const [thumbs, setThumbs] = useState<'like' | 'dislike'>('like');
  const [stars, setStars] = useState<number>(5);
  const [feedbackNote, setFeedbackNote] = useState('');

  const visitStatus = booking.visitStatus || 'scheduled';
  const stepIndex = Math.max(
    0,
    STEPS.findIndex((s) => s.key === visitStatus)
  );

  const isDisputed =
    booking.paymentStatus === 'disputed' || Boolean(booking.familyDisputeReason?.trim());
  const isConfirmedPaid = booking.status === 'accepted' && booking.paymentStatus === 'paid';
  const showTracker =
    isConfirmedPaid ||
    isDisputed ||
    booking.status === 'awaiting_family_approval' ||
    (booking.status === 'completed' &&
      (visitStatus !== 'scheduled' || Boolean(booking.visitNotes) || (booking.lateMinutes || 0) > 0));

  if (!showTracker) return null;

  const triggerVisitAction = async (action: 'en_route' | 'check_in' | 'check_out') => {
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch(`/api/bookings/${booking.id}/visit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          visitNotes: action === 'check_out' ? handoverNotes.trim() : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) {
        setError(json?.error?.message || json?.error || 'Could not update visit status.');
        return;
      }
      await onUpdated();
    } catch {
      setError('Network error while updating visit status.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFamilyDecision = async (action: 'approve_completion' | 'report_issue') => {
    setError('');
    if (action === 'report_issue' && !feedbackNote.trim()) {
      setError('Please describe the issue before submitting your report.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/bookings/${booking.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          thumbsRating: action === 'report_issue' ? 'dislike' : thumbs,
          rating: action === 'approve_completion' ? stars : undefined,
          comment: feedbackNote.trim() || undefined,
          reason:
            action === 'report_issue'
              ? feedbackNote.trim() || 'Family reported an issue during visit completion.'
              : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json?.error || 'Could not submit completion decision.');
        return;
      }
      await onUpdated();
    } catch {
      setError('Network error while submitting feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminPenalty = async (decision: 'apply' | 'waive') => {
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch(`/api/bookings/${booking.id}/visit`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) {
        setError(json?.error?.message || json?.error || 'Could not update penalty status.');
        return;
      }
      await onUpdated();
    } catch {
      setError('Network error while updating penalty.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3 max-w-xl text-xs">
      {/* Header & Stepper */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-blue-600" />
          Visit Tracking
        </span>
        {(booking.lateMinutes || 0) > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-900">
            <AlertTriangle className="h-3 w-3" />
            Late Check-In (+{booking.lateMinutes} min)
          </span>
        )}
      </div>

      {/* 4-Step Visual Progress (Date + 12-hour AM/PM, zero truncation) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {STEPS.map((s, idx) => {
          const done = idx <= stepIndex;
          const timeStamp =
            s.key === 'scheduled'
              ? fmtDateTime(booking.startDate)
              : s.key === 'en_route'
              ? fmtDateTime(booking.enRouteAt)
              : s.key === 'checked_in'
              ? fmtDateTime(booking.checkedInAt)
              : s.key === 'checked_out'
              ? fmtDateTime(booking.checkedOutAt)
              : '';
          return (
            <div
              key={s.key}
              className={`rounded-xl border px-2.5 py-2 text-left ${
                done
                  ? 'border-blue-300 bg-blue-50 text-blue-900'
                  : 'border-slate-200 bg-white text-slate-400'
              }`}
            >
              <div className="text-[10.5px] font-extrabold break-words">{s.label}</div>
              {timeStamp && <div className="text-[9.5px] font-semibold text-blue-700 mt-0.5 break-words">{timeStamp}</div>}
            </div>
          );
        })}
      </div>

      {/* Handover Notes Display */}
      {booking.visitNotes && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 space-y-0.5">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 flex items-center gap-1">
            <FileText className="h-3 w-3" />
            Visit Handover Log
          </div>
          <p className="text-xs text-slate-700">{booking.visitNotes}</p>
        </div>
      )}

      {/* Penalty Notice Banner */}
      {booking.penaltyStatus && booking.penaltyStatus !== 'none' && (
        <div
          className={`rounded-xl border p-2.5 space-y-1.5 ${
            booking.penaltyStatus === 'applied'
              ? 'border-rose-300 bg-rose-50 text-rose-900'
              : booking.penaltyStatus === 'waived'
              ? 'border-slate-200 bg-slate-100 text-slate-600'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-black flex items-center gap-1">
              <AlertTriangle className="h-3.5 w-3.5" />
              Penalty ({booking.penaltyStatus.replace('_', ' ')}): €
              {((booking.penaltyAmountCents || 0) / 100).toFixed(2)}
              {booking.penaltyBps ? ` (${(booking.penaltyBps / 100).toFixed(0)}%)` : ''}
            </span>
            {role === 'admin' && booking.penaltyStatus === 'pending_review' && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleAdminPenalty('apply')}
                  className="rounded-lg bg-rose-600 px-2.5 py-1 text-[10px] font-extrabold text-white hover:bg-rose-700 cursor-pointer"
                >
                  Apply Penalty
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleAdminPenalty('waive')}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Waive
                </button>
              </div>
            )}
          </div>
          {booking.penaltyReason && <p className="text-[11px]">{booking.penaltyReason}</p>}
        </div>
      )}

      {/* Caregiver Live Visit Controls */}
      {role === 'caregiver' && isConfirmedPaid && (
        <div className="space-y-2 pt-1">
          {visitStatus === 'scheduled' && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => triggerVisitAction('en_route')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Navigation className="h-3.5 w-3.5" />}
                On My Way (En Route)
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => triggerVisitAction('check_in')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-extrabold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" />
                Check In Now
              </button>
            </div>
          )}

          {visitStatus === 'en_route' && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => triggerVisitAction('check_in')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogIn className="h-3.5 w-3.5" />}
              Check In (Start Visit)
            </button>
          )}

          {visitStatus === 'checked_in' && (
            <div className="space-y-2">
              <textarea
                rows={2}
                value={handoverNotes}
                onChange={(e) => setHandoverNotes(e.target.value)}
                placeholder="Add visit handover notes (care tasks completed, medication reminders, patient status)..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={submitting}
                onClick={() => triggerVisitAction('check_out')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
              >
                {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
                Check Out &amp; Submit Handover Log
              </button>
            </div>
          )}
        </div>
      )}

      {/* Locked Reported Issue / Admin Review Banner */}
      {isDisputed && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 space-y-1.5 text-rose-900">
          <div className="flex items-center gap-1.5 text-[11.5px] font-black">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
            <span>
              {booking.disputeResolvedAt
                ? 'Reported Issue Resolved by Admin'
                : 'Issue Reported — Under Admin Review'}
            </span>
          </div>
          {booking.familyDisputeReason && (
            <p className="text-[11.5px] text-rose-800 whitespace-normal break-words">
              <strong>Reported Reason:</strong> {booking.familyDisputeReason}
            </p>
          )}
          {booking.disputeResolutionNote && (
            <p className="text-[11px] text-slate-700 bg-white/80 rounded-lg px-2.5 py-1.5 border border-rose-200 whitespace-normal break-words">
              <strong>Admin Resolution:</strong> {booking.disputeResolutionNote}
            </p>
          )}
          {!booking.disputeResolvedAt && (
            <p className="text-[10.5px] font-semibold text-rose-700">
              Our support admin team is reviewing this case and will handle the final payout or refund decision.
            </p>
          )}
        </div>
      )}

      {/* Family Completion Rating + Like / Dislike + Issue Report (Hidden once disputed) */}
      {role === 'user' && booking.status === 'awaiting_family_approval' && !isDisputed && (
        <div className="rounded-xl border border-blue-200 bg-white p-3 space-y-2.5">
          <div className="text-[11px] font-black text-slate-900">
            Review Visit &amp; Confirm Completion
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            {/* Star rating */}
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setStars(n)}
                  className="p-0.5 cursor-pointer"
                >
                  <Star
                    className={`h-4.5 w-4.5 ${
                      n <= stars ? 'fill-amber-400 text-amber-500' : 'text-slate-300'
                    }`}
                  />
                </button>
              ))}
            </div>

            {/* Like / Dislike */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setThumbs('like')}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                  thumbs === 'like'
                    ? 'border-emerald-400 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <ThumbsUp className="h-3.5 w-3.5" />
                Like
              </button>
              <button
                type="button"
                onClick={() => setThumbs('dislike')}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                  thumbs === 'dislike'
                    ? 'border-rose-400 bg-rose-50 text-rose-800'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <ThumbsDown className="h-3.5 w-3.5" />
                Dislike
              </button>
            </div>
          </div>

          <input
            type="text"
            value={feedbackNote}
            onChange={(e) => setFeedbackNote(e.target.value)}
            placeholder={
              thumbs === 'dislike'
                ? 'Describe the issue for Admin review...'
                : 'Optional feedback comment (required if reporting an issue)...'
            }
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
          />

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleFamilyDecision('approve_completion')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Mark as Complete
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleFamilyDecision('report_issue')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-extrabold text-rose-700 hover:bg-rose-100 disabled:opacity-60 cursor-pointer"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Report Issue
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700">
          {error}
        </div>
      )}
    </div>
  );
}
