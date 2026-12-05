import { createClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import type { User } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";

export const OAUTH_PKCE_COOKIE = "sb_google_pkce_verifier";
export const OAUTH_ROLE_COOKIE = "sb_google_role";

/**
 * Creates a request/response-scoped Supabase client configured for PKCE OAuth
 * so the code_verifier is persisted in an HttpOnly cookie across the Google redirect.
 */
export function createPkceSupabaseClient(req: NextRequest, cookieJar?: Record<string, string>) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  const memoryStore: Record<string, string> = {};
  const existingVerifier = req.cookies.get(OAUTH_PKCE_COOKIE)?.value;
  if (existingVerifier) {
    memoryStore["domiccare-auth-token-code-verifier"] = existingVerifier;
  }

  return createClient(url, key, {
    auth: {
      flowType: "pkce",
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
      storageKey: "domiccare-auth-token",
      storage: {
        getItem: (k: string) => {
          if (k.includes("code-verifier")) {
            return memoryStore["domiccare-auth-token-code-verifier"] ?? existingVerifier ?? null;
          }
          return memoryStore[k] ?? null;
        },
        setItem: (k: string, value: string) => {
          memoryStore[k] = value;
          if (k.includes("code-verifier") && cookieJar) {
            cookieJar[OAUTH_PKCE_COOKIE] = value;
          }
        },
        removeItem: (k: string) => {
          delete memoryStore[k];
        },
      },
    },
  });
}

/**
 * Ensures a public.profiles row (and caregiver_profiles shell if role === 'caregiver')
 * exists for a user authenticated via Google OAuth.
 */
export async function ensureProfileForOAuthUser(
  authUser: User,
  preferredRole?: string | null
): Promise<{ role: string; fullName: string; avatarUrl: string }> {
  const supabaseAdmin = createServerSupabaseClient();
  const email = authUser.email || "";
  const metadata = authUser.user_metadata || {};

  const { data: existingProfile } = await supabaseAdmin
    .from("profiles")
    .select("id, role, full_name, avatar_url")
    .eq("id", authUser.id)
    .maybeSingle();

  const resolvedRole =
    existingProfile?.role ||
    (preferredRole === "caregiver" ? "caregiver" : metadata.role === "caregiver" ? "caregiver" : "user");

  const resolvedName =
    existingProfile?.full_name ||
    metadata.full_name ||
    metadata.name ||
    (email ? email.split("@")[0] : "DomicCare User");

  const resolvedAvatar =
    existingProfile?.avatar_url ||
    metadata.avatar_url ||
    metadata.picture ||
    `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(resolvedName)}`;

  if (!existingProfile) {
    await supabaseAdmin.from("profiles").upsert(
      {
        id: authUser.id,
        email,
        full_name: resolvedName,
        avatar_url: resolvedAvatar,
        role: resolvedRole,
        account_status: "active",
      },
      { onConflict: "id" }
    );
  }

  if (resolvedRole === "caregiver") {
    await supabaseAdmin.from("caregiver_profiles").upsert(
      {
        id: authUser.id,
        bio: "Professional caregiver dedicated to providing high-quality compassionate care.",
        experience_years: 0,
        hourly_rate: 25.0,
        gender: "Other",
        date_of_birth: "1990-01-01",
        address: "",
        city: "",
        approval_status: "pending",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id", ignoreDuplicates: true }
    );
  }

  return {
    role: resolvedRole,
    fullName: resolvedName,
    avatarUrl: resolvedAvatar,
  };
}

export function getDashboardPathForRole(role: string): string {
  if (role === "admin") return "/admin/dashboard";
  if (role === "caregiver") return "/caregiver/dashboard";
  return "/user/dashboard";
}

export function applyPkceCookie(res: NextResponse, cookieJar: Record<string, string>, role?: string) {
  const isProd = process.env.NODE_ENV === "production";
  if (cookieJar[OAUTH_PKCE_COOKIE]) {
    res.cookies.set(OAUTH_PKCE_COOKIE, cookieJar[OAUTH_PKCE_COOKIE], {
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });
  }
  if (role === "caregiver" || role === "user") {
    res.cookies.set(OAUTH_ROLE_COOKIE, role, {
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });
  }
}
