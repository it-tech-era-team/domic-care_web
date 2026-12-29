import { NextRequest, NextResponse } from "next/server";
import { setAuthCookies } from "@/lib/supabase-auth";
import {
  createPkceSupabaseClient,
  ensureProfileForOAuthUser,
  findExistingProfileByUserOrEmail,
  isBrandNewAuthUser,
  isPendingRoleSelection,
  markPendingRoleSelection,
  getDashboardPathForRole,
  getPublicOrigin,
  getCookieDomain,
  clearOAuthTempCookies,
  setOAuthPendingCookie,
  OAUTH_ROLE_COOKIE,
  OAUTH_MODE_COOKIE,
} from "@/lib/google-auth";

export async function GET(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const cookieDomain = getCookieDomain(req);
  const code = req.nextUrl.searchParams.get("code");
  const oauthError = req.nextUrl.searchParams.get("error_description") || req.nextUrl.searchParams.get("error");

  if (oauthError) {
    const normalizedErr = oauthError.toLowerCase();
    const friendlyMessage = normalizedErr.includes("banned")
      ? "No account exists with this email address. Please sign up to create a new account."
      : oauthError;
    const res = NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(friendlyMessage)}`);
    clearOAuthTempCookies(res, cookieDomain);
    return res;
  }

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent("Missing Google authorization code.")}`);
  }

  try {
    const supabase = createPkceSupabaseClient(req);
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error || !data?.session || !data?.user) {
      console.error("[GET /api/auth/callback] exchangeCodeForSession failed:", error);
      const errMsg = error?.message || "Google authentication failed.";
      const friendlyMessage = errMsg.toLowerCase().includes("banned")
        ? "No account exists with this email address. Please sign up to create a new account."
        : errMsg;
      const res = NextResponse.redirect(
        `${origin}/login?error=${encodeURIComponent(friendlyMessage)}`
      );
      clearOAuthTempCookies(res, cookieDomain);
      return res;
    }

    const mode = req.cookies.get(OAUTH_MODE_COOKIE)?.value === "signup" ? "signup" : "login";
    const rawPreferredRole = req.cookies.get(OAUTH_ROLE_COOKIE)?.value;
    const hasExplicitRole = rawPreferredRole === "caregiver" || rawPreferredRole === "user";
    const preferredRole: "user" | "caregiver" = rawPreferredRole === "caregiver" ? "caregiver" : "user";
    const existingProfile = await findExistingProfileByUserOrEmail(data.user.id, data.user.email);
    const isDeletedProfile =
      existingProfile?.is_deleted === true || existingProfile?.account_status === "deleted";
    const isNewUser =
      !existingProfile ||
      isDeletedProfile ||
      isBrandNewAuthUser(data.user) ||
      isPendingRoleSelection(data.user, existingProfile);

    // Case 1: Brand-new OR abandoned /choose-role Google user without an explicit role -> let them pick Family or Caregiver
    if (isNewUser && (mode === "login" || !hasExplicitRole)) {
      await markPendingRoleSelection(data.user);
      const metadata = data.user.user_metadata || {};
      const pendingPayload = JSON.stringify({
        userId: data.user.id,
        email: data.user.email || "",
        fullName:
          metadata.full_name ||
          metadata.name ||
          (data.user.email ? data.user.email.split("@")[0] : "DomicCare User"),
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token || "",
        expiresIn: data.session.expires_in || 3600,
      });

      const res = NextResponse.redirect(`${origin}/choose-role`);
      clearOAuthTempCookies(res, cookieDomain);
      setOAuthPendingCookie(res, pendingPayload, cookieDomain);
      return res;
    }

    // Case 2: Existing user tried to SIGN UP again -> direct them to log in
    if (!isNewUser && mode === "signup") {
      const res = NextResponse.redirect(
        `${origin}/login?error=${encodeURIComponent("An account with this email already exists. Please log in instead.")}`
      );
      clearOAuthTempCookies(res, cookieDomain);
      return res;
    }

    // Case 3: New user from /get-started (already chose role) OR existing user logging in
    const resolvedRole = isNewUser
      ? (await ensureProfileForOAuthUser(data.user, preferredRole, undefined, true)).role
      : existingProfile!.role;

    const dashboardPath = getDashboardPathForRole(resolvedRole);
    const response = NextResponse.redirect(`${origin}${dashboardPath}`);

    setAuthCookies(
      response,
      data.session.access_token,
      data.session.refresh_token || "",
      resolvedRole,
      data.session.expires_in,
      cookieDomain
    );
    clearOAuthTempCookies(response, cookieDomain);

    return response;
  } catch (err: any) {
    console.error("[GET /api/auth/callback] Unexpected error:", err);
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent("An unexpected error occurred during Google sign-in.")}`
    );
  }
}
