import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import PaymentsFaqAccordion from '@/components/PaymentsFaqAccordion';
import {
  FAMILY_PAYMENT_FAQS,
  CAREGIVER_PAYMENT_FAQS,
} from '@/lib/payments-faqs';
import {
  ShieldCheck,
  CreditCard,
  Clock,
  CheckCircle2,
  Building2,
  AlertTriangle,
  ArrowRight,
  Euro,
  RefreshCw,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'How Payments Work | DomicCare',
  description:
    'Understand how DomicCare escrow payments, job completion approvals, 12% service fees, Stripe Connect payouts, refunds, and disputes work for families and caregivers.',
  openGraph: {
    title: 'How Payments Work | DomicCare',
    description:
      'Transparent guide to DomicCare payments, escrow protection, caregiver earnings, and bank payouts (EUR).',
    url: 'https://domiccare.com/how-payments-work',
    siteName: 'DomicCare',
    type: 'website',
  },
  alternates: {
    canonical: '/how-payments-work',
  },
};

export default function HowPaymentsWorkPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <Navbar />

      <main className="flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8 py-14 space-y-12">
        {/* Hero */}
        <section className="rounded-3xl bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-800 p-8 sm:p-12 text-white shadow-lg">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1 text-xs font-bold uppercase tracking-wider mb-5">
            <ShieldCheck className="h-4 w-4" />
            Secure Escrow &amp; Stripe Connect (EUR)
          </div>
          <h1 className="text-3xl sm:text-4xl font-black tracking-tight">How Payments Work on DomicCare</h1>
          <p className="mt-4 max-w-2xl text-sm sm:text-base text-blue-100 leading-relaxed">
            Every booking payment is safely protected until the job is completed and confirmed by the family. Below is a clear, transparent breakdown for both <strong>Families</strong> and <strong>Caregivers</strong>.
          </p>
        </section>

        {/* 4-Step Flow */}
        <section className="space-y-5">
          <h2 className="text-2xl font-black text-slate-900">End-to-End Payment Flow</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                step: '1',
                icon: CreditCard,
                title: 'Family Pays Booking',
                desc: 'Family pays securely via Stripe in EUR. Funds are held safely in DomicCare escrow — never sent directly to a bank yet.',
                tone: 'bg-blue-50 text-blue-700',
              },
              {
                step: '2',
                icon: Clock,
                title: 'Caregiver Completes Job',
                desc: 'After finishing the care shift, the caregiver marks the job complete and sends an approval request to the family.',
                tone: 'bg-amber-50 text-amber-700',
              },
              {
                step: '3',
                icon: CheckCircle2,
                title: 'Family Approves Release',
                desc: 'Once the family clicks "Approve & Release Payment", the caregiver’s net share transfers automatically to Stripe Connect.',
                tone: 'bg-emerald-50 text-emerald-700',
              },
              {
                step: '4',
                icon: Building2,
                title: 'Bank Payout Arrives',
                desc: 'After Stripe clearing (2–7 days), funds are paid out automatically daily (or manually when balance is €50+).',
                tone: 'bg-indigo-50 text-indigo-700',
              },
            ].map((item) => (
              <div key={item.step} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${item.tone}`}>
                    <item.icon className="h-5 w-5" />
                  </div>
                  <span className="text-xs font-black text-slate-300">STEP {item.step}</span>
                </div>
                <h3 className="text-sm font-extrabold text-slate-900">{item.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* For Families */}
        <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs space-y-5">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900">For Families</h2>
              <p className="text-xs font-medium text-slate-500">Your money stays protected until you confirm the job is complete.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="rounded-2xl bg-slate-50 p-4 border border-slate-100">
              <p className="font-extrabold text-slate-900">Total Paid</p>
              <p className="mt-1 text-slate-600">Sum of your active and completed paid bookings (refunds, disputes, and failed attempts are excluded).</p>
            </div>
            <div className="rounded-2xl bg-blue-50/70 p-4 border border-blue-100">
              <p className="font-extrabold text-blue-900">Held Safely (Escrow)</p>
              <p className="mt-1 text-blue-800">Amount paid that has not yet been released to the caregiver. Safe until you approve completion.</p>
            </div>
            <div className="rounded-2xl bg-amber-50/70 p-4 border border-amber-100">
              <p className="font-extrabold text-amber-900">Pending Approvals</p>
              <p className="mt-1 text-amber-800">Jobs the caregiver marked finished that are waiting for your confirmation or issue report.</p>
            </div>
          </div>
        </section>

        {/* For Caregivers */}
        <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs space-y-5">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Euro className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900">For Caregivers</h2>
              <p className="text-xs font-medium text-slate-500">Secure Stripe Connect Express payouts straight to your bank account.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="rounded-2xl bg-emerald-50/60 p-4 border border-emerald-100">
              <p className="font-extrabold text-emerald-900">Total Earned (Net)</p>
              <p className="mt-1 text-emerald-800">Your net earnings from active paid jobs after the 12% platform fee and Stripe card processing fee.</p>
            </div>
            <div className="rounded-2xl bg-blue-50/60 p-4 border border-blue-100">
              <p className="font-extrabold text-blue-900">Available Balance</p>
              <p className="mt-1 text-blue-800">Cleared funds ready to send to your bank account (minimum manual payout is €50.00).</p>
            </div>
            <div className="rounded-2xl bg-amber-50/60 p-4 border border-amber-100">
              <p className="font-extrabold text-amber-900">Pending / Clearing</p>
              <p className="mt-1 text-amber-800">Funds awaiting family approval, clearing on Stripe (2–7 days), or currently in transit to your bank.</p>
            </div>
            <div className="rounded-2xl bg-teal-50/60 p-4 border border-teal-100">
              <p className="font-extrabold text-teal-900">Total Withdrawn</p>
              <p className="mt-1 text-teal-800">All payouts successfully settled to your connected bank account.</p>
            </div>
          </div>

          {/* Example Breakdown Table */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-900 px-5 py-3 text-xs font-bold uppercase tracking-wider text-white">
              Example Earnings Breakdown (€100.00 Booking)
            </div>
            <div className="divide-y divide-slate-100 text-sm">
              <div className="flex justify-between px-5 py-3">
                <span className="text-slate-600">Family Pays (Gross Amount)</span>
                <span className="font-bold text-slate-900">€100.00</span>
              </div>
              <div className="flex justify-between px-5 py-3">
                <span className="text-slate-600">DomiCare Platform Service Fee (12%)</span>
                <span className="font-semibold text-rose-600">−€12.00</span>
              </div>
              <div className="flex justify-between px-5 py-3">
                <span className="text-slate-600">Stripe Processing Fee (actual card fee example)</span>
                <span className="font-semibold text-rose-600">−€3.20</span>
              </div>
              <div className="flex justify-between px-5 py-3 bg-emerald-50/70">
                <span className="font-extrabold text-emerald-900">Caregiver Net Earnings</span>
                <span className="font-black text-emerald-700">€84.80</span>
              </div>
            </div>
          </div>
          <p className="text-[11px] font-medium text-slate-500">
            Note: Stripe processing fees vary slightly by card type and country. Exact fees appear on every caregiver receipt.
          </p>
        </section>

        {/* Clearing, Refunds & Disputes */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-indigo-700 font-extrabold text-sm">
              <RefreshCw className="h-4 w-4" />
              Clearing Times &amp; Bank Security
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              First-time Stripe Connect accounts typically take up to <strong>7 days</strong> for Stripe’s initial clearing window, and <strong>2–3 business days</strong> for future payouts. DomiCare never stores raw bank or IBAN details — everything is handled directly inside Stripe-hosted onboarding.
            </p>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-rose-700 font-extrabold text-sm">
              <AlertTriangle className="h-4 w-4" />
              Refunds, Disputes &amp; Failed Payouts
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              If a family reports an issue before approval, payout is paused immediately while our team reviews. Refunded bookings return directly to the original payment method. If a caregiver bank payout fails, the funds remain safe in Stripe and can be retried after updating bank details.
            </p>
          </div>
        </section>

        {/* Frequently Asked Questions (Family & Caregiver Only) */}
        <section className="space-y-5">
          <div>
            <h2 className="text-2xl font-black text-slate-900">Frequently Asked Questions</h2>
            <p className="mt-1 text-sm font-medium text-slate-500">
              Clear answers to the most common payment, escrow, fee, and payout questions for families and caregivers.
            </p>
          </div>
          <PaymentsFaqAccordion
            items={[...FAMILY_PAYMENT_FAQS, ...CAREGIVER_PAYMENT_FAQS]}
            showAudienceFilter
            defaultOpenFirst
          />
        </section>

        {/* CTA */}
        <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-black text-slate-900">Need help with a payment or payout?</h3>
            <p className="text-xs font-medium text-slate-500 mt-1">Our support team is happy to help with any booking receipt, refund, or bank verification question.</p>
          </div>
          <Link
            href="/contact"
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-blue-700 transition"
          >
            Contact Support
            <ArrowRight className="h-4 w-4" />
          </Link>
        </section>
      </main>

      <Footer />
    </div>
  );
}
