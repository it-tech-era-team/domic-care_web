import { NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { isValidEmailFormat } from "@/lib/auth-security";
import {
  OTP_EXPIRY_SECONDS,
  generateResetToken,
  hashSecret,
  isOtpExpired,
  isValidOtpFormat,
  timingSafeHashMatch,
} from "@/lib/password-reset-otp";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const otp = typeof body?.otp === "string" ? body.otp.trim() : "";

    if (!isValidEmailFormat(email)) {
      return apiError("VALIDATION_ERROR", "Please provide a valid email address.", 400);
    }
    if (!isValidOtpFormat(otp)) {
      return apiError("VALIDATION_ERROR", "Please enter the 6-digit verification code.", 400);
    }

    const supabaseServer = createServerSupabaseClient();

    // Fetch latest unused OTP for this email
    const { data: otpRow, error: fetchErr } = await supabaseServer
      .from("password_reset_otps")
      .select("*")
      .ilike("email", email)
      .is("used_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (fetchErr || !otpRow) {
      return apiError(
        "INVALID_OTP",
        "No active verification code found. Please request a new code.",
        400
      );
    }

    if (isOtpExpired(otpRow.expires_at)) {
      return apiError(
        "OTP_EXPIRED",
        "This verification code has expired. Please request a new code.",
        400
      );
    }

    if ((otpRow.attempts || 0) >= (otpRow.max_attempts || 5)) {
      return apiError(
        "OTP_LOCKED",
        "Too many failed attempts. Please request a new verification code.",
        429
      );
    }

    const isMatch = timingSafeHashMatch(otp, otpRow.otp_hash);
    if (!isMatch) {
      const nextAttempts = (otpRow.attempts || 0) + 1;
      const maxAttempts = otpRow.max_attempts || 5;
      await supabaseServer
        .from("password_reset_otps")
        .update({ attempts: nextAttempts })
        .eq("id", otpRow.id);

      const remaining = Math.max(0, maxAttempts - nextAttempts);
      return apiError(
        "INVALID_OTP",
        remaining > 0
          ? `Incorrect verification code. ${remaining} attempt(s) remaining.`
          : "Too many failed attempts. Please request a new verification code.",
        400,
        { remainingAttempts: remaining }
      );
    }

    // Verified! Issue single-use reset token valid for 10 minutes
    const resetToken = generateResetToken();
    const resetTokenHash = hashSecret(resetToken);
    const nowIso = new Date().toISOString();
    const tokenExpiresAt = new Date(Date.now() + OTP_EXPIRY_SECONDS * 1000).toISOString();

    const { error: updateErr } = await supabaseServer
      .from("password_reset_otps")
      .update({
        reset_token_hash: resetTokenHash,
        verified_at: nowIso,
        expires_at: tokenExpiresAt,
      })
      .eq("id", otpRow.id);

    if (updateErr) {
      console.error("[POST /api/auth/verify-reset-otp] Update error:", updateErr);
      return apiError("VERIFY_FAILED", "Could not verify code right now. Please try again.", 500);
    }

    return apiSuccess({
      verified: true,
      resetToken,
      message: "Verification code confirmed. You may now set your new password.",
    });
  } catch (err: any) {
    console.error("[POST /api/auth/verify-reset-otp] Error:", err);
    return apiError("INTERNAL_ERROR", "Unable to verify code right now.", 500);
  }
}
