import { createClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { buildSetCookieHeader } from "@/lib/web-session";
import type { User } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";

export const OAUTH_PKCE_COOKIE = "sb_google_pkce_verifier";
export const OAUTH_ROLE_COOKIE = "sb_google_role";
export const OAUTH_MODE_COOKIE = "sb_google_mode";
export const OAUTH_PENDING_COOKIE = "sb_google_pending_signup";
export const OAUTH_TEMP_COOKIE_NAMES = [
  OAUTH_PKCE_COOKIE,
  OAUTH_ROLE_COOKIE,
  OAUTH_MODE_COOKIE,
] as const;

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
    .select("id, email, role, full_name, phone, avatar_url, password_hash, is_deleted, account_status")
    .eq("id", userId)
    .maybeSingle();

  if (byId) return byId;

  if (email) {
    const { data: byEmail } = await supabaseAdmin
      .from("profiles")
      .select("id, email, role, full_name, phone, avatar_url, password_hash, is_deleted, account_status")
      .ilike("email", email)
      .neq("is_deleted", true)
      .maybeSingle();
    if (byEmail) return byEmail;
  }

  return null;
}

export function isBrandNewAuthUser(authUser: User): boolean {
  if (authUser.user_metadata?.role_confirmed === true) return false;
  if (authUser.user_metadata?.onboarding_pending === true) return true;
  if (!authUser.created_at) return false;
  const createdMs = new Date(authUser.created_at).getTime();
  return Date.now() - createdMs < 60 * 1000;
}

export function isPendingRoleSelection(
  authUser: User,
  existingProfile?: { account_status?: string | null; password_hash?: string | null } | null
): boolean {
  if (authUser.user_metadata?.role_confirmed === true) return false;
  if (existingProfile?.password_hash) return false;
  return (
    authUser.user_metadata?.onboarding_pending === true ||
    existingProfile?.account_status === "pending_role"
  );
}

/**
 * Persists an explicit pending-role marker when redirecting a new Google OAuth user to /choose-role.
 * Guarantees that abandoning /choose-role NEVER auto-logs the user in as a default Family account later.
 */
export async function markPendingRoleSelection(authUser: User) {
  try {
    const supabaseAdmin = createServerSupabaseClient();
    const metadata = authUser.user_metadata || {};
    await supabaseAdmin.auth.admin.updateUserById(authUser.id, {
      user_metadata: {
        ...metadata,
        role_confirmed: false,
        onboarding_pending: true,
      },
    });

    await supabaseAdmin
      .from("profiles")
      .update({
        account_status: "pending_role",
        updated_at: new Date().toISOString(),
      })
      .eq("id", authUser.id)
      .is("password_hash", null);
  } catch (err) {
    console.warn("[markPendingRoleSelection] Warning:", err);
  }
}

export async function cleanupOrphanAuthUserIfNew(authUser: User) {
  try {
    if (!isBrandNewAuthUser(authUser)) return;

    const existing = await findExistingProfileByUserOrEmail(authUser.id, authUser.email);
    // Protect brand-new email/password signups that already have a password_hash
    if (existing?.password_hash) return;

    const supabaseAdmin = createServerSupabaseClient();
    await supabaseAdmin.auth.admin.deleteUser(authUser.id);
  } catch (err) {
    console.warn("[cleanupOrphanAuthUserIfNew] Warning:", err);
  }
}

export interface VerifiedGoogleTokenInfo {
  sub: string;
  email: string;
  name: string;
  picture: string;
}

/**
 * Verifies a Google ID token via Google's tokeninfo endpoint.
 * Used as a fallback when Supabase rejects a previously self-deleted (tombstoned) Google user as "banned".
 */
export async function verifyGoogleIdTokenInfo(idToken: string): Promise<VerifiedGoogleTokenInfo | null> {
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
      { cache: "no-store" }
    );
    if (!res.ok) return null;
    const payload = await res.json();
    const emailVerified = payload?.email_verified === true || payload?.email_verified === "true";
    if (!payload?.sub || !payload?.email || !emailVerified) return null;

    const allowedAuds = [
      process.env.GOOGLE_CLIENT_ID,
      process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID,
      "234009342912-dfat0ulsf3aoigmldd72bbfh3qhf3hfk.apps.googleusercontent.com",
    ].filter(Boolean);
    const audStr = typeof payload.aud === "string" ? payload.aud : "";
    const isDomicCareProjectAud = audStr.startsWith("234009342912-") && audStr.endsWith(".apps.googleusercontent.com");
    if (allowedAuds.length > 0 && audStr && !allowedAuds.includes(audStr) && !isDomicCareProjectAud) {
      return null;
    }

    return {
      sub: String(payload.sub),
      email: String(payload.email).trim().toLowerCase(),
      name: String(payload.name || payload.email.split("@")[0] || "DomicCare User"),
      picture: String(payload.picture || ""),
    };
  } catch (err) {
    console.warn("[verifyGoogleIdTokenInfo] Warning:", err);
    return null;
  }
}

/**
 * Finds an auth.users record linked to a specific Google `sub` identity.
 */
export async function findAuthUserByGoogleSub(googleSub: string): Promise<User | null> {
  try {
    const supabaseAdmin = createServerSupabaseClient();
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({
        page,
        perPage: 200,
      });
      if (error || !data?.users?.length) break;

      const match = data.users.find((u) =>
        (u.identities || []).some(
          (ident) =>
            ident.provider === "google" &&
            (ident.id === googleSub || ident.identity_data?.sub === googleSub)
        )
      );
      if (match) return match;
      if (data.users.length < 200) break;
    }
    return null;
  } catch (err) {
    console.warn("[findAuthUserByGoogleSub] Warning:", err);
    return null;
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
  const isDeletedProfile =
    existingProfile?.is_deleted === true || existingProfile?.account_status === "deleted";

  const resolvedRole = forceRoleUpdate
    ? preferredRole === "caregiver"
      ? "caregiver"
      : "user"
    : (!isDeletedProfile ? existingProfile?.role : undefined) ||
      (preferredRole === "caregiver" ? "caregiver" : metadata.role === "caregiver" ? "caregiver" : "user");

  const resolvedName =
    (!isDeletedProfile ? existingProfile?.full_name : undefined) ||
    metadata.full_name ||
    metadata.name ||
    (email ? email.split("@")[0] : "DomicCare User");

  const resolvedAvatar =
    (!isDeletedProfile ? existingProfile?.avatar_url : undefined) ||
    metadata.avatar_url ||
    metadata.picture ||
    `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(resolvedName)}`;

  if (!existingProfile || isDeletedProfile) {
    await supabaseAdmin.from("profiles").upsert(
      {
        id: authUser.id,
        email,
        full_name: resolvedName,
        avatar_url: resolvedAvatar,
        role: resolvedRole,
        is_deleted: false,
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
    if (forceRoleUpdate && existingProfile.account_status !== "active") {
      updates.account_status = "active";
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
        onboarding_pending: false,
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

function appendClearCookieHeaders(
  res: NextResponse,
  name: string,
  domain?: string,
  secure: boolean = process.env.NODE_ENV === "production"
) {
  res.headers.append(
    "Set-Cookie",
    buildSetCookieHeader(name, "", {
      maxAge: 0,
      path: "/",
      httpOnly: true,
      secure,
      sameSite: "Lax",
    })
  );
  if (domain) {
    res.headers.append(
      "Set-Cookie",
      buildSetCookieHeader(name, "", {
        maxAge: 0,
        path: "/",
        domain,
        httpOnly: true,
        secure,
        sameSite: "Lax",
      })
    );
  }
}

/**
 * Clears temporary Google OAuth cookies using direct Set-Cookie header appends
 * so it never overwrites auth cookies written by setAuthCookies() on the same NextResponse.
 */
export function clearOAuthTempCookies(res: NextResponse, domain?: string) {
  for (const name of OAUTH_TEMP_COOKIE_NAMES) {
    appendClearCookieHeaders(res, name, domain);
  }
}

export function setOAuthPendingCookie(
  res: NextResponse,
  payload: string,
  domain?: string
) {
  const secure = process.env.NODE_ENV === "production";
  res.headers.append(
    "Set-Cookie",
    buildSetCookieHeader(OAUTH_PENDING_COOKIE, payload, {
      httpOnly: true,
      secure,
      sameSite: "Lax",
      path: "/",
      maxAge: 600,
      domain,
    })
  );
}

export function clearOAuthPendingCookie(res: NextResponse, domain?: string) {
  appendClearCookieHeaders(res, OAUTH_PENDING_COOKIE, domain);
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
    sameSite: "Lax" as const,
    path: "/",
    maxAge: 600,
    domain,
  };

  if (cookieJar[OAUTH_PKCE_COOKIE]) {
    res.headers.append(
      "Set-Cookie",
      buildSetCookieHeader(OAUTH_PKCE_COOKIE, cookieJar[OAUTH_PKCE_COOKIE], baseOpts)
    );
  }
  if (role === "caregiver" || role === "user") {
    res.headers.append(
      "Set-Cookie",
      buildSetCookieHeader(OAUTH_ROLE_COOKIE, role, baseOpts)
    );
  } else {
    appendClearCookieHeaders(res, OAUTH_ROLE_COOKIE, domain, isProd);
  }
  if (mode === "login" || mode === "signup") {
    res.headers.append(
      "Set-Cookie",
      buildSetCookieHeader(OAUTH_MODE_COOKIE, mode, baseOpts)
    );
  }
}
