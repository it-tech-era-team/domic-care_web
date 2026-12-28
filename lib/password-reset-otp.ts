import crypto from "crypto";

export const OTP_LENGTH = 6;
export const OTP_RESEND_COOLDOWN_SECONDS = 120; // 2 minutes
export const OTP_EXPIRY_SECONDS = 600; // 10 minutes
export const OTP_MAX_ATTEMPTS = 5;

export const ALLOWED_DELETION_REASONS = [
  "I don't want to use DomicCare anymore",
  "I'm not happy with the DomicCare app",
  "DomicCare is too expensive",
  "Something else",
  "No reason",
] as const;

export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateResetToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function hashSecret(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function timingSafeHashMatch(rawValue: string, expectedHash: string): boolean {
  if (!rawValue || !expectedHash) return false;
  const candidate = hashSecret(rawValue);
  const a = Buffer.from(candidate, "hex");
  const b = Buffer.from(expectedHash, "hex");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isValidOtpFormat(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  return /^\d{6}$/.test(raw.trim());
}

export function getRemainingCooldownSeconds(
  resendAvailableAtIso?: string | null,
  nowMs: number = Date.now()
): number {
  if (!resendAvailableAtIso) return 0;
  const targetMs = new Date(resendAvailableAtIso).getTime();
  if (!Number.isFinite(targetMs) || targetMs <= nowMs) return 0;
  return Math.ceil((targetMs - nowMs) / 1000);
}

export function isOtpExpired(
  expiresAtIso?: string | null,
  nowMs: number = Date.now()
): boolean {
  if (!expiresAtIso) return true;
  const expiresMs = new Date(expiresAtIso).getTime();
  if (!Number.isFinite(expiresMs)) return true;
  return expiresMs <= nowMs;
}

export function sanitizeDeletionReasons(
  rawReasons: unknown,
  rawOtherReason: unknown
): { reasons: string[]; otherReason: string } {
  const allowedSet = new Set<string>(ALLOWED_DELETION_REASONS);
  const cleaned: string[] = [];

  if (Array.isArray(rawReasons)) {
    for (const item of rawReasons) {
      if (typeof item === "string") {
        const trimmed = item.trim();
        if (allowedSet.has(trimmed) && !cleaned.includes(trimmed)) {
          cleaned.push(trimmed);
        }
      }
    }
  }

  // "No reason" is mutually exclusive with specific reasons
  const finalReasons = cleaned.includes("No reason") ? ["No reason"] : cleaned;

  const otherReason =
    finalReasons.includes("Something else") && typeof rawOtherReason === "string"
      ? rawOtherReason.trim().slice(0, 500)
      : "";

  return { reasons: finalReasons, otherReason };
}
