/**
 * Phase 1 Auth Security & Account Deletion Helpers
 * Pure, unit-testable utilities used by /api/auth/forgot-password and /api/account/delete.
 */

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmailFormat(email: unknown): email is string {
  if (typeof email !== "string") return false;
  return EMAIL_REGEX.test(email.trim());
}

/**
 * Resolves a safe canonical origin for password reset redirects.
 * Prevents unallowlisted / mobile-missing origins from causing Supabase generateLink failures.
 */
export function resolveCanonicalOrigin({
  reqOrigin,
  headerHost,
  headerProto,
  appUrl,
}: {
  reqOrigin?: string | null;
  headerHost?: string | null;
  headerProto?: string | null;
  appUrl?: string | null;
}): string {
  const configuredAppUrl = (appUrl || process.env.NEXT_PUBLIC_APP_URL || "https://domiccare.com")
    .trim()
    .replace(/\/+$/, "");

  const cleanOrigin = (reqOrigin || "").trim().replace(/\/+$/, "");
  if (
    cleanOrigin &&
    !cleanOrigin.includes("undefined") &&
    (cleanOrigin.startsWith("https://domiccare.com") ||
      cleanOrigin.startsWith("https://www.domiccare.com") ||
      cleanOrigin.startsWith("http://localhost:") ||
      cleanOrigin.startsWith("http://127.0.0.1:") ||
      cleanOrigin === configuredAppUrl)
  ) {
    return cleanOrigin;
  }

  const cleanHost = (headerHost || "").trim();
  if (cleanHost) {
    const isLocal = cleanHost.includes("localhost") || cleanHost.startsWith("127.0.0.1");
    const proto = headerProto || (isLocal ? "http" : "https");
    const candidate = `${proto}://${cleanHost}`.replace(/\/+$/, "");
    if (
      isLocal ||
      cleanHost === "domiccare.com" ||
      cleanHost === "www.domiccare.com" ||
      candidate === configuredAppUrl
    ) {
      return candidate;
    }
  }

  return configuredAppUrl;
}

// Sliding-window rate limiter for forgot-password (3 requests per 15 minutes per email)
const RESET_WINDOW_MS = 15 * 60 * 1000;
const RESET_MAX_ATTEMPTS = 3;
const resetAttemptsMap = new Map<string, number[]>();

export function checkResetRateLimit(
  email: string,
  nowMs: number = Date.now(),
  maxAttempts: number = RESET_MAX_ATTEMPTS,
  windowMs: number = RESET_WINDOW_MS
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const key = email.trim().toLowerCase();
  const cutoff = nowMs - windowMs;
  const recent = (resetAttemptsMap.get(key) || []).filter((ts) => ts > cutoff);

  if (recent.length >= maxAttempts) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    resetAttemptsMap.set(key, recent);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  recent.push(nowMs);
  resetAttemptsMap.set(key, recent);
  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - recent.length),
    retryAfterSeconds: 0,
  };
}

export function clearResetRateLimitForTests() {
  resetAttemptsMap.clear();
}

export interface DeletionGuardInput {
  role: string;
  hasActiveBookings: boolean;
  hasPasswordAuth: boolean;
  passwordProvided?: string;
  confirmationText?: string;
}

export interface DeletionGuardResult {
  allowed: boolean;
  statusCode: number;
  code?: string;
  message?: string;
}

/**
 * Pure validation guard for self-service account deletion.
 */
export function validateAccountDeletionPreconditions(
  input: DeletionGuardInput
): DeletionGuardResult {
  if (input.role === "admin") {
    return {
      allowed: false,
      statusCode: 403,
      code: "ADMIN_DELETE_FORBIDDEN",
      message: "Admin accounts cannot be self-deleted. Contact system owner.",
    };
  }

  if (input.hasActiveBookings) {
    return {
      allowed: false,
      statusCode: 409,
      code: "ACTIVE_BOOKINGS_EXIST",
      message:
        "You have active or awaiting-approval bookings. Please complete or cancel them before deleting your account.",
    };
  }

  if (input.hasPasswordAuth) {
    if (!input.passwordProvided || input.passwordProvided.trim().length === 0) {
      return {
        allowed: false,
        statusCode: 400,
        code: "PASSWORD_REQUIRED",
        message: "Please enter your current password to confirm account deletion.",
      };
    }
  } else {
    if ((input.confirmationText || "").trim().toUpperCase() !== "DELETE") {
      return {
        allowed: false,
        statusCode: 400,
        code: "CONFIRMATION_REQUIRED",
        message: 'Please type "DELETE" to confirm permanent account deletion.',
      };
    }
  }

  return { allowed: true, statusCode: 200 };
}

export function buildAnonymizedProfileUpdate(userId: string) {
  const shortId = userId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12) || "user";
  return {
    full_name: "Deleted User",
    email: `deleted_${shortId}@deleted.domiccare.local`,
    phone: null,
    avatar_url: null,
    password_hash: null,
    is_deleted: true,
    account_status: "deleted",
    updated_at: new Date().toISOString(),
  };
}
