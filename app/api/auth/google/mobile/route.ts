import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { ensureProfileForOAuthUser } from "@/lib/google-auth";

export async function POST(req: NextRequest) {
  try {
    const { idToken, role: preferredRole } = await req.json().catch(() => ({}));

    if (!idToken || typeof idToken !== "string") {
      return NextResponse.json({ error: "Google idToken is required." }, { status: 400 });
    }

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

    const { role, fullName, avatarUrl } = await ensureProfileForOAuthUser(data.user, preferredRole);

    return NextResponse.json({
      session: data.session,
      user: {
        id: data.user.id,
        email: data.user.email,
        fullName,
        role,
        avatarUrl,
      },
    });
  } catch (err: any) {
    console.error("[POST /api/auth/google/mobile] Error:", err);
    return NextResponse.json({ error: "Internal server error during Google sign-in." }, { status: 500 });
  }
}
