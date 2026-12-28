import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { requireAuth } from "@/lib/auth-guard";
import { apiError } from "@/lib/api-response";
import {
  formatCareRecipientRow,
  validateAndSanitizeCareRecipient,
} from "@/lib/care-recipient";

export async function GET(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuth(req, ["user", "admin"]);
    if (errorResponse) return errorResponse;

    const supabase = createServerSupabaseClient();
    const { data, error } = await supabase
      .from("care_recipients")
      .select("*")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      return apiError("DATABASE_ERROR", "Failed to load care recipient profiles.", 500, error);
    }

    const recipients = (data || []).map(formatCareRecipientRow);
    return NextResponse.json({
      success: true,
      recipients,
      data: { recipients },
    });
  } catch (err: any) {
    return apiError("INTERNAL_ERROR", "Unable to fetch care recipients.", 500, err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuth(req, ["user"]);
    if (errorResponse) return errorResponse;

    const body = await req.json().catch(() => ({}));
    const checked = validateAndSanitizeCareRecipient(body);
    if (!checked.valid || !checked.data) {
      return apiError("VALIDATION_ERROR", checked.error || "Invalid care recipient data.", 400);
    }

    const supabase = createServerSupabaseClient();
    const d = checked.data;

    // If user has no existing recipients, make the first one default automatically
    const { count } = await supabase
      .from("care_recipients")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id);

    const makeDefault = d.isDefault || (count ?? 0) === 0;
    if (makeDefault) {
      await supabase
        .from("care_recipients")
        .update({ is_default: false })
        .eq("user_id", user.id);
    }

    const { data: inserted, error } = await supabase
      .from("care_recipients")
      .insert({
        user_id: user.id,
        full_name: d.fullName,
        relationship: d.relationship,
        age: d.age,
        mobility_level: d.mobilityLevel,
        medical_notes: d.medicalNotes,
        allergies: d.allergies,
        emergency_contact_name: d.emergencyContactName,
        emergency_contact_phone: d.emergencyContactPhone,
        care_plan: d.carePlan,
        is_default: makeDefault,
      })
      .select()
      .single();

    if (error || !inserted) {
      return apiError("INSERT_FAILED", "Could not save care recipient profile.", 400, error);
    }

    const recipient = formatCareRecipientRow(inserted);
    return NextResponse.json({
      success: true,
      recipient,
      data: { recipient },
    });
  } catch (err: any) {
    return apiError("INTERNAL_ERROR", "Unable to create care recipient profile.", 500, err);
  }
}
