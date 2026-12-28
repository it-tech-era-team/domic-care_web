import { NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { sendPasswordResetOtpEmail } from "@/lib/email";
import { isValidEmailFormat } from "@/lib/auth-security";
import {
  OTP_EXPIRY_SECONDS,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SECONDS,
  generateSixDigitOtp,
  getRemainingCooldownSeconds,
  hashSecret,
} from "@/lib/password-reset-otp";

const GENERIC_SUCCESS_MESSAGE =
  "If an active account exists with this email, a 6-digit verification code has been sent. Please check your inbox and spam folder.";

export async function POST(req: NextRequest) {
  try {
    const { email } = await req.json().catch(() => ({}));
    if (!isValidEmailFormat(email)) {
      return apiError("VALIDATION_ERROR", "Please provide a valid email address.", 400);
    }

    const cleanEmail = email.trim().toLowerCase();
    const supabaseServer = createServerSupabaseClient();

    // 1. Check if an active profile exists (case-insensitive)
    const { data: profile } = await supabaseServer
      .from("profiles")
      .select("id, full_name, is_deleted, account_status")
      .ilike("email", cleanEmail)
      .maybeSingle();

    // Never leak whether an email exists or was deleted
    if (!profile || profile.is_deleted || profile.account_status === "deleted") {
      return apiSuccess({
        message: GENERIC_SUCCESS_MESSAGE,
        resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        expiresInSeconds: OTP_EXPIRY_SECONDS,
      });
    }

    // 2. Enforce strict 2-minute resend cooldown per email (persisted in DB)
    const { data: latestOtp } = await supabaseServer
      .from("password_reset_otps")
      .select("id, resend_available_at, used_at")
      .ilike("email", cleanEmail)
      .is("used_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestOtp) {
      const remaining = getRemainingCooldownSeconds(latestOtp.resend_available_at);
      if (remaining > 0) {
        return apiError(
          "OTP_COOLDOWN",
          `Please wait ${remaining} second(s) before requesting a new verification code.`,
          429,
          { retryAfterSeconds: remaining }
        );
      }
    }

    // 3. Invalidate all previous unused OTPs for this email before issuing a fresh code
    const now = Date.now();
    await supabaseServer
      .from("password_reset_otps")
      .update({ used_at: new Date(now).toISOString() })
      .ilike("email", cleanEmail)
      .is("used_at", null);

    // 4. Generate 6-digit numeric OTP and store SHA-256 hash
    const otp = generateSixDigitOtp();
    const otpHash = hashSecret(otp);
    const resendAvailableAt = new Date(now + OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString();
    const expiresAt = new Date(now + OTP_EXPIRY_SECONDS * 1000).toISOString();

    const { error: insertErr } = await supabaseServer.from("password_reset_otps").insert({
      email: cleanEmail,
      user_id: profile.id,
      otp_hash: otpHash,
      attempts: 0,
      max_attempts: OTP_MAX_ATTEMPTS,
      resend_available_at: resendAvailableAt,
      expires_at: expiresAt,
    });

    if (insertErr) {
      console.error("[POST /api/auth/forgot-password] OTP insert error:", insertErr);
      return apiError(
        "OTP_GENERATION_FAILED",
        "Unable to generate a verification code right now. Please try again shortly.",
        500
      );
    }

    // 5. Send branded 6-digit OTP email via Hostinger SMTP
    await sendPasswordResetOtpEmail({
      to: cleanEmail,
      fullName: profile.full_name || "User",
      otp,
      expiresMinutes: Math.round(OTP_EXPIRY_SECONDS / 60),
    });

    return apiSuccess({
      message: GENERIC_SUCCESS_MESSAGE,
      resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      expiresInSeconds: OTP_EXPIRY_SECONDS,
    });
  } catch (err: any) {
    console.error("[POST /api/auth/forgot-password] Error:", err);
    return apiError(
      "INTERNAL_ERROR",
      "Unable to send password reset verification code. Please try again later.",
      500
    );
  }
}
