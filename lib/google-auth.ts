import { createClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import type { User } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";

export const OAUTH_PKCE_COOKIE = "sb_google_pkce_verifier";
export const OAUTH_ROLE_COOKIE = "sb_google_role";
export const OAUTH_MODE_COOKIE = "sb_google_mode";
export const OAUTH_PENDING_COOKIE = "sb_google_pending_signup";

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
    try {
      const parsed = JSON.parse(existingVerifier);
      if (parsed && typeof parsed === "object") {
        Object.assign(memoryStore, parsed);
      } else {
        memoryStore["domiccare-auth-token-code-verifier"] = existingVerifier;
      }
    } catch {
      memoryStore["domiccare-auth-token-code-verifier"] = existingVerifier;
    }
  }

  const pkceMap: Record<string, string> = {};

  return createClient(url, key, {
    auth: {
      flowType: "pkce",
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: false,
      storageKey: "domiccare-auth-token",
      storage: {
        getItem: (k: string) => {
          return memoryStore[k] ?? null;
        },
        setItem: (k: string, value: string) => {
          memoryStore[k] = value;
          if (k.includes("code-verifier") && cookieJar) {
            pkceMap[k] = value;
            cookieJar[OAUTH_PKCE_COOKIE] = JSON.stringify(pkceMap);
          }
        },
        removeItem: (k: string) => {
          delete memoryStore[k];
        },
      },
    },
  });
}

export async function findExistingProfileByUserOrEmail(userId: string, email?: string | null) {
  const supabaseAdmin = createServerSupabaseClient();
  const { data: byId } = await supabaseAdmin
    .from("profiles")
    .select("id, email, role, full_name, avatar_url, password_hash")
    .eq("id", userId)
    .maybeSingle();

  if (byId) return byId;

  if (email) {
    const { data: byEmail } = await supabaseAdmin
      .from("profiles")
      .select("id, email, role, full_name, avatar_url, password_hash")
      .eq("email", email)
      .maybeSingle();
    if (byEmail) return byEmail;
  }

  return null;
}

export function isBrandNewAuthUser(authUser: User): boolean {
  if (authUser.user_metadata?.role_confirmed === true) return false;
  if (!authUser.created_at) return false;
  const createdMs = new Date(authUser.created_at).getTime();
  return Date.now() - createdMs < 60 * 1000;
}

export async function cleanupOrphanAuthUserIfNew(authUser: User) {
  try {
    const createdAt = authUser.created_at ? new Date(authUser.created_at).getTime() : 0;
    const isBrandNew = Date.now() - createdAt < 3 * 60 * 1000;
    if (!isBrandNew) return;

    const existing = await findExistingProfileByUserOrEmail(authUser.id, authUser.email);
    if (existing) return;

    const supabaseAdmin = createServerSupabaseClient();
    await supabaseAdmin.auth.admin.deleteUser(authUser.id);
  } catch (err) {
    console.warn("[cleanupOrphanAuthUserIfNew] Warning:", err);
  }
}

/**
 * Ensures a public.profiles row (and caregiver_profiles shell if role === 'caregiver')
 * exists for a user authenticated via Google OAuth.
 */
export async function ensureProfileForOAuthUser(
  authUser: User,
  preferredRole?: string | null,
  passwordHash?: string | null,
  forceRoleUpdate: boolean = false
): Promise<{ role: string; fullName: string; avatarUrl: string }> {
  const supabaseAdmin = createServerSupabaseClient();
  const email = authUser.email || "";
  const metadata = authUser.user_metadata || {};

  const existingProfile = await findExistingProfileByUserOrEmail(authUser.id, email);

  const resolvedRole = forceRoleUpdate
    ? preferredRole === "caregiver"
      ? "caregiver"
      : "user"
    : existingProfile?.role ||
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
        ...(passwordHash ? { password_hash: passwordHash } : {}),
      },
      { onConflict: "id" }
    );
  } else {
    const updates: Record<string, any> = {};
    if (forceRoleUpdate && existingProfile.role !== resolvedRole) {
      updates.role = resolvedRole;
    }
    if (passwordHash && !existingProfile.password_hash) {
      updates.password_hash = passwordHash;
    }
    if (Object.keys(updates).length > 0) {
      await supabaseAdmin.from("profiles").update(updates).eq("id", existingProfile.id);
    }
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

  if (forceRoleUpdate) {
    await supabaseAdmin.auth.admin.updateUserById(authUser.id, {
      user_metadata: {
        ...metadata,
        role: resolvedRole,
        role_confirmed: true,
      },
    });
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

export function getPublicOrigin(req: NextRequest): string {
  const fwdHost = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const fwdProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || (fwdHost.includes("localhost") || fwdHost.includes("127.0.0.1") ? "http" : "https");

  if (fwdHost && !fwdHost.startsWith("localhost") && !fwdHost.startsWith("127.0.0.1")) {
    return `${fwdProto}://${fwdHost}`;
  }

  if (process.env.NODE_ENV === "production") {
    return (process.env.NEXT_PUBLIC_APP_URL || "https://domiccare.com").replace(/\/$/, "");
  }

  return req.nextUrl.origin || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
}

export function getCookieDomain(req: NextRequest): string | undefined {
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(":")[0].toLowerCase();
  if (host === "domiccare.com" || host.endsWith(".domiccare.com")) {
    return ".domiccare.com";
  }
  return undefined;
}

export function applyPkceCookie(
  res: NextResponse,
  cookieJar: Record<string, string>,
  role?: string,
  req?: NextRequest,
  mode?: "login" | "signup"
) {
  const isProd = process.env.NODE_ENV === "production";
  const domain = req ? getCookieDomain(req) : undefined;
  const baseOpts = {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 600,
    ...(domain ? { domain } : {}),
  };

  if (cookieJar[OAUTH_PKCE_COOKIE]) {
    res.cookies.set(OAUTH_PKCE_COOKIE, cookieJar[OAUTH_PKCE_COOKIE], baseOpts);
  }
  if (role === "caregiver" || role === "user") {
    res.cookies.set(OAUTH_ROLE_COOKIE, role, baseOpts);
  }
  if (mode === "login" || mode === "signup") {
    res.cookies.set(OAUTH_MODE_COOKIE, mode, baseOpts);
  }
}
