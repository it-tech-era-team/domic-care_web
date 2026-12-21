# DomiCare Payments & Wallet System — Complete Flow & Reference Guide

> **Scope:** Web Platform (`web/domic-care_web`) + Supabase Financial Ledger + Stripe Connect (EUR).  
> **Structure Note:**  
> - **Part 1 (Public — Family & Caregiver)** is safe to publish on the future **`/how-payments-work`** footer page.  
> - **Part 2 (Admin Internal Only)** is strictly for the **Admin Portal** and must **NOT** be published on the public `/how-payments-work` page.

---

## Table of Contents
1. [End-to-End Money Flow Diagram](#1-end-to-end-money-flow-diagram)
2. [Part 1 — Family & Caregiver Guide (For Public `/how-payments-work`)](#2-part-1--family--caregiver-guide-public)
   - [2.1 Family Payments Portal (`/user/payments`)](#21-family-payments-portal-userpayments)
   - [2.2 Caregiver Wallet Portal (`/caregiver/wallet`)](#22-caregiver-wallet-portal-caregiverwallet)
   - [2.3 Fee Breakdown & €100.00 Real Example](#23-fee-breakdown--10000-real-example)
   - [2.4 When Do Caregivers Get Paid?](#24-when-do-caregivers-get-paid)
   - [2.5 Refunds, Disputes & Failed Payouts](#25-refunds-disputes--failed-payouts)
3. [Part 2 — Admin Portal Internal Guide (Admin Only)](#3-part-2--admin-portal-internal-guide-admin-only)
   - [3.1 Admin Wallet 6 KPI Cards & Exact Formulas](#31-admin-wallet-6-kpi-cards--exact-formulas)
   - [3.2 Earning Lifecycle States (`effective_status`)](#32-earning-lifecycle-states-effective_status)
   - [3.3 Marketplace Fee & Payout Policy Settings](#33-marketplace-fee--payout-policy-settings)
   - [3.4 Admin Caregiver Financial Profile (`/admin/wallet/caregivers/[id]`)](#34-admin-caregiver-financial-profile)
   - [3.5 Admin Dashboard Revenue Card (`/admin/dashboard`)](#35-admin-dashboard-revenue-card-admindashboard)
   - [3.6 Database Tables & RPC Reference](#36-database-tables--rpc-reference)
4. [Date & Time Filters — How Every Date Moves Money](#4-date--time-filters--how-every-date-moves-money)
   - [4.1 Why `This Week` Can Show €0.00 Revenue and €1278.44 Paid to Banks](#41-why-this-week-can-show-000-revenue-and-127844-paid-to-banks)
   - [4.2 Timestamp Reference Table (Every Event)](#42-timestamp-reference-table)
5. [Real Test-Data Walkthrough (`Aqib #1` & `Aqib #2 #cdcb7bc2`)](#5-real-test-data-walkthrough)
6. [Complete Edge-Case Matrix](#6-complete-edge-case-matrix)
7. [Planned UI Improvements (Pending Approval)](#7-planned-ui-improvements-pending-approval)

---

## 1. End-to-End Money Flow Diagram

```mermaid
sequenceDiagram
    participant F as Family (/user/payments)
    participant D as DomiCare API + Supabase
    participant S as Stripe Platform Account
    participant SC as Caregiver Stripe Connect
    participant B as Caregiver Bank Account

    F->>S: 1. Pays Booking (€100.00 EUR)
    S-->>D: Webhook: payment_intent.succeeded / charge.succeeded
    D->>D: Fetch exact Stripe fee (e.g. €3.20)<br/>Record: Gross €100 | 12% Fee €12 | Stripe €3.20 | Net €84.80<br/>Status: pending (Held in Escrow)
    Note over F,D: Caregiver completes the shift and clicks "Complete"
    D->>F: 2. Booking status -> awaiting_family_approval
    F->>D: 3. Family clicks "Approve & Release Payment"
    D->>D: status -> completed + family_approved_at = NOW()
    D->>S: 4. Automatic Transfer (€84.80) -> Caregiver Express Account
    S-->>SC: Funds move to Stripe Connect (clearing: 2-7 days)
    D->>D: Earning status -> transferred
    SC->>B: 5. Automatic Daily Payout (or Manual >= €50.00)
    SC-->>D: Webhook / Sync: payout.paid
    D->>D: Earning status -> paid_out
```

---

## 2. Part 1 — Family & Caregiver Guide (Public)

### 2.1 Family Payments Portal (`/user/payments`)

**KPI Cards (3 Cards):**

| KPI Card | Plain Meaning | Exact Calculation |
|---|---|---|
| **Total Paid** | Total amount spent on active & completed bookings | Sum of `total_amount` excluding `refunded`, `disputed`, and `failed` payments |
| **Held Safely (Escrow)** | Money safely protected until you approve the completed job | Sum of `total_amount` for paid bookings not yet transferred/released |
| **Pending Approvals** | Number of jobs waiting for your confirmation | Count of bookings where status is `awaiting_family_approval` |

- **Refunded Pill:** Shown only when refunds exist (`> €0.00`).
- **Family-Friendly Status Labels:**
  - `Held in Escrow` — Payment succeeded; caregiver has not yet finished the job.
  - `Awaiting Your Approval` — Caregiver marked the job complete; please click **Approve & Release Payment** or **Report Issue**.
  - `Approved (Releasing)` — You approved the job; funds are waiting for the caregiver to finish bank setup.
  - `Completed & Released` — Job approved and net earnings transferred to the caregiver's Stripe Connect account.
  - `Disputed (Held)` — You reported an issue; payout is paused for review.
  - `Refunded` — Payment was returned to your original payment method.
  - `Payment Failed` — Card payment did not go through.

**Family Protection Guarantee:**
- Money is **never** sent directly to a caregiver's bank when you pay.
- Funds are released **only after you approve job completion**.

---

### 2.2 Caregiver Wallet Portal (`/caregiver/wallet`)

**KPI Cards (4 Cards):**

| KPI Card | Plain Meaning | Exact Calculation |
|---|---|---|
| **Total Earned (Net)** | Total net income from all active paid jobs | `Gross − 12% Commission − Caregiver-borne Stripe Fee` *(exact `12%` & `Stripe` amounts shown in subtitle)* |
| **Available Balance** | Funds ready to withdraw to your bank | Live Stripe Connect **available** balance *(minimum payout: **€50.00**)* |
| **Pending / Clearing** | Funds not yet ready for your bank | `Escrow (awaiting approval / bank setup)` + `Clearing on Stripe (2–7 days)` + `In transit to bank` |
| **Total Withdrawn** | Money already paid to your bank account | Sum of all Stripe payouts with status `paid` |

**Bank Connection (Stripe Connect Express):**
- Caregivers never enter raw bank credentials into DomiCare.
- Onboarding, identity verification, and bank updates happen securely on **Stripe-hosted pages**.
- Statuses: `not_started` → `onboarding_pending` → `verification_pending` → `verified` *(or `action_required` / `restricted` / `disabled`)*.

---

### 2.3 Fee Breakdown & €100.00 Real Example

Under DomiCare's default policy (**Caregiver Bears Stripe Fee**):

| Line Item | Formula | Example (`€100.00` Booking) |
|---|---|---|
| **Family Pays (Gross)** | `hourlyRate × hours` | **€100.00** |
| **DomiCare Platform Fee** | `12%` of Gross (`1200 bps`) | **−€12.00** |
| **Stripe Processing Fee** | Exact fee from Stripe `BalanceTransaction` | **−€3.20** |
| **Caregiver Net Share** | `Gross − 12% − Stripe Fee` | **€84.80** |

If the policy is switched to **Platform Absorbs Stripe Fee** (future bookings):
- Caregiver Net Share = **`€88.00`** (`€100.00 − €12.00`)
- DomiCare Net Share = **`€8.80`** (`€12.00 − €3.20`)

---

### 2.4 When Do Caregivers Get Paid?
1. **Before Job Approval:** Funds stay safely in DomiCare Escrow (`Pending / Clearing`).
2. **After Family Approval:** Automatic transfer is sent to the caregiver's Stripe Connect account immediately *(if bank verification is complete)*.
3. **Stripe Clearing Period:**
   - First-time connected accounts: up to **7 days** (standard Stripe risk/settlement window).
   - Subsequent transfers: typically **2–3 business days**.
4. **Bank Payout:**
   - **Automatic Daily Payout** once balance becomes `available` (default schedule).
   - **Manual Request Payout** button is enabled when `payouts_enabled = true` and `Available Balance >= €50.00`.

---

### 2.5 Refunds, Disputes & Failed Payouts
- **Refund:** Booking is marked `refunded`; excluded from active revenue/earnings; amount returned to family's payment method.
- **Dispute / Issue Report:** Payout is paused while DomiCare Admin reviews the issue.
- **Failed Bank Payout:** Never counted as withdrawn. Clear actionable reason is shown (e.g., closed account, invalid account number, restricted bank, temporary processing error) along with either **Retry Payout** or **Update Bank Details in Stripe**.

---

## 3. Part 2 — Admin Portal Internal Guide (Admin Only)

> **INTERNAL ONLY:** Do **NOT** copy this section onto the public `/how-payments-work` page.

### 3.1 Admin Wallet 6 KPI Cards (`/admin/wallet`)

| KPI Card | Exact Formula (Active = `effective_status NOT IN ('refunded', 'disputed')`) | Source Table / Date Field |
|---|---|---|
| **Total Booking Revenue** | `SUM(gross_amount_cents)` on active earnings | `caregiver_earnings.created_at` |
| **Platform Revenue (12%)** | `SUM(platform_fee_cents) − SUM(stripe_fee_cents WHERE fee_bearer='platform')` | `caregiver_earnings.created_at` |
| **Caregiver Earnings** | `SUM(net_amount_cents)` strictly computed as `gross − platform_fee − caregiver_stripe_fee` | `caregiver_earnings.created_at` |
| **In Escrow (Pending)** | `SUM(net_amount_cents)` where `effective_status IN ('pending', 'eligible')` | `caregiver_earnings.created_at` |
| **Paid to Banks** | `SUM(amount_cents)` where `stripe_payouts.status = 'paid'` | `stripe_payouts.created_at` |
| **Stripe Fees** | `SUM(stripe_fee_cents)` on active earnings | `caregiver_earnings.created_at` |

### 3.2 Earning Lifecycle States (`effective_status`)
Derived centrally in `lib/wallet-service.ts` (`deriveEffectiveEarningStatus`) and `get_caregiver_wallet_summary` SQL RPC so an already-transferred or paid booking **can never show as `PENDING`**:

```mermaid
stateDiagram-v2
    [*] --> pending: Family pays booking
    pending --> eligible: Caregiver completes & Family approves<br/>(no verified bank yet)
    pending --> transferred: Family approves & Stripe Transfer created
    eligible --> transferred: Bank verified & auto-transfer runs
    transferred --> paid_out: Paid bank payouts >= net transfers
    pending --> refunded: Stripe charge.refunded
    transferred --> refunded: Stripe charge.refunded
    pending --> disputed: Stripe charge.dispute.created
    transferred --> disputed: Stripe charge.dispute.created
```

| State | Meaning | Counted in `In Escrow`? | Counted in Active Revenue? |
|---|---|---|---|
| `pending` | Paid, job in progress or awaiting family approval | **Yes** | **Yes** |
| `eligible` | Approved by family, waiting on Stripe Connect onboarding/transfer | **Yes** | **Yes** |
| `processing` | Transfer clearing | No | **Yes** |
| `transferred` | Sent to caregiver Stripe Connect account | No | **Yes** |
| `paid_out` | Covered by `paid` Stripe bank payouts | No | **Yes** |
| `refunded` | Refunded to family | No | **No** |
| `disputed` | Under dispute / held | No | **No** |

### 3.3 Marketplace Fee & Payout Policy Settings
Located in **Admin Wallet → Marketplace Fee & Payout Policy** (`/api/admin/wallet/settings`):
- **Platform Commission (`platform_fee_bps`):** Currently **locked at `1200` (12.00%)** in backend code — **not editable from the UI**.
- **Stripe Fee Bearer (`stripe_fee_policy`):** Editable from UI (`Caregiver Bears Stripe Fee` / `Platform Absorbs Stripe Fee`). Applies to **new payments going forward**.
- **Minimum Payout (`minimum_payout_cents`):** Editable from UI (default `5000` = **€50.00**).
- **Payout Schedule (`payout_schedule`):** Default `daily` (supports `manual`).

### 3.4 Admin Caregiver Financial Profile (`/admin/wallet/caregivers/[id]`)
- Automatically syncs live Stripe payouts & backfills missing Stripe fees before rendering.
- Shows **4 summary cards**: `Total Earned (Net)`, `Available Balance`, `Pending (Escrow)`, `Total Withdrawn` (plus failed payout count).
- Displays **Bookings & Earnings** (with `effective_status` badge), **Transfers** *(planned addition)*, and **Payouts** with exact dates & times.

### 3.5 Admin Dashboard Revenue Card (`/admin/dashboard`)
- Uses live `netPlatformRevenueCents` from `/api/admin/wallet`.
- Badge reads **`X Paid Jobs`** (matches `activeBookingsCount`, NOT just `completed` bookings).

### 3.6 Database Tables & RPC Reference
- `platform_settings` — Global wallet policy (`wallet_policy` JSONB).
- `caregiver_stripe_accounts` — Express account ID, onboarding state, `payouts_enabled`, requirements (zero raw bank credentials).
- `caregiver_earnings` — Authoritative per-booking split in integer EUR cents (`gross`, `platform_fee`, `stripe_fee`, `net`, `status`, `transfer_id`).
- `stripe_transfers` — Transfers from platform to caregiver Express accounts.
- `stripe_payouts` — Bank payouts from Express accounts to caregiver banks (`status`, `arrival_date`, `failure_code`).
- `caregiver_wallet_transactions` — Append-only audit ledger.
- `stripe_webhook_events` — Idempotent webhook deduplication log.
- `get_caregiver_wallet_summary(p_caregiver_id UUID)` — Transfer-aware RPC (updated via `20261221_fix_wallet_kpi_reconciliation.sql`).

---

## 4. Date & Time Filters — How Every Date Moves Money

### 4.1 Why `This Week` Can Show `€0.00` Revenue and `€1278.44` Paid to Banks
Each financial event happens on its **own real timestamp**:
1. **Family Pays Booking** → recorded in `caregiver_earnings.created_at` (e.g., **last week**).
2. **Family Approves Job** → recorded in `bookings.family_approved_at`.
3. **Transfer to Stripe Connect** → recorded in `stripe_transfers.created_at`.
4. **Bank Payout Settles** → recorded in `stripe_payouts.created_at` (e.g., **this week**).

So when Admin selects **`This Week`**:
- `Total Booking Revenue`, `Platform Revenue (12%)`, `Caregiver Earnings`, `In Escrow`, `Stripe Fees` = **`€0.00`** because **no new booking was paid this week**.
- `Paid to Banks` = **`€1278.44`** because **the bank payouts settled this week** (for bookings that were paid in a previous week).

### 4.2 Timestamp Reference Table

| Event | Database Field | Where It Appears / What It Filters |
|---|---|---|
| Booking created | `bookings.created_at` | Admin Bookings table (date filter) |
| Family paid | `caregiver_earnings.created_at` | Admin Revenue/Commission/Earnings/Fees/Escrow KPIs, Caregiver Earnings row, Family Paid Date |
| Caregiver marked complete | `bookings.completion_requested_at` | Approval queue ordering |
| Family approved job | `bookings.family_approved_at` | Receipts & detail pages |
| Sent to Stripe Connect | `stripe_transfers.created_at` | Transfers table & `Sent to Connect` |
| Bank payout created | `stripe_payouts.created_at` | `Paid to Banks` / `Total Withdrawn` & Payouts list |
| Estimated bank arrival | `stripe_payouts.arrival_date` | Payouts arrival date display |

---

## 5. Real Test-Data Walkthrough

Current live test dataset (3 active paid bookings):

| Caregiver | Booking(s) | Gross | 12% Fee | Stripe Fee | Formula Net (`Option A`) | Actual Stripe Payout | Status |
|---|---|---|---|---|---|---|---|
| **Aqib #1** (`aqibashraf397@gmail.com`) | 2 older test jobs | `€852.50` | `€102.30` | `€27.79` | **`€722.41`** | `€748.38` *(pre-fix test payout)* | `paid_out` |
| **Aqib #2** (`aqibashraf18632@gmail.com`) | 1 job (`#cdcb7bc2`) | `€625.00` | `€75.00` | `€19.94` | **`€530.06`** | `€530.06` (`po_1UnSknLegpHBNG8mvpfOuiWb`) | `paid_out` |
| **TOTAL (All Time)** | **3 paid jobs** | **`€1477.50`** | **`€177.30`** | **`€47.73`** | **`€1252.47`** | **`€1278.44`** | `In Escrow: €0.00` |

- **Formula check:** `€1477.50 − €177.30 − €47.73 = €1252.47` (exact to the cent).
- **Why `Paid to Banks` is `€25.97` higher (`€1278.44` vs `€1252.47`):** Only because Aqib #1's 2 old test payouts were sent by Stripe **before** the Stripe fee deduction fix. **Aqib #2 (`€530.06`) and every new booking match 1-to-1.**

---

## 6. Complete Edge-Case Matrix

| Scenario | Admin Portal | Caregiver Portal | Family Portal |
|---|---|---|---|
| **Paid, job active** | In Escrow (`+net`), Revenue (`+gross`) | Pending / Clearing (`Escrow`) | Held Safely (`+gross`), `Held in Escrow` |
| **Caregiver marks complete** | Unchanged (still Escrow) | Unchanged (awaiting approval) | Pending Approvals `+1`, `Awaiting Your Approval` |
| **Family approves (bank verified)** | Escrow `−net`, Sent to Connect `+net` | Moves to Clearing → Available | Held Safely `−gross`, `Completed & Released` |
| **Family approves (bank NOT connected)** | Stays in Escrow (`eligible`) | Stays in Pending / Clearing (`eligible`) | Held Safely `−gross`, `Approved (Releasing)` |
| **Bank payout paid** | Paid to Banks `+payout` | Available `−payout`, Total Withdrawn `+payout` | `Completed & Released` |
| **Bank payout failed** | Alert + Failed count (not Paid to Banks) | Error banner + Retry / Update Bank button | Unchanged (`Completed & Released`) |
| **Booking refunded** | Excluded from Revenue/Fees/Earnings | Excluded from Total Earned/Fees | Excluded from Total Paid, `Refunded` |
| **Dispute / Issue reported** | Excluded from active KPIs; Alert shown | Held; excluded from active KPIs | Excluded from Total Paid, `Disputed (Held)` |
| **Duplicate webhook replayed** | No duplicate row; status never downgraded | No duplicate earning; status stays `paid_out` | No change |

---

## 7. Planned UI Improvements (Pending Approval)

These code changes have **NOT** been applied yet — waiting for your review of this document first:
1. Remove the pills bar (`Sent to Connect`, etc.) underneath the 6 KPI cards on `/admin/wallet`.
2. Add exact **Date & Time** on every detail row across **Admin**, **Caregiver**, and **Family** portals (including a **Transfers** table on `/admin/wallet/caregivers/[id]`).
3. Make date filtering 100% consistent across the entire Admin Wallet component + show active `from → to` range clearly.
4. Create public **`/how-payments-work`** page (using **Part 1 only — NO Admin internals**) and link it in the **Footer** under `Resources` (alongside Privacy Policy & Terms of Service).
5. Place **Part 2 (Admin Guide)** exclusively inside the **Admin Portal** (not public).
