export const ALLOWED_MOBILITY_LEVELS = [
  "independent",
  "assisted",
  "wheelchair",
  "bedridden",
] as const;

export type MobilityLevel = (typeof ALLOWED_MOBILITY_LEVELS)[number];

export interface CareRecipientRecord {
  id: string;
  userId: string;
  fullName: string;
  relationship: string;
  age: number | null;
  mobilityLevel: MobilityLevel;
  medicalNotes: string;
  allergies: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  carePlan: string;
  isDefault: boolean;
  createdAt?: string;
}

export interface CareRecipientSnapshot {
  id?: string | null;
  fullName: string;
  relationship: string;
  age: number | null;
  mobilityLevel: MobilityLevel;
  medicalNotes: string;
  allergies: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  carePlan: string;
}

export function validateAndSanitizeCareRecipient(raw: any): {
  valid: boolean;
  error?: string;
  data?: Omit<CareRecipientRecord, "id" | "userId" | "createdAt">;
} {
  if (!raw || typeof raw !== "object") {
    return { valid: false, error: "Care recipient details are required." };
  }

  const fullName = typeof raw.fullName === "string" ? raw.fullName.trim() : "";
  if (fullName.length < 2 || fullName.length > 120) {
    return {
      valid: false,
      error: "Care recipient full name must be between 2 and 120 characters.",
    };
  }

  const relationship =
    typeof raw.relationship === "string" && raw.relationship.trim().length > 0
      ? raw.relationship.trim().slice(0, 60)
      : "Family Member";

  let age: number | null = null;
  if (raw.age !== undefined && raw.age !== null && String(raw.age).trim() !== "") {
    const parsedAge = Number.parseInt(String(raw.age), 10);
    if (!Number.isFinite(parsedAge) || parsedAge < 0 || parsedAge > 130) {
      return { valid: false, error: "Age must be a number between 0 and 130." };
    }
    age = parsedAge;
  }

  const rawMobility =
    typeof raw.mobilityLevel === "string"
      ? raw.mobilityLevel.trim().toLowerCase()
      : "independent";
  const mobilityLevel: MobilityLevel = (ALLOWED_MOBILITY_LEVELS as readonly string[]).includes(
    rawMobility
  )
    ? (rawMobility as MobilityLevel)
    : "independent";

  const medicalNotes =
    typeof raw.medicalNotes === "string" ? raw.medicalNotes.trim().slice(0, 1000) : "";
  const allergies =
    typeof raw.allergies === "string" ? raw.allergies.trim().slice(0, 500) : "";
  const emergencyContactName =
    typeof raw.emergencyContactName === "string"
      ? raw.emergencyContactName.trim().slice(0, 120)
      : "";
  const emergencyContactPhone =
    typeof raw.emergencyContactPhone === "string"
      ? raw.emergencyContactPhone.trim().slice(0, 40)
      : "";
  const carePlan =
    typeof raw.carePlan === "string" ? raw.carePlan.trim().slice(0, 1500) : "";
  const isDefault = Boolean(raw.isDefault);

  return {
    valid: true,
    data: {
      fullName,
      relationship,
      age,
      mobilityLevel,
      medicalNotes,
      allergies,
      emergencyContactName,
      emergencyContactPhone,
      carePlan,
      isDefault,
    },
  };
}

export function formatCareRecipientRow(row: any): CareRecipientRecord {
  const rawMobility = String(row.mobility_level || "independent").toLowerCase();
  const mobilityLevel: MobilityLevel = (ALLOWED_MOBILITY_LEVELS as readonly string[]).includes(
    rawMobility
  )
    ? (rawMobility as MobilityLevel)
    : "independent";

  return {
    id: row.id,
    userId: row.user_id,
    fullName: row.full_name || "",
    relationship: row.relationship || "Family Member",
    age: typeof row.age === "number" ? row.age : null,
    mobilityLevel,
    medicalNotes: row.medical_notes || "",
    allergies: row.allergies || "",
    emergencyContactName: row.emergency_contact_name || "",
    emergencyContactPhone: row.emergency_contact_phone || "",
    carePlan: row.care_plan || "",
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
  };
}

export function buildCareRecipientSnapshot(
  recipient: Partial<CareRecipientRecord> & { fullName: string }
): CareRecipientSnapshot {
  return {
    id: recipient.id ?? null,
    fullName: recipient.fullName,
    relationship: recipient.relationship || "Family Member",
    age: typeof recipient.age === "number" ? recipient.age : null,
    mobilityLevel: recipient.mobilityLevel || "independent",
    medicalNotes: recipient.medicalNotes || "",
    allergies: recipient.allergies || "",
    emergencyContactName: recipient.emergencyContactName || "",
    emergencyContactPhone: recipient.emergencyContactPhone || "",
    carePlan: recipient.carePlan || "",
  };
}
