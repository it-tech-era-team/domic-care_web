import { NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { requireAuth } from "@/lib/auth-guard";
import { apiError } from "@/lib/api-response";
import {
  formatCareRecipientRow,
  validateAndSanitizeCareRecipient,
} from "@/lib/care-recipient";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user, errorResponse } = await requireAuth(req, ["user"]);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const checked = validateAndSanitizeCareRecipient(body);
    if (!checked.valid || !checked.data) {
      return apiError("VALIDATION_ERROR", checked.error || "Invalid care recipient data.", 400);
    }

    const supabase = createServerSupabaseClient();
    const { data: existing } = await supabase
      .from("care_recipients")
      .select("id, user_id")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!existing) {
      return apiError("NOT_FOUND", "Care recipient profile not found.", 404);
    }

    const d = checked.data;
    if (d.isDefault) {
      await supabase
        .from("care_recipients")
        .update({ is_default: false })
        .eq("user_id", user.id)
        .neq("id", id);
    }

    const { data: updated, error } = await supabase
      .from("care_recipients")
      .update({
        full_name: d.fullName,
        relationship: d.relationship,
        age: d.age,
        mobility_level: d.mobilityLevel,
        medical_notes: d.medicalNotes,
        allergies: d.allergies,
        emergency_contact_name: d.emergencyContactName,
        emergency_contact_phone: d.emergencyContactPhone,
        care_plan: d.carePlan,
        is_default: d.isDefault,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("user_id", user.id)
      .select()
      .single();

    if (error || !updated) {
      return apiError("UPDATE_FAILED", "Could not update care recipient profile.", 400, error);
    }

    const recipient = formatCareRecipientRow(updated);
    return NextResponse.json({
      success: true,
      recipient,
      data: { recipient },
    });
  } catch (err: any) {
    return apiError("INTERNAL_ERROR", "Unable to update care recipient profile.", 500, err);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { user, errorResponse } = await requireAuth(req, ["user"]);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const supabase = createServerSupabaseClient();

    const { error } = await supabase
      .from("care_recipients")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    if (error) {
      return apiError("DELETE_FAILED", "Could not remove care recipient profile.", 400, error);
    }

    return NextResponse.json({ success: true, deleted: true });
  } catch (err: any) {
    return apiError("INTERNAL_ERROR", "Unable to delete care recipient profile.", 500, err);
  }
}
