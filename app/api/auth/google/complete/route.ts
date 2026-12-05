import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { setAuthCookies } from "@/lib/supabase-auth";
import {
  ensureProfileForOAuthUser,
  findExistingProfileByUserOrEmail,
  getCookieDomain,
  getDashboardPathForRole,
  OAUTH_PENDING_COOKIE,
} from "@/lib/google-auth";

export async function GET(req: NextRequest) {
  const raw = req.cookies.get(OAUTH_PENDING_COOKIE)?.value;
  if (!raw) {
    return NextResponse.json({ error: "No pending Google signup session found." }, { status: 404 });
  }
  try {
    const parsed = JSON.parse(raw);
    return NextResponse.json({
      email: parsed.email || "",
      fullName: parsed.fullName || "",
      role: parsed.role === "caregiver" ? "caregiver" : "user",
    });
  } catch {
    return NextResponse.json({ error: "Invalid pending signup session." }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { password, confirmPassword, role: bodyRole } = body;

    if (typeof password !== "string" || password.length < 6) {
      return NextResponse.json({ error: "Password must be at least 6 characters." }, { status: 400 });
    }
    if (confirmPassword !== undefined && password !== confirmPassword) {
      return NextResponse.json({ error: "Passwords do not match." }, { status: 400 });
    }

    const supabaseAdmin = createServerSupabaseClient();
    const rawCookie = req.cookies.get(OAUTH_PENDING_COOKIE)?.value;

    let userId = "";
    let accessToken = "";
    let refreshToken = "";
    let expiresIn = 3600;
    let role: "user" | "caregiver" = bodyRole === "caregiver" ? "caregiver" : "user";

    if (rawCookie) {
      const parsed = JSON.parse(rawCookie);
      userId = parsed.userId;
      accessToken = parsed.accessToken;
      refreshToken = parsed.refreshToken || "";
      expiresIn = parsed.expiresIn || 3600;
      role = bodyRole === "caregiver" || bodyRole === "user" ? bodyRole : parsed.role === "caregiver" ? "caregiver" : "user";
    } else {
      // Mobile Bearer token fallback
      const authHeader = req.headers.get("authorization")?.replace("Bearer ", "");
      if (!authHeader) {
        return NextResponse.json({ error: "Pending Google signup session expired. Please try again." }, { status: 401 });
      }
      const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(authHeader);
      if (userErr || !userData?.user) {
        return NextResponse.json({ error: "Invalid session token." }, { status: 401 });
      }
      userId = userData.user.id;
      accessToken = authHeader;
    }

    const { data: authUserRes, error: fetchUserErr } = await supabaseAdmin.auth.admin.getUserById(userId);
    if (fetchUserErr || !authUserRes?.user) {
      return NextResponse.json({ error: "Google user record not found." }, { status: 404 });
    }

    const existing = await findExistingProfileByUserOrEmail(authUserRes.user.id, authUserRes.user.email);
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists. Please log in instead." },
        { status: 409 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 10);

    await supabaseAdmin.auth.admin.updateUserById(userId, {
      password,
      email_confirm: true,
      user_metadata: {
        ...(authUserRes.user.user_metadata || {}),
        role,
      },
    });

    const profileInfo = await ensureProfileForOAuthUser(authUserRes.user, role, passwordHash);

    const dashboardPath = getDashboardPathForRole(profileInfo.role);
    const cookieDomain = getCookieDomain(req);

    const res = NextResponse.json({
      success: true,
      redirectUrl: dashboardPath,
      user: {
        id: userId,
        email: authUserRes.user.email,
        fullName: profileInfo.fullName,
        role: profileInfo.role,
        avatarUrl: profileInfo.avatarUrl,
      },
    });

    if (accessToken) {
      setAuthCookies(res, accessToken, refreshToken, profileInfo.role, expiresIn, cookieDomain);
    }

    const clearOpts = cookieDomain ? { maxAge: 0, path: "/", domain: cookieDomain } : { maxAge: 0, path: "/" };
    res.cookies.set(OAUTH_PENDING_COOKIE, "", clearOpts);

    return res;
  } catch (err: any) {
    console.error("[POST /api/auth/google/complete] Error:", err);
    return NextResponse.json({ error: err?.message || "Failed to complete Google signup." }, { status: 500 });
  }
}
