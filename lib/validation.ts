/**
 * Shared Registration, Password Policy, International E.164 Phone & Caregiver Onboarding Validators
 */

export interface CountryCallingCode {
  code: string; // ISO-2
  name: string;
  dialCode: string; // e.g. "+359"
  flag: string;
}

export const COUNTRY_CALLING_CODES: CountryCallingCode[] = [
  { code: "BG", name: "Bulgaria", dialCode: "+359", flag: "🇧🇬" },
  { code: "GB", name: "United Kingdom", dialCode: "+44", flag: "🇬🇧" },
  { code: "DE", name: "Germany", dialCode: "+49", flag: "🇩🇪" },
  { code: "FR", name: "France", dialCode: "+33", flag: "🇫🇷" },
  { code: "IT", name: "Italy", dialCode: "+39", flag: "🇮🇹" },
  { code: "ES", name: "Spain", dialCode: "+34", flag: "🇪🇸" },
  { code: "NL", name: "Netherlands", dialCode: "+31", flag: "🇳🇱" },
  { code: "BE", name: "Belgium", dialCode: "+32", flag: "🇧🇪" },
  { code: "AT", name: "Austria", dialCode: "+43", flag: "🇦🇹" },
  { code: "CH", name: "Switzerland", dialCode: "+41", flag: "🇨🇭" },
  { code: "GR", name: "Greece", dialCode: "+30", flag: "🇬🇷" },
  { code: "RO", name: "Romania", dialCode: "+40", flag: "🇷🇴" },
  { code: "PL", name: "Poland", dialCode: "+48", flag: "🇵🇱" },
  { code: "IE", name: "Ireland", dialCode: "+353", flag: "🇮🇪" },
  { code: "PT", name: "Portugal", dialCode: "+351", flag: "🇵🇹" },
  { code: "SE", name: "Sweden", dialCode: "+46", flag: "🇸🇪" },
  { code: "NO", name: "Norway", dialCode: "+47", flag: "🇳🇴" },
  { code: "DK", name: "Denmark", dialCode: "+45", flag: "🇩🇰" },
  { code: "US", name: "United States", dialCode: "+1", flag: "🇺🇸" },
  { code: "CA", name: "Canada", dialCode: "+1", flag: "🇨🇦" },
  { code: "AU", name: "Australia", dialCode: "+61", flag: "🇦🇺" },
  { code: "AE", name: "United Arab Emirates", dialCode: "+971", flag: "🇦🇪" },
  { code: "SA", name: "Saudi Arabia", dialCode: "+966", flag: "🇸🇦" },
  { code: "TR", name: "Turkey", dialCode: "+90", flag: "🇹🇷" },
  { code: "PK", name: "Pakistan", dialCode: "+92", flag: "🇵🇰" },
  { code: "IN", name: "India", dialCode: "+91", flag: "🇮🇳" },
  { code: "PH", name: "Philippines", dialCode: "+63", flag: "🇵🇭" },
];

export const CAREGIVER_JOB_TITLE_PRESETS = [
  "Caregiver",
  "Nursing Assistant",
  "Registered Nurse",
  "Elderly Care Specialist",
  "Physiotherapist",
  "Post-Surgery Care Specialist",
  "Dementia & Memory Care",
  "Pediatric / Child Caregiver",
] as const;

export const CAREGIVER_LANGUAGE_OPTIONS = [
  "English",
  "Bulgarian",
  "German",
  "French",
  "Spanish",
  "Italian",
  "Russian",
  "Turkish",
  "Arabic",
  "Urdu",
] as const;

export const PREFERRED_HOURS_OPTIONS = [
  "Morning (08:00 – 14:00)",
  "Afternoon (14:00 – 20:00)",
  "Evening / Night (20:00 – 08:00)",
  "Full Day (08:00 – 18:00)",
  "Flexible / On-Demand",
  "Weekends Only",
] as const;

const STRICT_EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
const E164_REGEX = /^\+[1-9]\d{6,14}$/;

export function validateEmail(email: unknown): { valid: boolean; normalized: string; error?: string } {
  if (typeof email !== "string" || !email.trim()) {
    return { valid: false, normalized: "", error: "Email address is required." };
  }
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 254 || !STRICT_EMAIL_REGEX.test(normalized)) {
    return { valid: false, normalized, error: "Please enter a valid email address (e.g. name@example.com)." };
  }
  return { valid: true, normalized };
}

export interface PasswordValidationResult {
  valid: boolean;
  rules: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
  };
  error?: string;
}

export function validatePasswordStrength(password: unknown): PasswordValidationResult {
  const value = typeof password === "string" ? password : "";
  const rules = {
    minLength: value.length >= 8,
    hasUpper: /[A-Z]/.test(value),
    hasLower: /[a-z]/.test(value),
    hasNumber: /\d/.test(value),
    hasSpecial: /[^A-Za-z0-9]/.test(value),
  };

  const valid =
    rules.minLength &&
    rules.hasUpper &&
    rules.hasLower &&
    rules.hasNumber &&
    rules.hasSpecial;

  let error: string | undefined;
  if (!valid) {
    error =
      "Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.";
  }

  return { valid, rules, error };
}

/**
 * Normalizes a dial code + local phone number (or already-prefixed E.164 phone) into strict E.164 format.
 */
export function normalizePhoneE164(
  rawPhone: string,
  defaultDialCode: string = "+359"
): { valid: boolean; e164: string; error?: string } {
  const trimmed = (rawPhone || "").trim();
  if (!trimmed) {
    return { valid: false, e164: "", error: "Mobile phone number is required." };
  }

  let candidate = "";
  if (trimmed.startsWith("+")) {
    candidate = "+" + trimmed.slice(1).replace(/\D/g, "");
  } else if (trimmed.startsWith("00")) {
    candidate = "+" + trimmed.slice(2).replace(/\D/g, "");
  } else {
    const cleanDial = "+" + defaultDialCode.replace(/\D/g, "");
    const localDigits = trimmed.replace(/\D/g, "").replace(/^0+/, "");
    candidate = `${cleanDial}${localDigits}`;
  }

  if (!E164_REGEX.test(candidate)) {
    return {
      valid: false,
      e164: candidate,
      error: "Please enter a valid international mobile phone number (e.g. +359881234567).",
    };
  }

  return { valid: true, e164: candidate };
}

export function isValidE164(phone: unknown): boolean {
  return typeof phone === "string" && E164_REGEX.test(phone.trim());
}

export function sanitizeCaregiverOnboardingFields(input: {
  jobTitle?: unknown;
  languagesSpoken?: unknown;
  serviceLocation?: unknown;
  preferredWorkingHours?: unknown;
}) {
  const jobTitle =
    typeof input.jobTitle === "string" && input.jobTitle.trim()
      ? input.jobTitle.trim().slice(0, 80)
      : "Caregiver";

  let languagesSpoken: string[] = [];
  if (Array.isArray(input.languagesSpoken)) {
    languagesSpoken = Array.from(
      new Set(
        input.languagesSpoken
          .map((l) => (typeof l === "string" ? l.trim() : ""))
          .filter(Boolean)
          .slice(0, 12)
      )
    );
  } else if (typeof input.languagesSpoken === "string") {
    languagesSpoken = Array.from(
      new Set(
        input.languagesSpoken
          .split(",")
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 12)
      )
    );
  }

  const serviceLocation =
    typeof input.serviceLocation === "string"
      ? input.serviceLocation.trim().slice(0, 160)
      : "";

  const preferredWorkingHours =
    typeof input.preferredWorkingHours === "string"
      ? input.preferredWorkingHours.trim().slice(0, 120)
      : "";

  return {
    job_title: jobTitle,
    languages_spoken: languagesSpoken,
    service_location: serviceLocation,
    preferred_working_hours: preferredWorkingHours,
  };
}

export interface VerificationDocumentsCheck {
  valid: boolean;
  hasIdDocument: boolean;
  hasSupportingDocument: boolean;
  missing: ("id" | "supporting")[];
  error?: string;
}

const ID_DOC_KEYWORDS = ["cnic", "identity", "national id", "passport", "id card"];
const SUPPORTING_DOC_KEYWORDS = [
  "nursing",
  "license",
  "certificate",
  "degree",
  "diploma",
  "background",
  "clearance",
  "cpr",
  "first aid",
  "supporting",
];

export function isIdDocumentType(rawType: string): boolean {
  const lower = (rawType || "").toLowerCase();
  return ID_DOC_KEYWORDS.some((kw) => lower.includes(kw));
}

export function isSupportingDocumentType(rawType: string): boolean {
  const lower = (rawType || "").toLowerCase();
  if (!lower || isIdDocumentType(lower)) return false;
  return SUPPORTING_DOC_KEYWORDS.some((kw) => lower.includes(kw)) || lower.trim().length > 0;
}

/**
 * Enforces strict AND verification rule:
 * Caregivers MUST provide both an ID Document AND at least 1 Supporting Document.
 */
export function validateVerificationDocuments(
  docs: Array<{ type?: string; document_type?: string }> | null | undefined
): VerificationDocumentsCheck {
  const list = Array.isArray(docs) ? docs : [];
  const hasIdDocument = list.some((d) => isIdDocumentType(d.type || d.document_type || ""));
  const hasSupportingDocument = list.some((d) =>
    isSupportingDocumentType(d.type || d.document_type || "")
  );

  const missing: ("id" | "supporting")[] = [];
  if (!hasIdDocument) missing.push("id");
  if (!hasSupportingDocument) missing.push("supporting");

  let error: string | undefined;
  if (!hasIdDocument && !hasSupportingDocument) {
    error =
      "Both a Government ID Card AND at least one Supporting Document (Nursing License, Care Certificate, or Degree/Diploma) are required before submitting.";
  } else if (!hasIdDocument) {
    error = "Government ID Card (CNIC / National ID) is required before submitting for verification.";
  } else if (!hasSupportingDocument) {
    error =
      "At least one Supporting Document (Nursing License, Care Certificate, or Degree/Diploma) is required alongside your ID Card.";
  }

  return {
    valid: hasIdDocument && hasSupportingDocument,
    hasIdDocument,
    hasSupportingDocument,
    missing,
    error,
  };
}
