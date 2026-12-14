import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { sendPasswordResetEmail } from "@/lib/email";
import {
  checkResetRateLimit,
  isValidEmailFormat,
  resolveCanonicalOrigin,
} from "@/lib/auth-security";

const GENERIC_SUCCESS_MESSAGE =
  "If an active account exists with this email, a password reset link has been sent. Please check your inbox and spam folder.";

export async function POST(req: NextRequest) {
  try {
    const { email } = await req.json().catch(() => ({}));
    if (!isValidEmailFormat(email)) {
      return apiError("VALIDATION_ERROR", "Please provide a valid email address.", 400);
    }

    const cleanEmail = email.trim().toLowerCase();

    // 1. Per-email sliding-window rate limit (3 requests / 15 min)
    const rate = checkResetRateLimit(cleanEmail);
    if (!rate.allowed) {
      return apiError(
        "RATE_LIMITED",
        `Too many password reset requests. Please try again in ${Math.ceil(rate.retryAfterSeconds / 60)} minute(s).`,
        429,
        { retryAfterSeconds: rate.retryAfterSeconds }
      );
    }

    const origin = resolveCanonicalOrigin({
      reqOrigin: req.headers.get("origin"),
      headerHost: req.headers.get("x-forwarded-host") || req.headers.get("host"),
      headerProto: req.headers.get("x-forwarded-proto"),
      appUrl: process.env.NEXT_PUBLIC_APP_URL,
    });
    const redirectTo = `${origin}/reset-password`;

    const supabaseServer = createServerSupabaseClient();

    // 2. Check if an active profile exists (case-insensitive)
    const { data: profile } = await supabaseServer
      .from("profiles")
      .select("id, full_name, is_deleted, account_status")
      .ilike("email", cleanEmail)
      .maybeSingle();

    // Never return HTTP 500 or leak whether an email exists / was deleted
    if (!profile || profile.is_deleted || profile.account_status === "deleted") {
      return apiSuccess({ message: GENERIC_SUCCESS_MESSAGE });
    }

    // 3. Generate secure recovery link via Supabase Admin
    const { data: linkData, error: linkError } = await supabaseServer.auth.admin.generateLink({
      type: "recovery",
      email: cleanEmail,
      options: {
        redirectTo,
      },
    });

    if (linkError || !linkData?.properties) {
      console.error("[POST /api/auth/forgot-password] generateLink failed:", {
        code: (linkError as any)?.code,
        status: (linkError as any)?.status,
        message: linkError?.message,
        redirectTo,
      });

      // Fallback: let Supabase send its built-in recovery email directly
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (url && anonKey) {
        const anonClient = createClient(url, anonKey, { auth: { persistSession: false } });
        const { error: fallbackErr } = await anonClient.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo,
        });
        if (!fallbackErr) {
          return apiSuccess({ message: GENERIC_SUCCESS_MESSAGE });
        }
        console.error("[POST /api/auth/forgot-password] Fallback resetPasswordForEmail failed:", fallbackErr.message);
      }

      if ((linkError as any)?.status === 429 || linkError?.message?.toLowerCase().includes("rate")) {
        return apiError(
          "RATE_LIMITED",
          "Too many reset attempts. Please wait a few minutes before requesting another link.",
          429
        );
      }

      return apiError(
        "RESET_DELIVERY_FAILED",
        "We could not dispatch your password reset link right now. Please try again in a few minutes or contact support.",
        503
      );
    }

    const hashedToken = linkData.properties.hashed_token;
    const expiresAt = Date.now() + 60 * 60 * 1000; // Valid for 1 hour

    let resetUrl = "";
    if (hashedToken) {
      resetUrl = `${origin}/reset-password?token_hash=${encodeURIComponent(hashedToken)}&type=recovery&email=${encodeURIComponent(cleanEmail)}&exp=${expiresAt}`;
    } else {
      resetUrl = linkData?.properties?.action_link || redirectTo;
      if (!origin.includes("localhost") && resetUrl) {
        resetUrl = resetUrl
          .replaceAll("http%3A%2F%2Flocalhost%3A3000", encodeURIComponent(origin))
          .replaceAll("http://localhost:3000", origin)
          .replaceAll("http%3A%2F%2Flocalhost", encodeURIComponent(origin))
          .replaceAll("http://localhost", origin);
      }
      if (!resetUrl.includes("email=")) {
        const separator = resetUrl.includes("?") ? "&" : "?";
        resetUrl = `${resetUrl}${separator}email=${encodeURIComponent(cleanEmail)}`;
      }
    }

    // 4. Dispatch branded DomicCare password reset email via Nodemailer
    await sendPasswordResetEmail({
      to: cleanEmail,
      fullName: profile.full_name || "User",
      resetUrl,
    });

    return apiSuccess({
      message: GENERIC_SUCCESS_MESSAGE,
    });
  } catch (err: any) {
    console.error("[POST /api/auth/forgot-password] Error:", err);
    return apiError("INTERNAL_ERROR", "Unable to send password reset email. Please try again later.", 500);
  }
}
