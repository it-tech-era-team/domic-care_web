export const DEFAULT_WEB_SESSION_MAX_AGE_SECONDS = 12 * 3600; // 12 hours
export const SESSION_EXPIRES_AT_COOKIE = "session_expires_at";
export const WEB_SESSION_COOKIE_NAMES = [
  "token",
  "refresh_token",
  "user_role",
  SESSION_EXPIRES_AT_COOKIE,
] as const;

export function getWebSessionMaxAgeSeconds(): number {
  const raw = process.env.WEB_SESSION_MAX_AGE_SECONDS;
  if (!raw) return DEFAULT_WEB_SESSION_MAX_AGE_SECONDS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_WEB_SESSION_MAX_AGE_SECONDS;
  }
  return parsed;
}

export function computeNewSessionExpiresAt(
  nowMs: number = Date.now(),
  maxAgeSeconds: number = getWebSessionMaxAgeSeconds()
): number {
  return nowMs + maxAgeSeconds * 1000;
}

export function parseSessionExpiresAt(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

export function isWebSessionExpired(
  expiresAtRaw?: string | null,
  nowMs: number = Date.now()
): boolean {
  const expiresAt = parseSessionExpiresAt(expiresAtRaw);
  if (expiresAt === null) return true;
  return expiresAt <= nowMs;
}

export function getEffectiveSessionExpiry(
  requestedExpiresAtMs?: number | null,
  nowMs: number = Date.now(),
  maxAgeSeconds: number = getWebSessionMaxAgeSeconds()
): { expiresAtMs: number; remainingSeconds: number } {
  const maxAllowedExpiresAtMs = nowMs + maxAgeSeconds * 1000;
  const expiresAtMs =
    typeof requestedExpiresAtMs === "number" && Number.isFinite(requestedExpiresAtMs)
      ? Math.min(requestedExpiresAtMs, maxAllowedExpiresAtMs)
      : maxAllowedExpiresAtMs;
  const remainingSeconds = Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
  return { expiresAtMs, remainingSeconds };
}

export function resolveCookieDomainFromHost(hostHeader?: string | null): string | undefined {
  if (!hostHeader) return undefined;
  const host = hostHeader.split(",")[0].trim().split(":")[0].toLowerCase();
  if (host === "domiccare.com" || host.endsWith(".domiccare.com")) {
    return ".domiccare.com";
  }
  return undefined;
}

export interface CookieSerializeOptions {
  maxAge: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "Lax" | "Strict" | "None";
  path?: string;
  domain?: string;
}

export function buildSetCookieHeader(
  name: string,
  value: string,
  opts: CookieSerializeOptions
): string {
  const maxAge = Math.max(0, Math.floor(opts.maxAge));
  const parts: string[] = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${opts.path || "/"}`,
    `Max-Age=${maxAge}`,
  ];
  if (maxAge === 0) {
    parts.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  }
  if (opts.domain) {
    parts.push(`Domain=${opts.domain}`);
  }
  if (opts.httpOnly) {
    parts.push("HttpOnly");
  }
  if (opts.secure) {
    parts.push("Secure");
  }
  parts.push(`SameSite=${opts.sameSite || "Lax"}`);
  return parts.join("; ");
}

export function appendClearAuthCookiesHeaders(
  headers: Headers,
  domain?: string,
  secure: boolean = process.env.NODE_ENV === "production"
): void {
  for (const name of WEB_SESSION_COOKIE_NAMES) {
    const httpOnly = name === "token" || name === "refresh_token";
    headers.append(
      "Set-Cookie",
      buildSetCookieHeader(name, "", {
        maxAge: 0,
        path: "/",
        httpOnly,
        secure,
        sameSite: "Lax",
      })
    );
    if (domain) {
      headers.append(
        "Set-Cookie",
        buildSetCookieHeader(name, "", {
          maxAge: 0,
          path: "/",
          domain,
          httpOnly,
          secure,
          sameSite: "Lax",
        })
      );
    }
  }
}

const USER_ROUTES = ["/user"];
const CAREGIVER_ROUTES = ["/caregiver"];
const ADMIN_ROUTES = ["/admin"];

function matchesPrefix(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export interface ProxyNavigationInput {
  pathname: string;
  expiredParam?: string | null;
  token?: string | null;
  refreshToken?: string | null;
  role?: string | null;
  sessionExpiresAtRaw?: string | null;
  hostHeader?: string | null;
  nowMs?: number;
}

export type ProxyNavigationDecision =
  | {
      action: "redirect";
      destination: string;
      clearCookies: boolean;
      cookieDomain?: string;
    }
  | {
      action: "next";
      clearCookies: boolean;
      cookieDomain?: string;
    };

export function evaluateProxyNavigation(
  input: ProxyNavigationInput
): ProxyNavigationDecision {
  const {
    pathname,
    expiredParam,
    token,
    refreshToken,
    sessionExpiresAtRaw,
    hostHeader,
    nowMs = Date.now(),
  } = input;
  const role = input.role || "";

  const hasAnyAuthCookie = Boolean(
    token || refreshToken || role || sessionExpiresAtRaw
  );
  const hasValidSession = Boolean(
    (token || refreshToken) && !isWebSessionExpired(sessionExpiresAtRaw, nowMs)
  );
  const cookieDomain = resolveCookieDomainFromHost(hostHeader);

  const isUserRoute = matchesPrefix(pathname, USER_ROUTES);
  const isCaregiverRoute = matchesPrefix(pathname, CAREGIVER_ROUTES);
  const isAdminRoute = matchesPrefix(pathname, ADMIN_ROUTES);

  // 1. Unauthenticated or expired session on protected route -> clear cookies & redirect to /login
  if ((isUserRoute || isCaregiverRoute || isAdminRoute) && !hasValidSession) {
    const params = new URLSearchParams();
    params.set("next", pathname);
    if (hasAnyAuthCookie) {
      params.set("expired", "1");
    }
    return {
      action: "redirect",
      destination: `/login?${params.toString()}`,
      clearCookies: hasAnyAuthCookie,
      cookieDomain,
    };
  }

  // 2. Authenticated but trying to access unauthorized role paths
  if (hasValidSession && role) {
    if (isUserRoute && role !== "user") {
      return {
        action: "redirect",
        destination:
          role === "caregiver" ? "/caregiver/dashboard" : "/admin/dashboard",
        clearCookies: false,
        cookieDomain,
      };
    }
    if (isCaregiverRoute && role !== "caregiver") {
      return {
        action: "redirect",
        destination: role === "user" ? "/user/dashboard" : "/admin/dashboard",
        clearCookies: false,
        cookieDomain,
      };
    }
    if (isAdminRoute && role !== "admin") {
      return {
        action: "redirect",
        destination:
          role === "user" ? "/user/dashboard" : "/caregiver/dashboard",
        clearCookies: false,
        cookieDomain,
      };
    }
  }

  // 3. /login handling: never bounce expired/stale sessions back to dashboard
  if (pathname.startsWith("/login")) {
    const forceExpired = expiredParam === "1";
    if (forceExpired || !hasValidSession) {
      return {
        action: "next",
        clearCookies: hasAnyAuthCookie,
        cookieDomain,
      };
    }

    if (hasValidSession && role) {
      const dest =
        role === "admin"
          ? "/admin/dashboard"
          : role === "caregiver"
          ? "/caregiver/dashboard"
          : "/user/dashboard";
      return {
        action: "redirect",
        destination: dest,
        clearCookies: false,
        cookieDomain,
      };
    }
  }

  return {
    action: "next",
    clearCookies: false,
    cookieDomain,
  };
}
