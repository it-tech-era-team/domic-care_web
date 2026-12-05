import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { setAuthCookies } from "@/lib/supabase-auth";
import {
  ensureProfileForOAuthUser,
  getCookieDomain,
  getDashboardPathForRole,
  OAUTH_PENDING_COOKIE,
} from "@/lib/google-auth";

export async function GET(req: NextRequest) {
  const raw = req.cookies.get(OAUTH_PENDING_COOKIE)?.value;
  if (!raw) {
    return NextResponse.json({ error: "No pending Google sign-in session found." }, { status: 404 });
  }
  try {
    const parsed = JSON.parse(raw);
    return NextResponse.json({
      email: parsed.email || "",
      fullName: parsed.fullName || "",
    });
  } catch {
    return NextResponse.json({ error: "Invalid pending session." }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const raw = req.cookies.get(OAUTH_PENDING_COOKIE)?.value;
    if (!raw) {
      return NextResponse.json({ error: "Session expired. Please sign in with Google again." }, { status: 401 });
    }

    const parsed = JSON.parse(raw);
    const body = await req.json().catch(() => ({}));
    const role: "user" | "caregiver" = body.role === "caregiver" ? "caregiver" : "user";

    const supabaseAdmin = createServerSupabaseClient();
    const { data: authUserRes, error: fetchErr } = await supabaseAdmin.auth.admin.getUserById(parsed.userId);
    if (fetchErr || !authUserRes?.user) {
      return NextResponse.json({ error: "Google account record not found." }, { status: 404 });
    }

    await supabaseAdmin.auth.admin.updateUserById(parsed.userId, {
      user_metadata: {
        ...(authUserRes.user.user_metadata || {}),
        role,
        role_confirmed: true,
      },
    });

    const profileInfo = await ensureProfileForOAuthUser(authUserRes.user, role, undefined, true);
    const dashboardPath = getDashboardPathForRole(profileInfo.role);
    const cookieDomain = getCookieDomain(req);

    const res = NextResponse.json({
      success: true,
      redirectUrl: dashboardPath,
    });

    setAuthCookies(
      res,
      parsed.accessToken,
      parsed.refreshToken || "",
      profileInfo.role,
      parsed.expiresIn || 3600,
      cookieDomain
    );

    const clearOpts = cookieDomain ? { maxAge: 0, path: "/", domain: cookieDomain } : { maxAge: 0, path: "/" };
    res.cookies.set(OAUTH_PENDING_COOKIE, "", clearOpts);

    return res;
  } catch (err: any) {
    console.error("[POST /api/auth/google/role] Error:", err);
    return NextResponse.json({ error: err?.message || "Failed to save account role." }, { status: 500 });
  }
}
