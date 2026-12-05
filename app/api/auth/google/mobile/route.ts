import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  findExistingProfileByUserOrEmail,
  cleanupOrphanAuthUserIfNew,
  ensureProfileForOAuthUser,
} from "@/lib/google-auth";

export async function POST(req: NextRequest) {
  try {
    const { idToken, role: preferredRole, mode } = await req.json().catch(() => ({}));

    if (!idToken || typeof idToken !== "string") {
      return NextResponse.json({ error: "Google idToken is required." }, { status: 400 });
    }

    const authMode = mode === "signup" ? "signup" : "login";
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const supabase = createClient(url, key, {
      auth: { persistSession: false },
    });

    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: "google",
      token: idToken,
    });

    if (error || !data?.session || !data?.user) {
      return NextResponse.json(
        { error: error?.message || "Failed to authenticate Google token with Supabase." },
        { status: 401 }
      );
    }

    const existing = await findExistingProfileByUserOrEmail(data.user.id, data.user.email);

    if (authMode === "login" && !existing) {
      await cleanupOrphanAuthUserIfNew(data.user);
      return NextResponse.json(
        { error: "No account found with this email. Please sign up first." },
        { status: 404 }
      );
    }

    if (authMode === "signup" && existing) {
      return NextResponse.json(
        { error: "An account with this email already exists. Please log in instead." },
        { status: 409 }
      );
    }

    const profileInfo = existing
      ? {
          role: existing.role,
          fullName: existing.full_name,
          avatarUrl: existing.avatar_url,
        }
      : await ensureProfileForOAuthUser(data.user, preferredRole);

    return NextResponse.json({
      session: data.session,
      user: {
        id: data.user.id,
        email: data.user.email,
        fullName: profileInfo.fullName,
        role: profileInfo.role,
        avatarUrl: profileInfo.avatarUrl,
      },
    });
  } catch (err: any) {
    console.error("[POST /api/auth/google/mobile] Error:", err);
    return NextResponse.json({ error: "Internal server error during Google sign-in." }, { status: 500 });
  }
}
