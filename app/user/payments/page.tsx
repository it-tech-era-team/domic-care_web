'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useCareConnect } from '@/context/useCareConnect';
import ModalPortal from '@/components/ModalPortal';
import PaymentsFaqAccordion, { FAMILY_PAYMENT_FAQS } from '@/components/PaymentsFaqAccordion';
import { formatCurrency } from '@/lib/currency';
import {
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  Clock,
  FileText,
  Printer,
  X,
  Loader2,
  ShieldCheck,
  HelpCircle,
} from 'lucide-react';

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

interface FamilyPaymentItem {
  bookingId: string;
  caregiverId: string;
  caregiverName: string;
  serviceName: string;
  startDate: string;
  endDate: string;
  location?: string;
  bookingStatus: string;
  paymentStatus: string;
  displayStatus?: string;
  approvalLabel?: string;
  isEscrowHeld?: boolean;
  isReleased?: boolean;
  isDisputed?: boolean;
  paymentIntentId?: string | null;
  totalAmount: number;
  currency: string;
  needsCompletionApproval: boolean;
  familyApprovedAt?: string | null;
  familyDisputeReason?: string | null;
  createdAt: string;
}

export default function FamilyPaymentsPage() {
  const { approveJobCompletion, reportJobIssue, realtimeVersion } = useCareConnect();
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState<FamilyPaymentItem[]>([]);
  const [totalPaidEUR, setTotalPaidEUR] = useState(0);
  const [escrowHeldEUR, setEscrowHeldEUR] = useState(0);
  const [totalRefundedEUR, setTotalRefundedEUR] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [issueBookingId, setIssueBookingId] = useState<string | null>(null);
  const [issueReason, setIssueReason] = useState('');
  const [selectedReceipt, setSelectedReceipt] = useState<FamilyPaymentItem | null>(null);

  const loadPayments = async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/user/payments', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok) {
        setPayments(data.payments || []);
        setTotalPaidEUR(data.totalPaidEUR ?? data.totalPaidUSD ?? 0);
        setEscrowHeldEUR(data.escrowHeldEUR ?? 0);
        setTotalRefundedEUR(data.totalRefundedEUR ?? 0);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPayments();
  }, [realtimeVersion]);

  const pendingApprovals = payments.filter((p) => p.needsCompletionApproval);

  const handleApprove = async (bookingId: string) => {
    setBusyId(bookingId);
    const ok = await approveJobCompletion(bookingId);
    if (ok) await loadPayments();
    setBusyId(null);
  };

  const handleReportIssue = async () => {
    if (!issueBookingId) return;
    setBusyId(issueBookingId);
    const ok = await reportJobIssue(issueBookingId, issueReason || 'Caregiver did not complete service as agreed.');
    if (ok) {
      setIssueBookingId(null);
      setIssueReason('');
      await loadPayments();
    }
    setBusyId(null);
  };

  if (loading) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-9 w-9 animate-spin text-blue-600" />
        <p className="text-sm font-bold text-slate-500">Loading your payments...</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900">Payments &amp; Approvals</h1>
          <p className="text-sm font-medium text-slate-500">
            View all paid bookings, download receipts, and approve caregiver job completion before payout release.{' '}
            <Link href="/how-payments-work" className="font-bold text-blue-600 hover:underline inline-flex items-center gap-1">
              <HelpCircle className="h-3.5 w-3.5" />
              How payments work
            </Link>
          </p>
        </div>
        {totalRefundedEUR > 0 && (
          <span className="rounded-full border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-rose-700">
            Refunded: {formatCurrency(totalRefundedEUR)}
          </span>
        )}
      </div>

      {/* 3 Streamlined Family KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Paid</p>
          <p className="mt-2 text-2xl font-black text-slate-900">{formatCurrency(totalPaidEUR)}</p>
          <p className="mt-1 text-[11px] font-semibold text-slate-500">Active &amp; completed paid bookings</p>
        </div>
        <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-5 shadow-xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600">Held Safely (Escrow)</p>
          <p className="mt-2 text-2xl font-black text-blue-900">{formatCurrency(escrowHeldEUR)}</p>
          <p className="mt-1 text-[11px] font-semibold text-blue-700">Released only after you approve</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5 shadow-xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Pending Approvals</p>
          <p className="mt-2 text-2xl font-black text-amber-900">{pendingApprovals.length}</p>
          <p className="mt-1 text-[11px] font-semibold text-amber-700">Jobs waiting for your confirmation</p>
        </div>
      </div>

      {/* Pending Job Completion Approvals */}
      {pendingApprovals.length > 0 && (
        <div className="space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-amber-700">
            <Clock className="h-4 w-4" />
            Action Required: Confirm Job Completion ({pendingApprovals.length})
          </h2>
          {pendingApprovals.map((item) => (
            <div
              key={item.bookingId}
              className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5"
            >
              <div>
                <p className="text-sm font-extrabold text-slate-900">
                  Did {item.caregiverName} complete {item.serviceName}?
                </p>
                <p className="mt-1 text-xs font-medium text-slate-600">
                  Booking #{item.bookingId.slice(0, 8)} • Paid: {fmtDateTime(item.createdAt)} • Amount Held: {formatCurrency(item.totalAmount)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setIssueBookingId(item.bookingId)}
                  disabled={busyId === item.bookingId}
                  className="rounded-xl border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
                >
                  Report Issue
                </button>
                <button
                  onClick={() => handleApprove(item.bookingId)}
                  disabled={busyId === item.bookingId}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  {busyId === item.bookingId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                  Approve &amp; Release Payment
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Paid Bookings Table */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="mb-4 flex items-center gap-2 text-base font-extrabold text-slate-900">
          <CreditCard className="h-5 w-5 text-blue-600" />
          Payment History
        </h2>
        {payments.length === 0 ? (
          <p className="py-10 text-center text-xs font-semibold text-slate-400">
            You have not made any booking payments yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-400">
                  <th className="py-3 pr-3">Booking</th>
                  <th className="py-3 pr-3">Caregiver</th>
                  <th className="py-3 pr-3">Service</th>
                  <th className="py-3 pr-3">Paid Date &amp; Time</th>
                  <th className="py-3 pr-3">Amount Paid</th>
                  <th className="py-3 pr-3">Status</th>
                  <th className="py-3 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr key={p.bookingId} className="hover:bg-slate-50/70">
                    <td className="py-3 pr-3 font-bold text-slate-900">#{p.bookingId.slice(0, 8)}</td>
                    <td className="py-3 pr-3 font-semibold text-slate-700">{p.caregiverName}</td>
                    <td className="py-3 pr-3 font-medium text-slate-600">{p.serviceName}</td>
                    <td className="py-3 pr-3 text-[11px] font-medium text-slate-500 whitespace-nowrap">
                      <p className="font-semibold text-slate-700">{fmtDateTime(p.createdAt)}</p>
                      <p className="text-[10px] text-slate-400">Service: {new Date(p.startDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
                    </td>
                    <td className="py-3 pr-3 font-black text-slate-900">{formatCurrency(p.totalAmount)}</td>
                    <td className="py-3 pr-3">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          p.isReleased || p.bookingStatus === 'completed'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : p.needsCompletionApproval
                            ? 'border-amber-200 bg-amber-50 text-amber-700'
                            : p.paymentStatus === 'refunded' || p.paymentStatus === 'failed' || p.isDisputed
                            ? 'border-rose-200 bg-rose-50 text-rose-700'
                            : 'border-blue-200 bg-blue-50 text-blue-700'
                        }`}
                      >
                        {p.displayStatus || (p.needsCompletionApproval ? 'Awaiting Your Approval' : p.paymentStatus)}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        onClick={() => setSelectedReceipt(p)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <FileText className="h-3 w-3" />
                        Receipt
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Family Payment FAQs */}
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Payment &amp; Escrow FAQs</h2>
            <p className="text-xs font-medium text-slate-500">Quick answers about approvals, refunds, receipts, and escrow safety.</p>
          </div>
          <Link href="/how-payments-work" className="text-xs font-bold text-blue-600 hover:underline">
            Full Guide →
          </Link>
        </div>
        <PaymentsFaqAccordion items={FAMILY_PAYMENT_FAQS} compact />
      </div>

      {/* Report Issue Modal */}
      {issueBookingId && (
        <ModalPortal>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">Report Job Completion Issue</h3>
              <button onClick={() => setIssueBookingId(null)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-xs font-medium text-slate-600">
              Payment will remain safely held while our Admin team investigates. Please describe what happened:
            </p>
            <textarea
              rows={3}
              value={issueReason}
              onChange={(e) => setIssueReason(e.target.value)}
              placeholder="e.g. Caregiver did not arrive for the scheduled shift..."
              className="mt-3 w-full rounded-2xl border border-slate-200 p-3 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setIssueBookingId(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600"
              >
                Cancel
              </button>
              <button
                onClick={handleReportIssue}
                disabled={busyId === issueBookingId}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                Submit &amp; Hold Payment
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Family Payment Receipt Modal */}
      {selectedReceipt && (
        <ModalPortal>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900">DomiCare Family Payment Receipt</h3>
                <p className="text-[11px] font-bold text-slate-400">Booking #{selectedReceipt.bookingId.slice(0, 8)} • EUR</p>
              </div>
              <button onClick={() => setSelectedReceipt(null)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between"><span className="text-slate-500">Caregiver</span><span className="font-bold">{selectedReceipt.caregiverName}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Service</span><span className="font-bold">{selectedReceipt.serviceName}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Service Date</span><span className="font-bold">{new Date(selectedReceipt.startDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Paid Date &amp; Time</span><span className="font-bold">{fmtDateTime(selectedReceipt.createdAt)}</span></div>
              {selectedReceipt.familyApprovedAt && (
                <div className="flex justify-between"><span className="text-slate-500">Approved Date &amp; Time</span><span className="font-bold text-emerald-700">{fmtDateTime(selectedReceipt.familyApprovedAt)}</span></div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-black text-slate-900">
                <span>Total Paid</span>
                <span>{formatCurrency(selectedReceipt.totalAmount)}</span>
              </div>
              <div className="flex justify-between text-[11px]"><span className="text-slate-400">PaymentIntent</span><span className="font-mono">{selectedReceipt.paymentIntentId || '—'}</span></div>
              <div className="flex justify-between text-[11px]"><span className="text-slate-400">Approval Status</span><span className="font-bold">{selectedReceipt.approvalLabel || (selectedReceipt.familyApprovedAt ? 'Approved by You' : selectedReceipt.displayStatus || 'In Progress')}</span></div>
            </div>
            <div className="mt-5 flex justify-end">
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Receipt
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
}
