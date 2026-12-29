import { NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { hashSecret, isOtpExpired } from "@/lib/password-reset-otp";
import { validatePasswordStrength } from "@/lib/validation";
import bcrypt from "bcryptjs";

export async function POST(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    const body = await req.json().catch(() => ({}));
    const password = typeof body?.password === "string" ? body.password : "";
    const resetToken = typeof body?.resetToken === "string" ? body.resetToken.trim() : "";
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    const tokenHash = typeof body?.token_hash === "string" ? body.token_hash.trim() : "";

    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      return apiError(
        "WEAK_PASSWORD",
        pwCheck.error ||
          "Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.",
        400
      );
    }

    const supabaseServer = createServerSupabaseClient();
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    let targetUserId: string | undefined = user?.id;
    let verifiedOtpRowId: string | null = null;

    // 1. Primary path: verified 6-digit OTP resetToken (Web & Mobile)
    if (!targetUserId && resetToken) {
      const tokenDigest = hashSecret(resetToken);
      const { data: otpRow } = await supabaseServer
        .from("password_reset_otps")
        .select("id, user_id, expires_at, verified_at, used_at")
        .eq("reset_token_hash", tokenDigest)
        .is("used_at", null)
        .maybeSingle();

      if (!otpRow || !otpRow.verified_at || isOtpExpired(otpRow.expires_at)) {
        return apiError(
          "RESET_TOKEN_EXPIRED",
          "Your reset session has expired or was already used. Please request a new code.",
          401
        );
      }

      targetUserId = otpRow.user_id;
      verifiedOtpRowId = otpRow.id;
    }

    // 2. Bearer token in authorization header (authenticated mobile/API user)
    if (!targetUserId) {
      const authHeader = req.headers.get("authorization");
      if (authHeader && authHeader.startsWith("Bearer ")) {
        const bearerToken = authHeader.split(" ")[1];
        if (bearerToken) {
          const { data: userData } = await supabaseServer.auth.getUser(bearerToken);
          if (userData?.user?.id) {
            targetUserId = userData.user.id;
          }
        }
      }
    }

    // 3. Backward-compatible Supabase recovery token_hash
    if (!targetUserId && (tokenHash || token)) {
      try {
        const { data: verifyData } = await supabaseServer.auth.verifyOtp({
          token_hash: tokenHash || token,
          type: "recovery",
        });
        if (verifyData?.user?.id) {
          targetUserId = verifyData.user.id;
        }
      } catch (e) {
        console.warn("[reset-password] verifyOtp warning:", e);
      }
    }

    if (!targetUserId) {
      return apiError(
        "UNAUTHORIZED",
        "Valid verification code or active session is required to reset your password.",
        401
      );
    }

    const { error: authUpdateErr } = await supabaseServer.auth.admin.updateUserById(
      targetUserId,
      { password, email_confirm: true }
    );
    if (authUpdateErr) {
      console.error("[reset-password] admin.updateUserById error:", authUpdateErr);
      return apiError("RESET_FAILED", authUpdateErr.message || "Could not update password.", 400);
    }

    await supabaseServer
      .from("profiles")
      .update({ password_hash: passwordHash, updated_at: new Date().toISOString() })
      .eq("id", targetUserId);

    // Mark OTP row used so it cannot be replayed
    if (verifiedOtpRowId) {
      await supabaseServer
        .from("password_reset_otps")
        .update({ used_at: new Date().toISOString() })
        .eq("id", verifiedOtpRowId);
    }

    return apiSuccess({ message: "Password updated successfully. You can now sign in." });
  } catch (err: any) {
    console.error("[POST /api/auth/reset-password] Error:", err);
    return apiError("INTERNAL_ERROR", "Password reset failed.", 500);
  }
}
