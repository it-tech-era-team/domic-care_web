import { NextRequest, NextResponse } from "next/server";
import { setAuthCookies } from "@/lib/supabase-auth";
import {
  createPkceSupabaseClient,
  findExistingProfileByUserOrEmail,
  cleanupOrphanAuthUserIfNew,
  getDashboardPathForRole,
  getPublicOrigin,
  getCookieDomain,
  OAUTH_PKCE_COOKIE,
  OAUTH_ROLE_COOKIE,
  OAUTH_MODE_COOKIE,
  OAUTH_PENDING_COOKIE,
} from "@/lib/google-auth";

function clearOAuthTempCookies(res: NextResponse, domain?: string) {
  const opts = domain ? { maxAge: 0, path: "/", domain } : { maxAge: 0, path: "/" };
  res.cookies.set(OAUTH_PKCE_COOKIE, "", opts);
  res.cookies.set(OAUTH_ROLE_COOKIE, "", opts);
  res.cookies.set(OAUTH_MODE_COOKIE, "", opts);
}

export async function GET(req: NextRequest) {
  const origin = getPublicOrigin(req);
  const cookieDomain = getCookieDomain(req);
  const code = req.nextUrl.searchParams.get("code");
  const oauthError = req.nextUrl.searchParams.get("error_description") || req.nextUrl.searchParams.get("error");

  if (oauthError) {
    return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(oauthError)}`);
  }

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent("Missing Google authorization code.")}`);
  }

  try {
    const supabase = createPkceSupabaseClient(req);
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error || !data?.session || !data?.user) {
      console.error("[GET /api/auth/callback] exchangeCodeForSession failed:", error);
      return NextResponse.redirect(
        `${origin}/login?error=${encodeURIComponent(error?.message || "Google authentication failed.")}`
      );
    }

    const mode = req.cookies.get(OAUTH_MODE_COOKIE)?.value === "signup" ? "signup" : "login";
    const preferredRole = req.cookies.get(OAUTH_ROLE_COOKIE)?.value === "caregiver" ? "caregiver" : "user";
    const existingProfile = await findExistingProfileByUserOrEmail(data.user.id, data.user.email);

    // Case 1: Tried to LOGIN with Google, but no account exists in DB
    if (mode === "login" && !existingProfile) {
      await cleanupOrphanAuthUserIfNew(data.user);
      const res = NextResponse.redirect(
        `${origin}/login?error=${encodeURIComponent("No account found with this email. Please sign up first.")}`
      );
      clearOAuthTempCookies(res, cookieDomain);
      return res;
    }

    // Case 2: Tried to SIGN UP with Google, but account already exists
    if (mode === "signup" && existingProfile) {
      const res = NextResponse.redirect(
        `${origin}/login?error=${encodeURIComponent("An account with this email already exists. Please log in instead.")}`
      );
      clearOAuthTempCookies(res, cookieDomain);
      return res;
    }

    // Case 3: New user SIGN UP with Google -> require password creation before entering portal
    if (mode === "signup" && !existingProfile) {
      const metadata = data.user.user_metadata || {};
      const pendingPayload = JSON.stringify({
        userId: data.user.id,
        email: data.user.email || "",
        fullName: metadata.full_name || metadata.name || (data.user.email ? data.user.email.split("@")[0] : "DomicCare User"),
        avatarUrl: metadata.avatar_url || metadata.picture || "",
        role: preferredRole,
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token || "",
        expiresIn: data.session.expires_in || 3600,
      });

      const res = NextResponse.redirect(`${origin}/complete-google-signup`);
      clearOAuthTempCookies(res, cookieDomain);
      res.cookies.set(OAUTH_PENDING_COOKIE, pendingPayload, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 600,
        ...(cookieDomain ? { domain: cookieDomain } : {}),
      });
      return res;
    }

    // Case 4: Existing user LOGIN with Google -> log straight into their dashboard
    const dashboardPath = getDashboardPathForRole(existingProfile!.role);
    const response = NextResponse.redirect(`${origin}${dashboardPath}`);

    setAuthCookies(
      response,
      data.session.access_token,
      data.session.refresh_token || "",
      existingProfile!.role,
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
