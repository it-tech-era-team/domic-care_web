'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useCareConnect, Booking } from '@/context/useCareConnect';
import StripePaymentModal from '@/components/StripePaymentModal';
import { formatCurrency } from '@/lib/currency';
import { formatBookingDateRange, formatBookingTimeRange } from '@/lib/booking-date';
import StructuredAddressView from '@/components/StructuredAddressView';
import CareRecipientSummaryCard from '@/components/CareRecipientSummaryCard';
import VisitTrackingPanel from '@/components/VisitTrackingPanel';
import {
  Calendar, Clock, Star, AlertTriangle, CheckCircle2, MapPin,
  XCircle, ChevronRight, MessageSquare, CalendarDays, X, Check, CreditCard, ShieldCheck, Loader2
} from 'lucide-react';

export default function UserBookings() {
  const router = useRouter();
  const { currentUser, bookings, refreshData, updateBookingStatus, approveJobCompletion, reportJobIssue, createConversation, submitReview } = useCareConnect();
  const [approvingId, setApprovingId] = useState<string | null>(null);

  // Tab State
  const [activeTab, setActiveTab] = useState<'all' | 'pending' | 'awaiting_payment' | 'accepted' | 'completed' | 'cancelled'>('all');
  
  // Payment modal state
  const [payBooking, setPayBooking] = useState<Booking | null>(null);

  // Rating modal state
  const [reviewBooking, setReviewBooking] = useState<Booking | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [cancellingBookingId, setCancellingBookingId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!currentUser) {
    return (
      <div className="flex flex-col h-[60vh] items-center justify-center space-y-4 bg-slate-50">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
        <p className="text-sm font-bold text-slate-500">Loading your bookings...</p>
      </div>
    );
  }

  const userBookings = bookings.filter(b => b.userId === currentUser.id);

  const filteredBookings = useMemo(() => {
    return userBookings.filter(b => {
      if (activeTab === 'all') return true;
      if (activeTab === 'cancelled') return b.status === 'cancelled' || b.status === 'rejected';
      return b.status === activeTab;
    });
  }, [userBookings, activeTab]);

  const formatDate = (isoString: string) => {
    const d = new Date(isoString);
    return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  };

  const formatTime = (isoString: string) => {
    const d = new Date(isoString);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewBooking || isSubmittingReview) return;
    setIsSubmittingReview(true);
    const success = await submitReview(reviewBooking.id, rating, comment);
    setIsSubmittingReview(false);
    if (success) {
      setReviewBooking(null);
      setComment('');
    }
  };

  const handleCancelRequest = async (bookingId: string) => {
    if (!confirm("Are you sure you want to cancel this request?")) return;
    setCancellingBookingId(bookingId);
    await updateBookingStatus(bookingId, 'cancelled');
    setCancellingBookingId(null);
  };

  const handlePaymentSuccess = async () => {
    setPayBooking(null);
    if (refreshData) {
      await refreshData();
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-12 animate-fade-in">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-8">
        
        {/* Title */}
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            My Care Appointments & Bookings
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Track status, make secure card payments, chat with caregivers, and leave feedback reviews.
          </p>
        </div>

        {/* Tabs Menu */}
        <div className="flex flex-wrap border-b border-slate-200 gap-1 sm:gap-2">
          {(['all', 'pending', 'awaiting_payment', 'accepted', 'completed', 'cancelled'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`
                pb-3 px-3 sm:px-4 text-xs font-bold capitalize transition-all border-b-2 -mb-[2px] cursor-pointer
                ${activeTab === tab
                  ? 'border-blue-600 text-blue-600 font-extrabold'
                  : 'border-transparent text-slate-500 hover:text-slate-700'}
              `}
            >
              {tab === 'awaiting_payment' ? 'Awaiting Payment' : tab === 'accepted' ? 'Active / Scheduled' : tab}
            </button>
          ))}
        </div>

        {/* Bookings List */}
        <div className="space-y-4">
          {filteredBookings.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-4 shadow-xs">
              <div className="mx-auto h-14 w-14 rounded-full bg-blue-50 flex items-center justify-center text-blue-600">
                <CalendarDays className="h-7 w-7 text-blue-600" />
              </div>
              <h3 className="font-heading font-extrabold text-base text-slate-900">No Care Sessions Found</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                There are no care booking records matching your selected tab.
              </p>
            </div>
          ) : (
            filteredBookings.map((b) => (
              <div
                key={b.id}
                className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-xs hover:border-blue-300 hover:shadow-lg hover:shadow-blue-500/5 transition-all flex flex-col md:flex-row md:items-start justify-between gap-5"
              >
                {/* Left Caregiver Details */}
                <div className="flex items-start gap-4 flex-1 min-w-0">
                  <img
                    src={b.caregiverAvatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150'}
                    alt={b.caregiverFullName}
                    className="h-14 w-14 rounded-2xl object-cover border-2 border-slate-100 shadow-xs bg-slate-100 shrink-0"
                  />
                  <div className="space-y-2 min-w-0 flex-1">
                    <span className="block font-black text-slate-900 text-base">{b.caregiverFullName}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex rounded-lg bg-blue-50 text-blue-700 border border-blue-200 px-2.5 py-0.5 text-[10px] font-bold">
                        {b.serviceName} Care Category
                      </span>
                      {b.totalAmount ? (
                        <span className="inline-flex rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-black">
                          Est. Total: {formatCurrency(b.totalAmount)}
                        </span>
                      ) : null}
                    </div>
                    {b.location && (
                      <StructuredAddressView address={b.location} variant="compact" />
                    )}
                    {b.careRecipient && (
                      <CareRecipientSummaryCard recipient={b.careRecipient} />
                    )}
                    {b.notes && (
                      <p className="text-xs text-slate-600 italic font-normal bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 max-w-xl">
                        &ldquo;{b.notes}&rdquo;
                      </p>
                    )}
                    <VisitTrackingPanel
                      booking={b}
                      role="user"
                      onUpdated={() => refreshData()}
                    />
                    {b.status === 'completed' && b.caregiverComment && (
                      <div className="bg-emerald-50/70 border border-emerald-200/80 p-2.5 rounded-xl max-w-lg mt-2 space-y-0.5">
                        <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wide flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3 text-emerald-600" /> Caregiver Feedback:
                        </span>
                        <p className="text-xs text-slate-700 italic font-medium">
                          &ldquo;{b.caregiverComment}&rdquo;
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Actions & Status */}
                <div className="flex flex-col sm:flex-row md:flex-col items-start sm:items-center md:items-end justify-between gap-4 shrink-0">
                  <div className="space-y-1 text-left md:text-right">
                    <div className="flex items-center gap-1.5 text-xs text-slate-900 font-bold">
                      <Calendar className="h-4 w-4 text-blue-600" />
                      <span>{formatBookingDateRange(b.startDate, b.endDate)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Clock className="h-4 w-4 text-slate-400" />
                      <span>{formatBookingTimeRange(b.startDate, b.endDate)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className={`
                      inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-bold border capitalize
                      ${b.status === 'pending' && 'bg-amber-50 text-amber-700 border-amber-200'}
                      ${b.status === 'awaiting_payment' && 'bg-purple-50 text-purple-700 border-purple-200 font-extrabold animate-pulse'}
                      ${b.status === 'accepted' && b.paymentStatus === 'paid' && 'bg-emerald-50 text-emerald-800 border-emerald-200 font-extrabold'}
                      ${b.status === 'accepted' && b.paymentStatus !== 'paid' && 'bg-blue-50 text-blue-700 border-blue-200 font-bold'}
                      ${b.status === 'awaiting_family_approval' && 'bg-amber-50 text-amber-800 border-amber-300 font-extrabold'}
                      ${b.status === 'completed' && 'bg-slate-100 text-slate-700 border-slate-200'}
                      ${b.status === 'cancelled' && 'bg-rose-50 text-rose-700 border-rose-200'}
                    `}>
                      {b.status === 'awaiting_family_approval' ? (
                        'Awaiting Your Approval'
                      ) : b.paymentStatus === 'paid' ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Paid • Scheduled</span>
                        </>
                      ) : b.status === 'awaiting_payment' ? (
                        'Awaiting Payment'
                      ) : b.status === 'accepted' ? (
                        'Accepted (Awaiting Payment)'
                      ) : (
                        b.status
                      )}
                    </span>

                    {b.status === 'awaiting_family_approval' && (
                      <>
                        <button
                          disabled={approvingId === b.id}
                          onClick={async () => {
                            setApprovingId(b.id);
                            await approveJobCompletion(b.id);
                            setApprovingId(null);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 text-xs font-black text-white shadow-sm cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{approvingId === b.id ? 'Approving...' : 'Approve & Release Payment'}</span>
                        </button>
                        <button
                          disabled={approvingId === b.id}
                          onClick={async () => {
                            const reason = window.prompt('Please describe the issue with this completed job:');
                            if (reason && reason.trim()) {
                              setApprovingId(b.id);
                              await reportJobIssue(b.id, reason.trim());
                              setApprovingId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-700 cursor-pointer disabled:opacity-50"
                        >
                          <span>Report Issue</span>
                        </button>
                      </>
                    )}

                    {/* Pay Now Button when caregiver has accepted and NOT paid yet */}
                    {(b.status === 'awaiting_payment' || b.status === 'accepted') && (b.totalAmount || 0) > 0 && b.paymentStatus !== 'paid' && (
                      <button
                        onClick={() => setPayBooking(b)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 px-3.5 py-1.5 text-xs font-black text-white shadow-md shadow-blue-500/20 cursor-pointer active:scale-95 transition-all"
                      >
                        <CreditCard className="h-3.5 w-3.5 text-white" />
                        <span>Pay {b.totalAmount ? formatCurrency(b.totalAmount) : ''} Now</span>
                      </button>
                    )}

                    {b.status === 'pending' && (
                      <button
                        disabled={cancellingBookingId === b.id}
                        onClick={() => handleCancelRequest(b.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 px-3 py-1.5 text-xs font-bold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {cancellingBookingId === b.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-700" />
                        ) : (
                          <X className="h-3.5 w-3.5" />
                        )}
                        <span>{cancellingBookingId === b.id ? "Cancelling..." : "Cancel Request"}</span>
                      </button>
                    )}

                    {b.status === 'accepted' && (
                      <button
                        onClick={async () => {
                          const convId = await createConversation(b.caregiverId);
                          if (convId) {
                            router.push(`/user/messages?conv=${convId}`);
                          } else {
                            router.push('/user/messages');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl nav-pill-active px-3 py-1.5 text-xs font-bold text-white shadow-xs cursor-pointer"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>Chat</span>
                      </button>
                    )}

                    {b.status === 'completed' && (b.clientRating === undefined || b.clientRating === null) && (b.rating === undefined || b.rating === null) && (
                      <button
                        onClick={() => setReviewBooking(b)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 px-3 py-1.5 text-xs font-bold transition-all cursor-pointer"
                      >
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                        <span>Leave Review</span>
                      </button>
                    )}

                    {b.status === 'completed' && (b.clientRating || b.rating) && (
                      <div className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-bold text-amber-800">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                        <span>Rated {b.clientRating || b.rating}/5</span>
                      </div>
                    )}

                    {b.status === 'completed' && b.caregiverRating && (
                      <div className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-bold text-emerald-800">
                        <Star className="h-3.5 w-3.5 fill-emerald-500 text-emerald-600" />
                        <span>Caregiver Rated You: {b.caregiverRating}/5</span>
                      </div>
                    )}
                  </div>
                </div>

              </div>
            ))
          )}
        </div>

      </div>

      {/* Stripe Payment Modal */}
      {payBooking && (
        <StripePaymentModal
          bookingId={payBooking.id}
          serviceName={payBooking.serviceName}
          caregiverName={payBooking.caregiverFullName}
          startDate={payBooking.startDate}
          onSuccess={handlePaymentSuccess}
          onClose={() => setPayBooking(null)}
        />
      )}

      {/* Leave Review Modal - Attached to body via Portal for full viewport backdrop */}
      {mounted && reviewBooking && createPortal(
        <div className="fixed inset-0 z-[9999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-5 sm:space-y-6 shadow-2xl relative text-slate-900 my-auto animate-fade-in">
            <button
              onClick={() => setReviewBooking(null)}
              className="absolute right-4 top-4 p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="space-y-1">
              <h2 className="font-heading font-extrabold text-lg text-slate-900">Rate & Review Caregiver</h2>
              <p className="text-xs text-slate-500">
                Share your feedback for {reviewBooking.caregiverFullName} regarding your completed care session.
              </p>
            </div>

            <form onSubmit={handleReviewSubmit} className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700">Rating Stars</label>
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      className="p-1 cursor-pointer transition-transform hover:scale-110"
                    >
                      <Star
                        className={`h-7 w-7 ${
                          star <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">Review Comments</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Share details about punctuality, care quality, and experience..."
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setReviewBooking(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingReview}
                  className="rounded-xl nav-pill-active px-5 py-2.5 text-xs font-bold text-white shadow-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2"
                >
                  {isSubmittingReview && <Loader2 className="h-4 w-4 animate-spin text-white" />}
                  <span>{isSubmittingReview ? "Submitting..." : "Submit Review"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}