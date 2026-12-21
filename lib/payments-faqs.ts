export interface PaymentFaqItem {
  id: string;
  audience: 'family' | 'caregiver' | 'admin';
  question: string;
  answer: string;
}

export const FAMILY_PAYMENT_FAQS: PaymentFaqItem[] = [
  {
    id: 'fam-escrow',
    audience: 'family',
    question: 'When I pay for a booking, does the money go directly to the caregiver?',
    answer:
      'No. Your payment is held safely in DomiCare escrow via Stripe. Funds are only released to the caregiver after the job is completed and you confirm approval.',
  },
  {
    id: 'fam-approve',
    audience: 'family',
    question: 'How do I approve job completion and release payment?',
    answer:
      'Once your caregiver marks the shift complete, open Payments & Approvals (/user/payments). You will see a yellow Action Required banner with "Approve & Release Payment" and "Report Issue" buttons.',
  },
  {
    id: 'fam-dispute',
    audience: 'family',
    question: 'What happens if I report an issue or dispute a booking?',
    answer:
      'Click "Report Issue" and describe what happened. The payout is immediately paused and held safely while DomiCare Admin reviews the booking and contacts both sides.',
  },
  {
    id: 'fam-refund',
    audience: 'family',
    question: 'How do refunds work and where does my money go?',
    answer:
      'Approved refunds are sent back to the original card/payment method used at checkout. Depending on your bank, refunds typically appear within 5–10 business days.',
  },
  {
    id: 'fam-dates',
    audience: 'family',
    question: 'Why does my payment receipt show Paid Date and Service Date separately?',
    answer:
      'Families often book and pay before the scheduled care shift. Paid Date & Time shows when your card was charged, while Service Date shows when care takes place.',
  },
  {
    id: 'fam-cancel-paid',
    audience: 'family',
    question: 'Can a caregiver cancel a booking I already paid for?',
    answer:
      'No. Caregivers cannot unilaterally cancel an already-paid booking directly. Any cancellation or refund on a paid booking must go through support for your protection.',
  },
  {
    id: 'fam-currency',
    audience: 'family',
    question: 'What currency am I charged in, and are there extra hidden fees for families?',
    answer:
      'All bookings are charged in EUR (€). The total shown at checkout is the exact amount charged — there are no surprise platform surcharges added on top for families.',
  },
  {
    id: 'fam-forgot-complete',
    audience: 'family',
    question: 'What if a caregiver forgets to mark the job complete?',
    answer:
      'Your payment remains safely held in escrow until the job is marked complete and you approve it. You can message the caregiver directly or contact support anytime.',
  },
  {
    id: 'fam-receipt',
    audience: 'family',
    question: 'Can I download or print a payment receipt for insurance or personal records?',
    answer:
      'Yes. In Payments & Approvals (/user/payments), click "Receipt" next to any booking to view Paid Date & Time, Approved Date & Time, PaymentIntent ID, and click "Print Receipt".',
  },
  {
    id: 'fam-card-failed',
    audience: 'family',
    question: 'What happens if my card payment fails or I close the checkout window?',
    answer:
      'No charge is completed if a payment fails or checkout is closed early. The booking remains in awaiting payment status so you can safely retry with the same or another card.',
  },
];

export const CAREGIVER_PAYMENT_FAQS: PaymentFaqItem[] = [
  {
    id: 'cg-net-calc',
    audience: 'caregiver',
    question: 'How are my net earnings calculated (12% fee & Stripe processing fee)?',
    answer:
      'Under the standard policy, DomiCare deducts a 12% platform service fee and the actual Stripe card processing fee from the booking gross amount. You can view the exact breakdown on every booking receipt.',
  },
  {
    id: 'cg-when-paid',
    audience: 'caregiver',
    question: 'When do I get paid after completing a job?',
    answer:
      'After you mark the job complete, the family clicks "Approve & Release Payment". Your net earnings immediately transfer to your Stripe Connect account and are paid out after Stripe clearing.',
  },
  {
    id: 'cg-clearing',
    audience: 'caregiver',
    question: 'Why is my balance showing as Pending / Clearing for 2–7 days?',
    answer:
      'Pending / Clearing includes jobs awaiting family approval, funds clearing on Stripe (up to 7 days for first-time connected accounts, 2–3 business days thereafter), and payouts in transit to your bank.',
  },
  {
    id: 'cg-min-payout',
    audience: 'caregiver',
    question: 'What is the minimum payout amount (€50) and how do automatic daily payouts work?',
    answer:
      'Once your Stripe Connect balance becomes available, automatic daily payouts send funds to your bank account. Manual payout requests require an available balance of at least €50.00.',
  },
  {
    id: 'cg-failed-payout',
    audience: 'caregiver',
    question: 'What happens if my bank payout fails and how do I retry it?',
    answer:
      'Failed payouts are never counted as withdrawn. You will see a clear reason banner in your Caregiver Wallet with either "Retry Payout" (for temporary issues) or "Update Bank Details in Stripe" (for bank errors).',
  },
  {
    id: 'cg-bank-security',
    audience: 'caregiver',
    question: 'Is my bank information stored on DomiCare?',
    answer:
      'No. DomiCare never stores raw bank account numbers or IBANs. Identity verification and bank details are managed securely inside Stripe-hosted Express onboarding.',
  },
  {
    id: 'cg-fee-diff',
    audience: 'caregiver',
    question: 'Why can the Stripe fee differ slightly between two bookings of the same price?',
    answer:
      'Stripe processing fees vary slightly depending on card type, domestic vs international card origin, and issuing bank. DomiCare always uses the exact fee reported by Stripe BalanceTransaction.',
  },
  {
    id: 'cg-unverified-bank',
    audience: 'caregiver',
    question: 'What happens if a family approves my job before I finish bank verification?',
    answer:
      'Your net earnings are safely held as eligible inside Pending / Clearing. As soon as your Stripe Connect bank account is verified and payouts are enabled, the transfer executes automatically.',
  },
  {
    id: 'cg-refund-dispute',
    audience: 'caregiver',
    question: 'How do refunds or disputes affect my wallet balance?',
    answer:
      'Disputed bookings are paused while reviewed. Refunded bookings are excluded from your active Total Earned and fees totals, with every adjustment transparently logged in Transaction History.',
  },
  {
    id: 'cg-receipt-update',
    audience: 'caregiver',
    question: 'Where can I download job receipts or update my bank account later?',
    answer:
      'Click "Receipt" on any row in Jobs & Booking Earnings Breakdown to view/print the full fee breakdown. Use "Update Bank Details (Stripe)" at the top of your wallet anytime to update your bank.',
  },
];

export const ADMIN_WALLET_FAQS: PaymentFaqItem[] = [
  {
    id: 'adm-this-week',
    audience: 'admin',
    question: 'Why can "This Week" show €0.00 Revenue and a non-zero "Paid to Banks" amount?',
    answer:
      'Bookings are filtered by payment date (caregiver_earnings.created_at), while bank payouts are filtered by payout settlement date (stripe_payouts.created_at). If a booking was paid last week and its bank payout settled this week, it appears in Paid to Banks this week.',
  },
  {
    id: 'adm-cg-vs-paid',
    audience: 'admin',
    question: 'What is the difference between Caregiver Earnings and Paid to Banks?',
    answer:
      'Caregiver Earnings is strictly formula-exact (Gross − 12% − caregiver Stripe fee). Paid to Banks is real money settled from Stripe payouts. For all new bookings they match 1-to-1 once paid out.',
  },
  {
    id: 'adm-effective-status',
    audience: 'admin',
    question: 'How does DomiCare prevent already-paid bookings from showing as Pending / In Escrow?',
    answer:
      'Every earning derives a transfer-aware effective_status from stripe_transfers and stripe_payouts. Once a booking has an active transfer or covering paid payout, it shows as transferred/paid_out and never counts in In Escrow.',
  },
  {
    id: 'adm-refund-dispute',
    audience: 'admin',
    question: 'What happens if a booking is refunded or disputed?',
    answer:
      'Refunded and disputed rows are excluded consistently from Total Booking Revenue, Platform Revenue (12%), Caregiver Earnings, Stripe Fees, and job counts. They appear under Financial Alerts for Admin review.',
  },
  {
    id: 'adm-dup-webhook',
    audience: 'admin',
    question: 'What happens if a Stripe webhook fires twice?',
    answer:
      'Webhook events are deduplicated atomically by event ID. In addition, payment recording preserves progressed statuses so a duplicate event never resets transferred/paid_out rows back to pending.',
  },
  {
    id: 'adm-unconnected-bank',
    audience: 'admin',
    question: 'What happens if a caregiver has not connected their bank account yet?',
    answer:
      'After family approval, the earning stays safely in In Escrow with status eligible. As soon as Stripe Connect enables payouts on that caregiver account, the transfer triggers automatically.',
  },
  {
    id: 'adm-fee-policy-timing',
    audience: 'admin',
    question: 'When does a Stripe Fee Bearer policy change take effect?',
    answer:
      'Changing between "Caregiver Bears Stripe Fee" and "Platform Absorbs Stripe Fee" applies to new booking payments going forward. Past settled bookings are not modified retroactively.',
  },
  {
    id: 'adm-failed-payout',
    audience: 'admin',
    question: 'What does a failed payout mean and what should Admin do?',
    answer:
      'Failed payouts are excluded from Paid to Banks and shown in the red Financial Alerts banner with timestamp and failure code. Click Inspect Caregiver to verify details while the caregiver updates bank info or retries in Stripe.',
  },
  {
    id: 'adm-csv',
    audience: 'admin',
    question: 'What data is included in Export CSV?',
    answer:
      'Export CSV downloads booking-level ledger rows (Gross, 12% fee, Stripe fee, Fee Bearer, Net, Status, PaymentIntent ID, Transfer ID, Created At) respecting the active date range and status filters.',
  },
  {
    id: 'adm-stripe-timing',
    audience: 'admin',
    question: 'Why can Admin totals differ slightly from Stripe Dashboard timing?',
    answer:
      'Differences can occur due to UTC/local day boundaries, Stripe clearing windows (2–7 days), or multi-currency FX settlement if a caregiver connected account uses a non-EUR default currency.',
  },
  {
    id: 'adm-restricted',
    audience: 'admin',
    question: 'What should Admin do when a caregiver Stripe account is restricted or action_required?',
    answer:
      'Inspect the caregiver financial profile to review the disabled reason or due requirements. The caregiver must complete the missing verification steps securely inside Stripe-hosted onboarding.',
  },
  {
    id: 'adm-alerts',
    audience: 'admin',
    question: 'How do automatic financial alerts notify Admins?',
    answer:
      'DomiCare automatically inserts financial_alert notifications for all active Admin accounts whenever a payout fails, a transfer fails, a dispute opens, or a connected account becomes restricted/disabled.',
  },
  {
    id: 'adm-partial-reversed',
    audience: 'admin',
    question: 'How are partial payouts and reversed transfers handled?',
    answer:
      'Earnings only promote from transferred to paid_out once total paid payouts cover net created transfers. Reversed transfer amounts are automatically subtracted from net transfer totals.',
  },
];
