import { NextRequest, NextResponse } from "next/server";
import {
  SESSION_EXPIRES_AT_COOKIE,
  appendClearAuthCookiesHeaders,
  evaluateProxyNavigation,
} from "./lib/web-session";

export default function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  const decision = evaluateProxyNavigation({
    pathname,
    expiredParam: searchParams.get("expired"),
    token: request.cookies.get("token")?.value,
    refreshToken: request.cookies.get("refresh_token")?.value,
    role: request.cookies.get("user_role")?.value,
    sessionExpiresAtRaw: request.cookies.get(SESSION_EXPIRES_AT_COOKIE)?.value,
    hostHeader:
      request.headers.get("x-forwarded-host") || request.headers.get("host"),
  });

  const response =
    decision.action === "redirect"
      ? NextResponse.redirect(new URL(decision.destination, request.url))
      : NextResponse.next();

  if (decision.clearCookies) {
    appendClearAuthCookiesHeaders(response.headers, decision.cookieDomain);
  }

  return response;
}

export { proxy };

export const config = {
  matcher: [
    "/user/:path*",
    "/caregiver/:path*",
    "/admin/:path*",
    "/login",
  ],
};
