import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "./supabase-server";
import {
  SESSION_EXPIRES_AT_COOKIE,
  WEB_SESSION_COOKIE_NAMES,
  appendClearAuthCookiesHeaders,
  buildSetCookieHeader,
  getEffectiveSessionExpiry,
  parseSessionExpiresAt,
  resolveCookieDomainFromHost,
} from "./web-session";

export type SessionUser = {
  id: string;
  email: string;
  role: "user" | "caregiver" | "admin";
  fullName: string;
  phone: string;
  avatarUrl: string;
  address: string;
};

export interface VerifySessionResult {
  user: SessionUser | null;
  sessionExpired?: boolean;
  sessionExpiresAt?: number | null;
  refreshedTokens?: {
    accessToken: string;
    refreshToken: string;
    expiresIn?: number;
    role: "user" | "caregiver" | "admin";
    sessionExpiresAt?: number | null;
  } | null;
}

export interface VerifySessionOptions {
  /**
   * Only allow refreshing Supabase's single-use refresh_token when the caller
   * will write the rotated tokens back to response cookies via setAuthCookies.
   * Defaults to false so concurrent read-only API routes never burn refresh_token.
   */
  allowRefresh?: boolean;
}

export function resolveCookieDomain(req?: NextRequest): string | undefined {
  if (!req) return undefined;
  return resolveCookieDomainFromHost(
    req.headers.get("x-forwarded-host") || req.headers.get("host")
  );
}

export function setAuthCookies(
  response: NextResponse,
  accessToken: string,
  refreshToken: string,
  role: string,
  expiresIn: number = 3600,
  domainOrReq?: string | NextRequest,
  sessionExpiresAtMs?: number | null
): number {
  const domain =
    typeof domainOrReq === "string" ? domainOrReq : resolveCookieDomain(domainOrReq);
  const secure = process.env.NODE_ENV === "production";

  const { expiresAtMs, remainingSeconds } = getEffectiveSessionExpiry(sessionExpiresAtMs);
  if (remainingSeconds <= 0) {
    clearAuthCookies(response, domainOrReq);
    return 0;
  }

  const normalizedAccessExpiresIn =
    typeof expiresIn === "number" && Number.isFinite(expiresIn) && expiresIn > 0
      ? Math.floor(expiresIn)
      : 3600;
  const tokenMaxAge = Math.min(normalizedAccessExpiresIn, remainingSeconds);

  // If setting on shared domain, append host-only clear headers first so stale
  // host-only duplicates cannot shadow the shared .domiccare.com cookies.
  if (domain) {
    for (const name of WEB_SESSION_COOKIE_NAMES) {
      response.headers.append(
        "Set-Cookie",
        buildSetCookieHeader(name, "", {
          maxAge: 0,
          path: "/",
          httpOnly: name === "token" || name === "refresh_token",
          secure,
          sameSite: "Lax",
        })
      );
    }
  }

  response.headers.append(
    "Set-Cookie",
    buildSetCookieHeader("token", accessToken, {
      httpOnly: true,
      secure,
      sameSite: "Lax",
      path: "/",
      maxAge: tokenMaxAge,
      domain,
    })
  );

  response.headers.append(
    "Set-Cookie",
    buildSetCookieHeader("refresh_token", refreshToken, {
      httpOnly: true,
      secure,
      sameSite: "Lax",
      path: "/",
      maxAge: remainingSeconds,
      domain,
    })
  );

  response.headers.append(
    "Set-Cookie",
    buildSetCookieHeader("user_role", role, {
      httpOnly: false,
      secure,
      sameSite: "Lax",
      path: "/",
      maxAge: remainingSeconds,
      domain,
    })
  );

  response.headers.append(
    "Set-Cookie",
    buildSetCookieHeader(SESSION_EXPIRES_AT_COOKIE, String(expiresAtMs), {
      httpOnly: false,
      secure,
      sameSite: "Lax",
      path: "/",
      maxAge: remainingSeconds,
      domain,
    })
  );

  return expiresAtMs;
}

export function clearAuthCookies(
  response: NextResponse,
  reqOrDomain?: NextRequest | string
) {
  const domain =
    typeof reqOrDomain === "string" ? reqOrDomain : resolveCookieDomain(reqOrDomain);
  appendClearAuthCookiesHeaders(response.headers, domain);
}

export async function verifyRequestSessionDetails(
  req: NextRequest,
  options?: VerifySessionOptions
): Promise<VerifySessionResult> {
  try {
    const authHeader = req.headers.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : null;

    const supabase = createServerSupabaseClient();
    let authUser = null;
    let newRefreshedTokens: VerifySessionResult["refreshedTokens"] = null;
    let sessionExpiresAt: number | null = null;

    if (bearerToken) {
      // Mobile / Bearer JWT path — untouched by web cookie session expiration
      const { data, error } = await supabase.auth.getUser(bearerToken);
      if (!error && data.user) {
        authUser = data.user;
      }
    } else {
      // Browser cookie path — enforce hard web session lifetime (default 12 hours)
      const token = req.cookies.get("token")?.value || null;
      const refreshToken = req.cookies.get("refresh_token")?.value || null;
      const rawExpiresAt = req.cookies.get(SESSION_EXPIRES_AT_COOKIE)?.value || null;
      const parsedExpiresAt = parseSessionExpiresAt(rawExpiresAt);

      if (!token && !refreshToken) {
        return { user: null };
      }

      if (parsedExpiresAt === null || parsedExpiresAt <= Date.now()) {
        return { user: null, sessionExpired: true };
      }

      sessionExpiresAt = parsedExpiresAt;

      if (token) {
        const { data, error } = await supabase.auth.getUser(token);
        if (!error && data.user) {
          authUser = data.user;
        }
      }

      // Only refresh using single-use refresh_token when caller will persist rotated cookies
      if (!authUser && refreshToken && options?.allowRefresh) {
        const { data, error } = await supabase.auth.refreshSession({
          refresh_token: refreshToken,
        });

        if (!error && data.session && data.user) {
          authUser = data.user;
          newRefreshedTokens = {
            accessToken: data.session.access_token,
            refreshToken: data.session.refresh_token,
            expiresIn: data.session.expires_in,
            role: (data.user.user_metadata?.role as any) || "user",
            sessionExpiresAt,
          };
        } else {
          return { user: null, sessionExpired: true };
        }
      }
    }

    if (!authUser) {
      return { user: null };
    }

    // Read profile to get role, full name, phone, avatar url, address
    const { data: profile } = await supabase
      .from("profiles")
      .select("id, full_name, email, role, phone, avatar_url, address")
      .eq("id", authUser.id)
      .single();

    if (!profile) {
      return { user: null };
    }

    const user: SessionUser = {
      id: profile.id,
      email: profile.email,
      role: profile.role as "user" | "caregiver" | "admin",
      fullName: profile.full_name,
      phone: profile.phone || "",
      avatarUrl: profile.avatar_url || "",
      address: profile.address || "",
    };

    if (newRefreshedTokens) {
      newRefreshedTokens.role = user.role;
    }

    return {
      user,
      sessionExpiresAt,
      refreshedTokens: newRefreshedTokens,
    };
  } catch (err) {
    console.error("[Session verification error]", err);
    return { user: null };
  }
}

export async function verifyRequestSession(
  req: NextRequest
): Promise<SessionUser | null> {
  const result = await verifyRequestSessionDetails(req, { allowRefresh: false });
  return result.user;
}

