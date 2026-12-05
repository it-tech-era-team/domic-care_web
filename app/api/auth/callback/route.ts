import { NextRequest, NextResponse } from "next/server";
import { setAuthCookies } from "@/lib/supabase-auth";
import {
  createPkceSupabaseClient,
  ensureProfileForOAuthUser,
  getDashboardPathForRole,
  getPublicOrigin,
  getCookieDomain,
  OAUTH_PKCE_COOKIE,
  OAUTH_ROLE_COOKIE,
} from "@/lib/google-auth";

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

    const preferredRole = req.cookies.get(OAUTH_ROLE_COOKIE)?.value;
    const { role } = await ensureProfileForOAuthUser(data.user, preferredRole);

    const dashboardPath = getDashboardPathForRole(role);
    const response = NextResponse.redirect(`${origin}${dashboardPath}`);

    setAuthCookies(
      response,
      data.session.access_token,
      data.session.refresh_token || "",
      role,
      data.session.expires_in,
      cookieDomain
    );
    if (cookieDomain) {
      response.cookies.set(OAUTH_PKCE_COOKIE, "", { maxAge: 0, path: "/", domain: cookieDomain });
      response.cookies.set(OAUTH_ROLE_COOKIE, "", { maxAge: 0, path: "/", domain: cookieDomain });
    } else {
      response.cookies.delete(OAUTH_PKCE_COOKIE);
      response.cookies.delete(OAUTH_ROLE_COOKIE);
    }

    return response;
  } catch (err: any) {
    console.error("[GET /api/auth/callback] Unexpected error:", err);
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent("An unexpected error occurred during Google sign-in.")}`
    );
  }
}
