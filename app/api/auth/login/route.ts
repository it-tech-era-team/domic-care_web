import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { setAuthCookies } from "@/lib/supabase-auth";
import { computeNewSessionExpiresAt } from "@/lib/web-session";
import bcrypt from "bcryptjs";

export async function POST(req: NextRequest) {
  try {
    const { email, password } = await req.json().catch(() => ({}));
    const rawEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (!rawEmail || !password) {
      return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
    }

    const supabaseServer = createServerSupabaseClient();
    
    // Retrieve active (non-deleted) profile from the database to check bcrypt password_hash
    const { data: profile, error: profileErr } = await supabaseServer
      .from("profiles")
      .select("id, role, full_name, password_hash, phone, avatar_url, address, is_deleted")
      .ilike("email", rawEmail)
      .eq("is_deleted", false)
      .maybeSingle();

    if (profileErr || !profile || profile.is_deleted) {
      return NextResponse.json(
        { error: "No account exists with this email address." },
        { status: 401 }
      );
    }

    // Verify password against stored password_hash
    let isMatch = await bcrypt.compare(password, profile.password_hash || "");

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    
    const supabase = createClient(url, key, {
      auth: { persistSession: false },
    });

    let { data, error } = await supabase.auth.signInWithPassword({
      email: rawEmail,
      password,
    });

    // HEALING CASE 1: bcrypt matched database password_hash, but Supabase Auth had desynced password or unconfirmed email
    if (isMatch && (error || !data?.session)) {
      const errLower = (error?.message || "").toLowerCase();
      if (!errLower.includes("banned")) {
        try {
          // Auto-heal Supabase Auth user password & confirm email via admin API
          await supabaseServer.auth.admin.updateUserById(profile.id, {
            password,
            email_confirm: true,
          });
          // Retry Supabase Auth sign-in
          const retryResult = await supabase.auth.signInWithPassword({
            email: rawEmail,
            password,
          });
          if (retryResult.data?.session && !retryResult.error) {
            data = retryResult.data;
            error = null;
          }
        } catch (adminSyncErr) {
          console.warn("[POST /api/auth/login] Supabase Auth auto-heal warning:", adminSyncErr);
        }
      }
    }

    // HEALING CASE 2: Supabase Auth succeeded, but database password_hash was out of sync
    if (!isMatch && data?.session && !error) {
      // Re-hash and auto-heal the profile password_hash in database
      try {
        const salt = await bcrypt.genSalt(10);
        const newHash = await bcrypt.hash(password, salt);
        await supabaseServer.from("profiles").update({ password_hash: newHash }).eq("id", profile.id);
        isMatch = true;
      } catch (syncErr) {
        console.warn("[POST /api/auth/login] password_hash auto-sync warning:", syncErr);
      }
    }

    if (!isMatch || error || !data?.session) {
      const rawErrMsg = (error?.message || "").toLowerCase();
      if (rawErrMsg.includes("banned")) {
        return NextResponse.json(
          { error: "No account exists with this email address." },
          { status: 401 }
        );
      }
      return NextResponse.json({ error: error?.message || "Invalid credentials" }, { status: 401 });
    }

    const role = profile?.role || data.user.user_metadata?.role || "user";
    const fullName = profile?.full_name || data.user.user_metadata?.full_name || email.split("@")[0];

    const sessionExpiresAt = computeNewSessionExpiresAt();

    const response = NextResponse.json({
      session: data.session,
      sessionExpiresAt,
      user: {
        id: data.user.id,
        email: data.user.email,
        fullName,
        role,
        phone: profile?.phone || "",
        avatarUrl: profile?.avatar_url || "",
        address: profile?.address || "",
      },
    });

    // Set secure HTTP-only auth cookies (token, refresh_token, user_role, session_expires_at - 12h cap)
    setAuthCookies(
      response,
      data.session.access_token,
      data.session.refresh_token,
      role,
      data.session.expires_in,
      req,
      sessionExpiresAt
    );

    return response;
  } catch (err) {
    console.error("[POST /api/auth/login]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
