import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_WEB_SESSION_MAX_AGE_SECONDS,
  WEB_SESSION_COOKIE_NAMES,
  appendClearAuthCookiesHeaders,
  buildSetCookieHeader,
  computeNewSessionExpiresAt,
  evaluateProxyNavigation,
  getEffectiveSessionExpiry,
  getWebSessionMaxAgeSeconds,
  isWebSessionExpired,
  parseSessionExpiresAt,
  resolveCookieDomainFromHost,
} from '../lib/web-session.ts';

function getSetCookies(headers: Headers): string[] {
  const anyHeaders = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof anyHeaders.getSetCookie === 'function') {
    return anyHeaders.getSetCookie();
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

describe('12-Hour Web Session Management & Cookie Helpers', () => {
  it('defaults to strictly 12 hours (43200 seconds)', () => {
    assert.equal(DEFAULT_WEB_SESSION_MAX_AGE_SECONDS, 43200);
    assert.equal(getWebSessionMaxAgeSeconds(), 43200);

    const now = 1_700_000_000_000;
    assert.equal(computeNewSessionExpiresAt(now), now + 12 * 3600 * 1000);
  });

  it('parses and validates session_expires_at strictly', () => {
    const now = 1_700_000_000_000;
    assert.equal(parseSessionExpiresAt(undefined), null);
    assert.equal(parseSessionExpiresAt(''), null);
    assert.equal(parseSessionExpiresAt('abc'), null);
    assert.equal(parseSessionExpiresAt('-100'), null);
    assert.equal(parseSessionExpiresAt('0'), null);
    assert.equal(parseSessionExpiresAt(String(now + 60_000)), now + 60_000);

    assert.equal(isWebSessionExpired(undefined, now), true);
    assert.equal(isWebSessionExpired(String(now - 1), now), true);
    assert.equal(isWebSessionExpired(String(now), now), true);
    assert.equal(isWebSessionExpired(String(now + 1000), now), false);
  });

  it('preserves remaining session time on refresh and clamps tampered timestamps to 12h', () => {
    const now = 1_700_000_000_000;
    const threeHoursLater = now + 3 * 3600 * 1000;
    const preserved = getEffectiveSessionExpiry(threeHoursLater, now);
    assert.equal(preserved.expiresAtMs, threeHoursLater);
    assert.equal(preserved.remainingSeconds, 3 * 3600);

    // Tampered 30-day future timestamp is clamped to 12h max
    const thirtyDaysLater = now + 30 * 24 * 3600 * 1000;
    const clamped = getEffectiveSessionExpiry(thirtyDaysLater, now);
    assert.equal(clamped.expiresAtMs, now + 12 * 3600 * 1000);
    assert.equal(clamped.remainingSeconds, 12 * 3600);

    // Expired timestamp yields 0 remaining seconds
    const expired = getEffectiveSessionExpiry(now - 5000, now);
    assert.equal(expired.remainingSeconds, 0);
  });

  it('resolves shared cookie domain only for domiccare.com hosts', () => {
    assert.equal(resolveCookieDomainFromHost('domiccare.com'), '.domiccare.com');
    assert.equal(resolveCookieDomainFromHost('www.domiccare.com:443'), '.domiccare.com');
    assert.equal(resolveCookieDomainFromHost('localhost:3000'), undefined);
    assert.equal(resolveCookieDomainFromHost('example.com'), undefined);
  });

  it('emits BOTH host-only and .domiccare.com Set-Cookie clear headers for all 4 cookies', () => {
    const headers = new Headers();
    appendClearAuthCookiesHeaders(headers, '.domiccare.com', true);
    const setCookies = getSetCookies(headers);

    // 4 cookies x 2 scopes (host-only + .domiccare.com) = 8 Set-Cookie headers
    assert.equal(setCookies.length, WEB_SESSION_COOKIE_NAMES.length * 2);

    for (const name of WEB_SESSION_COOKIE_NAMES) {
      const hostOnly = setCookies.find(
        (c) => c.startsWith(`${name}=;`) && !c.includes('Domain=.domiccare.com')
      );
      const sharedDomain = setCookies.find(
        (c) => c.startsWith(`${name}=;`) && c.includes('Domain=.domiccare.com')
      );
      assert.ok(hostOnly, `Missing host-only clear header for ${name}`);
      assert.ok(sharedDomain, `Missing .domiccare.com clear header for ${name}`);
      assert.ok(hostOnly!.includes('Max-Age=0'));
      assert.ok(hostOnly!.includes('Expires=Thu, 01 Jan 1970 00:00:00 GMT'));
      assert.ok(sharedDomain!.includes('Max-Age=0'));
    }
  });

  it('formats Set-Cookie headers with HttpOnly, Secure, SameSite, Domain, and Max-Age', () => {
    const header = buildSetCookieHeader('token', 'abc123', {
      maxAge: 3600,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      domain: '.domiccare.com',
    });
    assert.ok(header.includes('token=abc123'));
    assert.ok(header.includes('Max-Age=3600'));
    assert.ok(header.includes('Domain=.domiccare.com'));
    assert.ok(header.includes('HttpOnly'));
    assert.ok(header.includes('Secure'));
    assert.ok(header.includes('SameSite=Lax'));
  });
});

describe('proxy.ts Zero-Loop Expired Session Handling', () => {
  const now = 1_700_000_000_000;

  it('redirects stale legacy cookies (no session_expires_at) on /user/dashboard to /login?expired=1 and clears cookies', () => {
    const decision = evaluateProxyNavigation({
      pathname: '/user/dashboard',
      refreshToken: 'stale-refresh-token',
      role: 'user',
      hostHeader: 'domiccare.com',
      nowMs: now,
    });

    assert.equal(decision.action, 'redirect');
    assert.equal(decision.destination, '/login?next=%2Fuser%2Fdashboard&expired=1');
    assert.equal(decision.clearCookies, true);
    assert.equal(decision.cookieDomain, '.domiccare.com');
  });

  it('NEVER bounces /login back to dashboard when cookies are expired or legacy (breaks infinite loop)', () => {
    const decision = evaluateProxyNavigation({
      pathname: '/login',
      refreshToken: 'dead-token',
      role: 'caregiver',
      sessionExpiresAtRaw: String(now - 60_000),
      hostHeader: 'domiccare.com',
      nowMs: now,
    });

    assert.equal(decision.action, 'next');
    assert.equal(decision.clearCookies, true);
    assert.equal(decision.cookieDomain, '.domiccare.com');
  });

  it('NEVER bounces /login?expired=1 back to dashboard even if cookies are still present', () => {
    const decision = evaluateProxyNavigation({
      pathname: '/login',
      expiredParam: '1',
      token: 'some-token',
      refreshToken: 'some-refresh',
      role: 'user',
      sessionExpiresAtRaw: String(now + 3600_000),
      hostHeader: 'domiccare.com',
      nowMs: now,
    });

    assert.equal(decision.action, 'next');
    assert.equal(decision.clearCookies, true);
  });

  it('allows valid 12-hour session on matching role route and redirects /login to dashboard', () => {
    const futureExpiry = String(now + 6 * 3600 * 1000);

    const dashDecision = evaluateProxyNavigation({
      pathname: '/user/dashboard',
      token: 'valid-token',
      refreshToken: 'valid-refresh',
      role: 'user',
      sessionExpiresAtRaw: futureExpiry,
      hostHeader: 'domiccare.com',
      nowMs: now,
    });
    assert.equal(dashDecision.action, 'next');
    assert.equal(dashDecision.clearCookies, false);

    const loginDecision = evaluateProxyNavigation({
      pathname: '/login',
      token: 'valid-token',
      refreshToken: 'valid-refresh',
      role: 'user',
      sessionExpiresAtRaw: futureExpiry,
      hostHeader: 'domiccare.com',
      nowMs: now,
    });
    assert.equal(loginDecision.action, 'redirect');
    assert.equal(loginDecision.destination, '/user/dashboard');
    assert.equal(loginDecision.clearCookies, false);
  });

  it('enforces role isolation for valid sessions', () => {
    const futureExpiry = String(now + 6 * 3600 * 1000);
    const decision = evaluateProxyNavigation({
      pathname: '/admin/dashboard',
      token: 'valid-token',
      role: 'user',
      sessionExpiresAtRaw: futureExpiry,
      hostHeader: 'domiccare.com',
      nowMs: now,
    });

    assert.equal(decision.action, 'redirect');
    assert.equal(decision.destination, '/user/dashboard');
    assert.equal(decision.clearCookies, false);
  });

  it('redirects unauthenticated visitors without setting unnecessary clear headers', () => {
    const decision = evaluateProxyNavigation({
      pathname: '/caregiver/bookings',
      hostHeader: 'domiccare.com',
      nowMs: now,
    });

    assert.equal(decision.action, 'redirect');
    assert.equal(decision.destination, '/login?next=%2Fcaregiver%2Fbookings');
    assert.equal(decision.clearCookies, false);
  });
});

describe('Mobile Bearer Auth Safety & Concurrency Contracts', () => {
  const rootDir = path.resolve(process.cwd());

  it('preserves Authorization Bearer mobile flow untouched before cookie expiry checks', () => {
    const src = fs.readFileSync(path.join(rootDir, 'lib/supabase-auth.ts'), 'utf8');
    const bearerIdx = src.indexOf('if (bearerToken)');
    const cookieIdx = src.indexOf('SESSION_EXPIRES_AT_COOKIE');
    assert.ok(bearerIdx > -1, 'Bearer token branch must exist');
    assert.ok(cookieIdx > -1, 'Web session expiry cookie check must exist');
    assert.ok(
      src.includes('allowRefresh: false'),
      'verifyRequestSession must default to allowRefresh: false to prevent concurrent refresh_token burn'
    );
  });

  it('keeps mobile Google sign-in route untouched', () => {
    const mobileSrc = fs.readFileSync(
      path.join(rootDir, 'app/api/auth/google/mobile/route.ts'),
      'utf8'
    );
    assert.ok(!mobileSrc.includes('session_expires_at'));
  });
});

describe('Google OAuth Set-Cookie Preservation (No NextResponse.cookies.set Overwrite)', () => {
  const rootDir = path.resolve(process.cwd());

  it('never mixes res.cookies.set() with setAuthCookies() in OAuth routes or google-auth.ts', () => {
    const filesToCheck = [
      'app/api/auth/callback/route.ts',
      'app/api/auth/google/role/route.ts',
      'lib/google-auth.ts',
    ];

    for (const relPath of filesToCheck) {
      const src = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      assert.equal(
        /\.cookies\.set\(/.test(src),
        false,
        `${relPath} must not call .cookies.set() because NextResponse.cookies.set overwrites Set-Cookie headers appended by setAuthCookies()`
      );
    }
  });

  it('preserves all 4 auth cookies when clearing OAuth temp cookies via headers.append on NextResponse.redirect', async () => {
    const { NextResponse } = await import('next/server.js');
    const res = NextResponse.redirect('https://domiccare.com/user/dashboard');

    // Simulate setAuthCookies()
    for (const [name, value] of [
      ['token', 'access-jwt'],
      ['refresh_token', 'refresh-jwt'],
      ['user_role', 'user'],
      ['session_expires_at', String(Date.now() + 3600_000)],
    ]) {
      res.headers.append(
        'Set-Cookie',
        buildSetCookieHeader(name, value, {
          maxAge: 3600,
          httpOnly: name === 'token' || name === 'refresh_token',
          secure: true,
          sameSite: 'Lax',
          domain: '.domiccare.com',
        })
      );
    }

    // Simulate clearOAuthTempCookies()
    for (const name of ['sb_google_pkce_verifier', 'sb_google_role', 'sb_google_mode']) {
      res.headers.append(
        'Set-Cookie',
        buildSetCookieHeader(name, '', {
          maxAge: 0,
          httpOnly: true,
          secure: true,
          sameSite: 'Lax',
          domain: '.domiccare.com',
        })
      );
    }

    const setCookies = getSetCookies(res.headers);
    for (const authCookie of WEB_SESSION_COOKIE_NAMES) {
      assert.ok(
        setCookies.some((h) => h.startsWith(`${authCookie}=`) && !h.includes('Max-Age=0')),
        `Expected active auth cookie ${authCookie} to be preserved`
      );
    }
    for (const tempCookie of ['sb_google_pkce_verifier', 'sb_google_role', 'sb_google_mode']) {
      assert.ok(
        setCookies.some((h) => h.startsWith(`${tempCookie}=;`) && h.includes('Max-Age=0')),
        `Expected temp OAuth cookie ${tempCookie} to be cleared`
      );
    }
  });
});
