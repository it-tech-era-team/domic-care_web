import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import {
  stripe,
  calculateBookingSplit,
} from "@/lib/stripe";
import {
  COMMITTED_BOOKING_STATUSES,
  findOverlappingBooking,
} from "@/lib/booking-helpers";
import {
  recordBookingPaymentSucceeded,
  executeCaregiverTransferForBooking,
  notifyAdminsFinancialAlert,
  getWalletPolicy,
} from "@/lib/wallet-service";
import { calculatePenaltyCents } from "@/lib/visit-tracking";
import {
  sendClientPaymentReceiptEmail,
  sendCaregiverPaymentReceivedEmail,
  sendBookingAcceptedByCaregiverEmail,
} from "@/lib/email";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await verifyRequestSession(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: bookingId } = await params;
    const body = await req.json().catch(() => ({}));
    const { status, paymentStatus, paymentIntentId, action, reason, thumbsRating, rating, comment } = body;

    const validStatuses = [
      "pending",
      "awaiting_payment",
      "accepted",
      "awaiting_family_approval",
      "rejected",
      "completed",
      "cancelled",
    ];
    if (status && !validStatuses.includes(status)) {
      return NextResponse.json({ error: "Invalid status value" }, { status: 400 });
    }

    const supabase = createServerSupabaseClient();

    // 1. Fetch current booking details
    const { data: booking, error: fetchError } = await supabase
      .from("bookings")
      .select(`
        id,
        user_id,
        caregiver_id,
        status,
        start_date,
        end_date,
        location,
        total_amount,
        platform_fee,
        caregiver_payout,
        payment_status,
        payment_intent_id,
        transfer_id,
        family_dispute_reason,
        penalty_status,
        penalty_amount_cents,
        services (
          name
        ),
        caregiver_profiles (
          id,
          stripe_account_id,
          payouts_enabled,
          profiles (
            full_name,
            email
          )
        ),
        profiles!bookings_user_id_fkey (
          full_name,
          email
        )
      `)
      .eq("id", bookingId)
      .single();

    if (fetchError || !booking) {
      if (fetchError) console.error("[PATCH /api/bookings/[id]] Fetch Error:", fetchError);
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    const isCaregiver = user.id === booking.caregiver_id;
    const isClient = user.id === booking.user_id;
    const isAdmin = user.role === "admin";

    if (!isAdmin && !isCaregiver && !isClient) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Determine target status
    let targetStatus = status || booking.status;

    // Caregiver accepts -> check for overlapping committed bookings before transitioning to awaiting_payment
    const isCaregiverAccepting =
      isCaregiver &&
      booking.status === "pending" &&
      (status === "accepted" || status === "awaiting_payment");

    if (isCaregiverAccepting) {
      targetStatus = "awaiting_payment";

      if (booking.start_date && booking.end_date) {
        const { data: candidateConflicts, error: conflictError } = await supabase
          .from("bookings")
          .select("id, start_date, end_date, status")
          .eq("caregiver_id", booking.caregiver_id)
          .neq("id", booking.id)
          .in("status", [...COMMITTED_BOOKING_STATUSES])
          .lt("start_date", booking.end_date)
          .gt("end_date", booking.start_date);

        if (conflictError) {
          console.error("[PATCH /api/bookings/[id]] Overlap check error:", conflictError);
          return NextResponse.json(
            { error: "Unable to verify schedule availability. Please try again." },
            { status: 500 }
          );
        }

        const overlapping = findOverlappingBooking(
          { id: booking.id, start_date: booking.start_date, end_date: booking.end_date },
          candidateConflicts || []
        );

        if (overlapping) {
          const statusLabel =
            overlapping.status === "awaiting_payment"
              ? "Awaiting Payment"
              : "Confirmed";
          return NextResponse.json(
            {
              error: `Your time is already booked (${statusLabel}). Please release that slot or select a different time.`,
              code: "TIME_SLOT_CONFLICT",
              conflictingBookingId: overlapping.id,
              conflictingStatus: overlapping.status,
              conflictingStartDate: overlapping.start_date,
              conflictingEndDate: overlapping.end_date,
            },
            { status: 409 }
          );
        }
      }
    }

    // Caregiver releasing an unpaid awaiting_payment / pending slot is allowed;
    // block cancelling already-paid bookings directly without refund workflow.
    if (isCaregiver && !isAdmin && status === "cancelled") {
      if (booking.payment_status === "paid" || booking.payment_status === "transferred") {
        return NextResponse.json(
          { error: "Cannot cancel a paid booking directly. Please contact support." },
          { status: 400 }
        );
      }
      targetStatus = "cancelled";
    }

    // Client cancelling their own pending (or unpaid awaiting_payment) request
    if (isClient && !isAdmin && status === "cancelled") {
      if (booking.payment_status === "paid" || booking.payment_status === "transferred") {
        return NextResponse.json(
          { error: "Cannot cancel a paid booking directly. Please contact support." },
          { status: 400 }
        );
      }
      if (booking.status !== "pending" && booking.status !== "awaiting_payment") {
        return NextResponse.json(
          { error: "This request can no longer be cancelled because it has already been processed." },
          { status: 409 }
        );
      }
      targetStatus = "cancelled";
    }

    // Caregiver marks job finished -> requires Family approval before funds transfer
    if (isCaregiver && !isAdmin && status === "completed") {
      targetStatus = "awaiting_family_approval";
    }

    // Family (or Admin) approves completion -> marks completed & triggers automatic Stripe transfer (unless penalty pending review)
    const isApprovingCompletion =
      (isClient || isAdmin) &&
      (action === "approve_completion" || (status === "completed" && booking.status === "awaiting_family_approval"));

    const isAlreadyDisputed =
      booking.payment_status === "disputed" || Boolean((booking as any).family_dispute_reason);

    if (isApprovingCompletion) {
      if (isAlreadyDisputed && !isAdmin) {
        return NextResponse.json(
          { error: "An issue has already been reported on this booking. Admin is reviewing it." },
          { status: 409 }
        );
      }
      if (booking.status !== "awaiting_family_approval" && !isAdmin) {
        return NextResponse.json(
          { error: "Booking is not awaiting family completion approval" },
          { status: 400 }
        );
      }
      targetStatus = "completed";
    }

    const isReportingIssue = (isClient || isAdmin) && action === "report_issue";
    if (isReportingIssue && (booking.payment_status === "transferred" || Boolean(booking.transfer_id))) {
      return NextResponse.json(
        { error: "This booking payout has already been finalized and transferred." },
        { status: 409 }
      );
    }
    if (isReportingIssue && isAlreadyDisputed) {
      return NextResponse.json(
        { error: "An issue has already been reported for this booking and is under admin review." },
        { status: 409 }
      );
    }

    const updatePayload: Record<string, any> = {
      status: targetStatus,
      updated_at: new Date().toISOString(),
    };

    if (targetStatus === "awaiting_family_approval" && booking.status !== "awaiting_family_approval") {
      updatePayload.completion_requested_at = new Date().toISOString();
    }

    if (isApprovingCompletion) {
      updatePayload.family_approved_at = new Date().toISOString();
      updatePayload.family_approved_by = user.id;
      if (thumbsRating === "like" || thumbsRating === "dislike") {
        updatePayload.family_thumbs_rating = thumbsRating;
      }
      if (thumbsRating === "dislike") {
        const policy = await getWalletPolicy();
        const grossCents = Math.round(Number(booking.total_amount || 0) * 100);
        const penaltyCents = calculatePenaltyCents(grossCents, policy.penalty_bps);
        updatePayload.penalty_bps = policy.penalty_bps;
        updatePayload.penalty_amount_cents = penaltyCents;
        updatePayload.penalty_status = "pending_review";
        updatePayload.penalty_reason =
          typeof comment === "string" && comment.trim()
            ? `Family rated Dislike on completion: ${comment.trim().slice(0, 300)}`
            : "Family rated Dislike upon visit completion.";
      }
    }

    if (isReportingIssue) {
      const cleanReason =
        typeof reason === "string" && reason.trim()
          ? reason.trim().slice(0, 1000)
          : "Family reported an issue with job completion.";
      updatePayload.payment_status = "disputed";
      updatePayload.family_dispute_reason = cleanReason;
      updatePayload.family_thumbs_rating = thumbsRating === "like" ? "like" : "dislike";
      const policy = await getWalletPolicy();
      const grossCents = Math.round(Number(booking.total_amount || 0) * 100);
      const penaltyCents = calculatePenaltyCents(grossCents, policy.penalty_bps);
      updatePayload.penalty_bps = policy.penalty_bps;
      updatePayload.penalty_amount_cents = penaltyCents;
      updatePayload.penalty_status = "pending_review";
      updatePayload.penalty_reason = `Family reported issue: ${cleanReason}`;
    }

    // Verify PaymentIntent with Stripe before marking booking paid (strictly no mock/unverified paid states)
    const effectivePiId = paymentIntentId || booking.payment_intent_id;
    if (paymentStatus === "paid") {
      if (
        !effectivePiId ||
        effectivePiId.startsWith("pi_sandbox_") ||
        effectivePiId.startsWith("pi_mock_")
      ) {
        return NextResponse.json(
          { error: "A verified Stripe PaymentIntent is required to mark a booking paid." },
          { status: 400 }
        );
      }

      try {
        const verified = await recordBookingPaymentSucceeded({
          bookingId: booking.id,
          paymentIntentId: effectivePiId,
        });
        updatePayload.payment_status = "paid";
        updatePayload.payment_intent_id = effectivePiId;
        updatePayload.total_amount = Number((verified.split.grossAmountCents / 100).toFixed(2));
        updatePayload.platform_fee = Number((verified.split.platformFeeCents / 100).toFixed(2));
        updatePayload.stripe_fee = Number((verified.split.stripeFeeCents / 100).toFixed(2));
        updatePayload.caregiver_payout = Number((verified.split.caregiverNetCents / 100).toFixed(2));
      } catch (verifyErr: any) {
        return NextResponse.json(
          { error: verifyErr?.message || "PaymentIntent verification failed" },
          { status: 400 }
        );
      }
    } else if (paymentStatus) {
      updatePayload.payment_status = paymentStatus;
    }

    if (paymentIntentId && !updatePayload.payment_intent_id) {
      updatePayload.payment_intent_id = paymentIntentId;
    }

    // 2. Handling Completion & Automatic Stripe Transfer ONLY after Family approval (or Admin completion)
    if (targetStatus === "completed" && !isReportingIssue) {
      const totalAmountUSD = Number(booking.total_amount || 0);
      if (totalAmountUSD > 0 && !updatePayload.total_amount) {
        const split = calculateBookingSplit(totalAmountUSD);
        updatePayload.total_amount = split.totalAmountUSD;
        updatePayload.platform_fee = split.platformFeeUSD;
        updatePayload.caregiver_payout = split.caregiverPayoutUSD;
      }
    }

    // 3. Update DB
    const { error: updateError } = await supabase
      .from("bookings")
      .update(updatePayload)
      .eq("id", bookingId);

    if (updateError) {
      console.error("[PATCH /api/bookings/[id]] Update Error:", updateError);
      return NextResponse.json({ error: updateError.message }, { status: 400 });
    }

    // Optionally record family's completion rating/review in one step
    if (
      isApprovingCompletion &&
      isClient &&
      typeof rating === "number" &&
      rating >= 1 &&
      rating <= 5
    ) {
      try {
        await supabase.from("reviews").insert({
          booking_id: booking.id,
          user_id: booking.user_id,
          caregiver_id: booking.caregiver_id,
          reviewer_role: "user",
          rating: Math.round(rating),
          comment: typeof comment === "string" ? comment.trim().slice(0, 1000) : "",
        });
      } catch {
        // Non-fatal if review already exists
      }
    }

    // Trigger automatic Stripe Transfer after Family approves completion ONLY when no penalty review is pending
    const hasPendingPenaltyReview =
      updatePayload.penalty_status === "pending_review" ||
      (!isAdmin && (booking as any).penalty_status === "pending_review");

    let transferResult: { alreadyTransferred?: boolean; zeroNetTransfer?: boolean; deferred?: boolean; transferId?: string | null; reason?: string } | null = null;
    if (targetStatus === "completed" && !isReportingIssue) {
      if (hasPendingPenaltyReview) {
        updatePayload.payment_status = "payout_pending";
        await supabase
          .from("bookings")
          .update({ payment_status: "payout_pending", updated_at: new Date().toISOString() })
          .eq("id", booking.id);
        await notifyAdminsFinancialAlert(
          "Penalty Review Required Before Payout",
          `Booking ${booking.id} was marked complete with a pending penalty review. Open Reported Issues to apply or waive penalty and release payout.`
        );
      } else {
        transferResult = await executeCaregiverTransferForBooking(booking.id);
        if (transferResult?.transferId) {
          updatePayload.transfer_id = transferResult.transferId;
          updatePayload.payment_status = "transferred";
        } else if (transferResult?.zeroNetTransfer) {
          updatePayload.payment_status = "transferred";
        } else if (transferResult?.deferred) {
          updatePayload.payment_status = "payout_pending";
        }
      }
    }

    // Notify Family when Caregiver requests completion approval
    if (targetStatus === "awaiting_family_approval" && booking.status !== "awaiting_family_approval") {
      await supabase.from("notifications").insert({
        user_id: booking.user_id,
        title: "Job Completion Approval Required",
        message: "Your caregiver marked this booking as completed. Please confirm in Payments or Bookings to release payment.",
        type: "booking_update",
        is_read: false,
      });
    }

    if (isReportingIssue) {
      await supabase
        .from("caregiver_earnings")
        .update({ status: "disputed", updated_at: new Date().toISOString() })
        .eq("booking_id", booking.id)
        .in("status", ["pending", "eligible"]);

      await notifyAdminsFinancialAlert(
        "Family Reported Job Completion Issue",
        `Family reported an issue on booking ${booking.id}: ${updatePayload.family_dispute_reason}. Funds remain held.`
      );
    }

    // 4. Notifications & Auto-Conversation setup
    const b = booking as any;
    const serviceName = (Array.isArray(b.services) ? b.services[0]?.name : b.services?.name) || "Care";
    const dateOnly = b.start_date.split("T")[0];
    const cgProf = Array.isArray(b.caregiver_profiles) ? b.caregiver_profiles[0] : b.caregiver_profiles;
    const cgProfSub = cgProf ? (Array.isArray(cgProf.profiles) ? cgProf.profiles[0] : cgProf.profiles) : null;
    const caregiverName = cgProfSub?.full_name || "Caregiver";

    if (targetStatus === "awaiting_payment" && booking.status === "pending") {
      // 1. Notification on Caregiver Accept
      await supabase.from("notifications").insert({
        user_id: b.user_id,
        title: "Booking Request Accepted!",
        message: `${caregiverName} accepted your ${serviceName} booking for ${dateOnly}. Please complete payment to confirm.`,
        type: "booking_update",
        is_read: false,
      });

      // 2. Chat Conversation Setup on Accept (strictly NO "paid" text)
      try {
        const { data: existingConv } = await supabase
          .from("conversations")
          .select("id")
          .eq("user_id", b.user_id)
          .eq("caregiver_id", b.caregiver_id)
          .maybeSingle();

        let conversationId = existingConv?.id;

        if (!conversationId) {
          const { data: newConv } = await supabase
            .from("conversations")
            .insert({
              user_id: b.user_id,
              caregiver_id: b.caregiver_id,
            })
            .select("id")
            .single();

          conversationId = newConv?.id;
        }

        if (conversationId) {
          await supabase.from("messages").insert({
            conversation_id: conversationId,
            sender_id: b.caregiver_id,
            message: `Booking Confirmed! The caregiver has accepted your request. Please complete payment to confirm your appointment schedule.`,
            read: false,
          });
        }
      } catch (convErr) {
        console.error("[PATCH /api/bookings/[id]] Auto-Chat Error:", convErr);
      }

      // 3. Email family that caregiver accepted and payment is ready
      const clientEmail = (b.profiles as any)?.email;
      const clientName = (b.profiles as any)?.full_name || "Client";
      if (clientEmail) {
        const appointmentDate = new Date(b.start_date);
        const formattedDate = !isNaN(appointmentDate.getTime())
          ? appointmentDate.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
          : dateOnly;
        try {
          await sendBookingAcceptedByCaregiverEmail({
            to: clientEmail,
            userName: clientName,
            caregiverName,
            serviceName,
            appointmentDateTime: formattedDate,
            location: b.location || "Client address",
            totalAmount: updatePayload.total_amount || booking.total_amount || 0,
            bookingId: booking.id,
          });
        } catch (emailErr) {
          console.error("[PATCH /api/bookings/[id]] Accept email error:", emailErr);
        }
      }
    } else if (paymentStatus === "paid") {
      // Payment Completed - Auto-Chat Message
      try {
        const { data: existingConv } = await supabase
          .from("conversations")
          .select("id")
          .eq("user_id", b.user_id)
          .eq("caregiver_id", b.caregiver_id)
          .maybeSingle();

        let conversationId = existingConv?.id;

        if (!conversationId) {
          const { data: newConv } = await supabase
            .from("conversations")
            .insert({
              user_id: b.user_id,
              caregiver_id: b.caregiver_id,
            })
            .select("id")
            .single();

          conversationId = newConv?.id;
        }

        if (conversationId) {
          await supabase.from("messages").insert({
            conversation_id: conversationId,
            sender_id: b.caregiver_id,
            message: `Payment Confirmed! 🎉 Payment for ${serviceName} on ${dateOnly} is complete. Your schedule is locked in!`,
            read: false,
          });
        }
      } catch (convErr) {
        console.error("[PATCH /api/bookings/[id]] Payment Auto-Chat Error:", convErr);
      }

      // Dispatch Dual Role-Specific Emails via Nodemailer
      const clientEmail = (b.profiles as any)?.email;
      const clientName = (b.profiles as any)?.full_name || "Client";
      const caregiverEmail = (cgProfSub as any)?.email;

      const appointmentDate = new Date(b.start_date);
      const formattedDate = !isNaN(appointmentDate.getTime())
        ? appointmentDate.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
        : dateOnly;

      // 1. Client Receipt Email & 2. Caregiver Payment Received Email (awaited safely)
      const paymentEmails: Promise<any>[] = [];
      if (clientEmail) {
        paymentEmails.push(
          sendClientPaymentReceiptEmail({
            to: clientEmail,
            userName: clientName,
            caregiverName,
            serviceName,
            appointmentDateTime: formattedDate,
            location: b.location || "Client address",
            caregiverPayout: updatePayload.caregiver_payout || booking.caregiver_payout || 0,
            platformFee: updatePayload.platform_fee || booking.platform_fee || 0,
            totalAmount: updatePayload.total_amount || booking.total_amount || 0,
            bookingId: booking.id,
          })
        );
      }

      if (caregiverEmail) {
        paymentEmails.push(
          sendCaregiverPaymentReceivedEmail({
            to: caregiverEmail,
            caregiverName,
            clientName,
            serviceName,
            appointmentDateTime: formattedDate,
            location: b.location || "Client address",
            caregiverPayout: updatePayload.caregiver_payout || booking.caregiver_payout || 0,
            bookingId: booking.id,
          })
        );
      }

      if (paymentEmails.length > 0) {
        await Promise.allSettled(paymentEmails).catch((emailErr) =>
          console.error("[PATCH /api/bookings/[id]] Payment email error:", emailErr)
        );
      }
    }

    return NextResponse.json({
      success: true,
      bookingStatus: targetStatus,
      paymentStatus: updatePayload.payment_status || booking.payment_status,
      transferId: updatePayload.transfer_id || booking.transfer_id,
    });
  } catch (err) {
    console.error("[PATCH /api/bookings/[id]]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
