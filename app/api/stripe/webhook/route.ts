import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { stripe, SETTLEMENT_CURRENCY } from "@/lib/stripe";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import {
  recordBookingPaymentSucceeded,
  syncCaregiverStripeAccountRecord,
  upsertPayoutFromWebhook,
  notifyAdminsFinancialAlert,
} from "@/lib/wallet-service";

export const dynamic = "force-dynamic";

function verifyWebhookSignature(rawBody: string, signature: string): Stripe.Event {
  const secrets = [
    process.env.STRIPE_WEBHOOK_SECRET,
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET,
  ].filter((s): s is string => Boolean(s && s.trim().length > 0));

  if (secrets.length === 0) {
    throw new Error("STRIPE_WEBHOOK_SECRET is not configured.");
  }

  let lastError: any = null;
  for (const secret of secrets) {
    try {
      return stripe.webhooks.constructEvent(rawBody, signature, secret);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error("Webhook signature verification failed.");
}

export async function POST(req: NextRequest) {
  const signature = req.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing stripe-signature header" }, { status: 400 });
  }

  let event: Stripe.Event;
  let rawBody = "";

  try {
    rawBody = await req.text();
    event = verifyWebhookSignature(rawBody, signature);
  } catch (err: any) {
    console.error("[Stripe Webhook] Signature verification failed:", err?.message || err);
    return NextResponse.json(
      { error: `Webhook signature verification failed: ${err?.message || "Invalid signature"}` },
      { status: 400 }
    );
  }

  const supabase = createServerSupabaseClient();

  // Idempotent deduplication on event.id
  const { data: isNew, error: dedupErr } = await supabase.rpc("record_stripe_event_if_new", {
    p_stripe_event_id: event.id,
    p_event_type: event.type,
    p_account_id: event.account || null,
    p_payload: event as any,
  });

  if (dedupErr) {
    console.error("[Stripe Webhook] Deduplication RPC error:", dedupErr);
    return NextResponse.json({ error: "Event deduplication failed" }, { status: 500 });
  }

  if (isNew === false) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  try {
    switch (event.type) {
      case "account.updated": {
        const account = event.data.object as Stripe.Account;
        const caregiverId = account.metadata?.caregiver_id;
        let resolvedCaregiverId = caregiverId;

        if (!resolvedCaregiverId) {
          const { data: existing } = await supabase
            .from("caregiver_stripe_accounts")
            .select("caregiver_id")
            .eq("stripe_account_id", account.id)
            .maybeSingle();
          resolvedCaregiverId = existing?.caregiver_id;
        }

        if (resolvedCaregiverId) {
          await syncCaregiverStripeAccountRecord(resolvedCaregiverId, account);
        }
        break;
      }

      case "payment_intent.succeeded": {
        const pi = event.data.object as Stripe.PaymentIntent;
        const bookingId = pi.metadata?.booking_id;
        if (bookingId) {
          await recordBookingPaymentSucceeded({
            bookingId,
            paymentIntentId: pi.id,
            chargeId: typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id,
          });
        }
        break;
      }

      case "payment_intent.payment_failed": {
        const pi = event.data.object as Stripe.PaymentIntent;
        const bookingId = pi.metadata?.booking_id;
        if (bookingId) {
          await supabase
            .from("bookings")
            .update({
              payment_status: "failed",
              updated_at: new Date().toISOString(),
            })
            .eq("id", bookingId);
        }
        break;
      }

      case "charge.succeeded": {
        const charge = event.data.object as Stripe.Charge;
        const piId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
        const bookingId = charge.metadata?.booking_id;
        if (piId && bookingId) {
          await recordBookingPaymentSucceeded({
            bookingId,
            paymentIntentId: piId,
            chargeId: charge.id,
          });
        }
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        const piId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
        if (piId) {
          const { data: earning } = await supabase
            .from("caregiver_earnings")
            .select("*")
            .eq("payment_intent_id", piId)
            .maybeSingle();

          if (earning) {
            await supabase
              .from("caregiver_earnings")
              .update({ status: "refunded", updated_at: new Date().toISOString() })
              .eq("id", earning.id);

            await supabase
              .from("bookings")
              .update({ payment_status: "refunded", updated_at: new Date().toISOString() })
              .eq("id", earning.booking_id);

            await supabase.from("caregiver_wallet_transactions").insert({
              caregiver_id: earning.caregiver_id,
              booking_id: earning.booking_id,
              earning_id: earning.id,
              type: "refund",
              direction: "debit",
              amount_cents: earning.net_amount_cents,
              currency: SETTLEMENT_CURRENCY,
              status: "completed",
              stripe_reference_id: `${charge.id}_refund`,
              description: `Booking refunded for #${earning.booking_id.slice(0, 8)}`,
            });
          }
        }
        break;
      }

      case "charge.dispute.created": {
        const dispute = event.data.object as Stripe.Dispute;
        const piId =
          typeof dispute.payment_intent === "string"
            ? dispute.payment_intent
            : dispute.payment_intent?.id;

        if (piId) {
          const { data: earning } = await supabase
            .from("caregiver_earnings")
            .select("*")
            .eq("payment_intent_id", piId)
            .maybeSingle();

          if (earning) {
            await supabase
              .from("caregiver_earnings")
              .update({ status: "disputed", updated_at: new Date().toISOString() })
              .eq("id", earning.id);

            await supabase.from("caregiver_wallet_transactions").insert({
              caregiver_id: earning.caregiver_id,
              booking_id: earning.booking_id,
              earning_id: earning.id,
              type: "dispute",
              direction: "debit",
              amount_cents: dispute.amount,
              currency: SETTLEMENT_CURRENCY,
              status: "pending",
              stripe_reference_id: dispute.id,
              description: `Stripe dispute opened (${dispute.reason || "disputed"}) for #${earning.booking_id.slice(0, 8)}`,
            });

            await notifyAdminsFinancialAlert(
              "Stripe Dispute Created",
              `Dispute ${dispute.id} (€${(dispute.amount / 100).toFixed(2)}) opened on booking ${earning.booking_id}.`
            );
          }
        }
        break;
      }

      case "transfer.created": {
        const transfer = event.data.object as Stripe.Transfer;
        await supabase
          .from("stripe_transfers")
          .update({ status: "created", updated_at: new Date().toISOString() })
          .eq("stripe_transfer_id", transfer.id);
        break;
      }

      case "transfer.reversed": {
        const transfer = event.data.object as Stripe.Transfer;
        const { data: transferRow } = await supabase
          .from("stripe_transfers")
          .update({
            status: "reversed",
            reversed_amount_cents: transfer.amount_reversed,
            updated_at: new Date().toISOString(),
          })
          .eq("stripe_transfer_id", transfer.id)
          .select("*")
          .maybeSingle();

        if (transferRow) {
          await supabase.from("caregiver_wallet_transactions").insert({
            caregiver_id: transferRow.caregiver_id,
            booking_id: transferRow.booking_id,
            transfer_id: transferRow.id,
            type: "adjustment",
            direction: "debit",
            amount_cents: transfer.amount_reversed,
            currency: SETTLEMENT_CURRENCY,
            status: "completed",
            stripe_reference_id: `${transfer.id}_rev`,
            description: `Transfer reversed for booking #${transferRow.booking_id.slice(0, 8)}`,
          });
        }
        break;
      }

      case "payout.created":
      case "payout.updated":
      case "payout.paid":
      case "payout.failed": {
        const payout = event.data.object as Stripe.Payout;
        const accountId = event.account;
        if (accountId) {
          await upsertPayoutFromWebhook(accountId, payout);
        }
        break;
      }

      default:
        await supabase
          .from("stripe_webhook_events")
          .update({ processing_status: "ignored", processed_at: new Date().toISOString() })
          .eq("stripe_event_id", event.id);
        return NextResponse.json({ received: true, ignored: true });
    }

    await supabase
      .from("stripe_webhook_events")
      .update({ processing_status: "processed", processed_at: new Date().toISOString() })
      .eq("stripe_event_id", event.id);

    return NextResponse.json({ received: true });
  } catch (err: any) {
    console.error(`[Stripe Webhook] Handler error for ${event.type}:`, err);
    await supabase
      .from("stripe_webhook_events")
      .update({
        processing_status: "failed",
        error_message: err?.message || "Unknown error",
        processed_at: new Date().toISOString(),
      })
      .eq("stripe_event_id", event.id);

    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
