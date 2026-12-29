import { NextRequest } from "next/server";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession, clearAuthCookies } from "@/lib/supabase-auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import {
  buildAnonymizedProfileUpdate,
  validateAccountDeletionPreconditions,
} from "@/lib/auth-security";
import { sanitizeDeletionReasons } from "@/lib/password-reset-otp";
import { sendAccountDeletionConfirmationEmail } from "@/lib/email";

export async function POST(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user) {
      return apiError("UNAUTHORIZED", "You must be logged in to delete your account.", 401);
    }

    const body = await req.json().catch(() => ({}));
    const password = typeof body?.password === "string" ? body.password : "";
    const confirmation = typeof body?.confirmation === "string" ? body.confirmation : "";
    const { reasons, otherReason } = sanitizeDeletionReasons(body?.reasons, body?.otherReason);

    const supabaseServer = createServerSupabaseClient();

    // 1. Fetch profile, active/escrow bookings, and any historical bookings in parallel
    const [{ data: profile }, { data: activeBookings }, { data: anyBookings }] = await Promise.all([
      supabaseServer
        .from("profiles")
        .select("id, full_name, email, role, password_hash, is_deleted")
        .eq("id", user.id)
        .maybeSingle(),
      supabaseServer
        .from("bookings")
        .select("id, status")
        .or(`user_id.eq.${user.id},caregiver_id.eq.${user.id}`)
        .in("status", ["accepted", "awaiting_family_approval"])
        .limit(1),
      supabaseServer
        .from("bookings")
        .select("id")
        .or(`user_id.eq.${user.id},caregiver_id.eq.${user.id}`)
        .limit(1),
    ]);

    if (!profile || profile.is_deleted) {
      return apiError("NOT_FOUND", "Account not found or already deleted.", 404);
    }

    const hasPasswordAuth = Boolean(profile.password_hash);
    const guard = validateAccountDeletionPreconditions({
      role: profile.role || user.role,
      hasActiveBookings: Boolean(activeBookings && activeBookings.length > 0),
      hasPasswordAuth,
      passwordProvided: password,
      confirmationText: confirmation,
    });

    if (!guard.allowed) {
      return apiError(guard.code || "DELETE_BLOCKED", guard.message || "Cannot delete account.", guard.statusCode);
    }

    // 2. Verify password for email/password accounts
    if (hasPasswordAuth) {
      let passwordValid = false;
      if (profile.password_hash) {
        try {
          passwordValid = await bcrypt.compare(password, profile.password_hash);
        } catch {}
      }

      if (!passwordValid && profile.email) {
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (url && anonKey) {
          const anonClient = createClient(url, anonKey, { auth: { persistSession: false } });
          const { data: signInData } = await anonClient.auth.signInWithPassword({
            email: profile.email,
            password,
          });
          if (signInData?.user?.id === user.id) {
            passwordValid = true;
          }
        }
      }

      if (!passwordValid) {
        return apiError("INVALID_PASSWORD", "Incorrect password. Please try again.", 403);
      }
    }

    // Capture real email & name BEFORE anonymization so confirmation email can be dispatched
    const realEmail = (profile.email || user.email || "").trim();
    const realFullName = (profile.full_name || user.fullName || "DomicCare User").trim();
    const realRole = profile.role || user.role || "user";
    const deletedAt = new Date().toISOString();

    // 3. Soft-delete & anonymize profile (preserves ledger/booking audit integrity)
    const anonymized = buildAnonymizedProfileUpdate(user.id);
    const { error: updateErr } = await supabaseServer
      .from("profiles")
      .update(anonymized)
      .eq("id", user.id);

    if (updateErr) {
      console.error("[POST /api/account/delete] Profile anonymize error:", updateErr);
      return apiError("DELETE_FAILED", "Could not delete account right now. Please try again.", 500);
    }

    // 4. Record non-PII deletion feedback (reasons / comment) if provided
    if (reasons.length > 0 || otherReason.length > 0) {
      try {
        await supabaseServer.from("account_deletion_feedback").insert({
          user_id: user.id,
          role: realRole,
          reasons,
          other_reason: otherReason,
          deleted_at: deletedAt,
        });
      } catch (feedbackErr) {
        console.warn("[POST /api/account/delete] Feedback log warning:", feedbackErr);
      }
    }

    // 5. Hide caregiver listing from marketplace if caregiver
    if (realRole === "caregiver") {
      await supabaseServer
        .from("caregiver_profiles")
        .update({
          approval_status: "rejected",
          address: "",
          city: "",
          bio: "",
          updated_at: deletedAt,
        })
        .eq("id", user.id);
    }

    // 6. Permanently revoke Supabase Auth access & release OAuth identities so user can cleanly re-signup later
    const hasHistoricalBookings = Boolean(anyBookings && anyBookings.length > 0);
    const tombstoneAuthUser = async () => {
      const randomPassword = crypto.randomBytes(32).toString("hex");
      await supabaseServer.auth.admin.updateUserById(user.id, {
        email: anonymized.email,
        password: randomPassword,
        email_confirm: true,
        ban_duration: "none",
        user_metadata: {
          is_deleted: true,
          role_confirmed: false,
        },
      });
      const { error: unlinkErr } = await supabaseServer.rpc(
        "release_deleted_auth_identities",
        { p_user_id: user.id }
      );
      if (unlinkErr) {
        console.warn("[POST /api/account/delete] release_deleted_auth_identities warning:", unlinkErr);
      }
    };

    try {
      if (!hasHistoricalBookings) {
        const { error: deleteAuthErr } = await supabaseServer.auth.admin.deleteUser(user.id);
        if (deleteAuthErr) {
          console.warn("[POST /api/account/delete] Hard auth delete fallback to tombstone:", deleteAuthErr);
          await tombstoneAuthUser();
        }
      } else {
        await tombstoneAuthUser();
      }
    } catch (authErr) {
      console.warn("[POST /api/account/delete] Supabase auth revoke warning:", authErr);
    }

    // 7. Send Account Deletion Confirmation Email to user's original email address
    let emailSent = false;
    if (realEmail && !realEmail.endsWith(".invalid")) {
      try {
        const emailResult = await sendAccountDeletionConfirmationEmail({
          to: realEmail,
          fullName: realFullName,
          deletedAt,
        });
        emailSent = Boolean((emailResult as any)?.success !== false);
      } catch (emailErr) {
        console.warn("[POST /api/account/delete] Confirmation email warning:", emailErr);
      }
    }

    // 8. Clear all web auth cookies cleanly (host-only + shared domain)
    const response = apiSuccess({
      deleted: true,
      emailSent,
      message: "Your account has been permanently deleted.",
    });
    clearAuthCookies(response, req);

    return response;
  } catch (err: any) {
    console.error("[POST /api/account/delete] Error:", err);
    return apiError("INTERNAL_ERROR", "An unexpected error occurred while deleting your account.", 500);
  }
}
