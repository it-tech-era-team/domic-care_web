import { NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import { sendCaregiverApplicationPendingEmail } from "@/lib/email";
import { validateVerificationDocuments } from "@/lib/validation";

export async function POST(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user || user.role !== "caregiver") {
      return apiError("UNAUTHORIZED", "Only registered caregivers can submit applications.", 401);
    }

    const supabase = createServerSupabaseClient();

    // 1. Fetch current caregiver profile details
    const { data: profile, error: fetchError } = await supabase
      .from("caregiver_profiles")
      .select("approval_status, bio")
      .eq("id", user.id)
      .maybeSingle();

    if (fetchError) {
      return apiError("DATABASE_ERROR", "Failed to retrieve caregiver profile.", 500, fetchError);
    }

    // 2. Enforce minimum bio length requirement (Issue #12)
    const bioText = (profile?.bio || "").trim();
    if (bioText.length < 30) {
      return apiError(
        "BIO_TOO_SHORT",
        "A bio of at least 30 characters describing your experience and qualifications is required before submitting.",
        400
      );
    }

    // 3. Check uploaded documents (Strict AND rule: ID Card AND >= 1 Supporting Document)
    const { data: uploadedDocs } = await supabase
      .from("caregiver_documents")
      .select("id, document_type, status")
      .eq("caregiver_id", user.id);

    const docCheck = validateVerificationDocuments(uploadedDocs || []);
    if (!docCheck.valid) {
      return apiError(
        "VERIFICATION_DOCS_INCOMPLETE",
        docCheck.error ||
          "Both a Government ID Card AND at least one Supporting Document are required before submitting for verification.",
        400
      );
    }

    // 4. If already approved, preserve approval_status = "approved" while logging new optional document submissions
    if (profile?.approval_status === "approved") {
      const hasPendingDocs = (uploadedDocs || []).some((d: any) => d.status === "pending");
      if (hasPendingDocs) {
        await supabase.from("notifications").insert({
          user_id: user.id,
          title: "Additional Documents Submitted",
          message: "Your additional verification credentials have been submitted for admin review. Your profile remains active.",
          type: "approval_update",
          is_read: false,
        });
        const { data: admins } = await supabase
          .from("profiles")
          .select("id")
          .eq("role", "admin")
          .eq("is_deleted", false);
        if (admins && admins.length > 0) {
          await supabase.from("notifications").insert(
            admins.map((a) => ({
              user_id: a.id,
              title: "New Caregiver Credentials Submitted",
              message: `${user.fullName || "A caregiver"} uploaded new verification documents for review.`,
              type: "approval_update",
              is_read: false,
            }))
          );
        }
        if (user.email) {
          try {
            await sendCaregiverApplicationPendingEmail({
              to: user.email,
              fullName: user.fullName || "Caregiver",
            });
          } catch (emailErr) {
            console.error("[POST /api/caregivers/application] Additional docs email error:", emailErr);
          }
        }
      }

      return apiSuccess({
        status: "approved",
        message: hasPendingDocs
          ? "Additional credentials submitted for review while your approved profile stays live."
          : "Your caregiver application is already approved.",
      });
    }

    if (profile?.approval_status === "pending") {
      const { data: existingSubmissionNotif } = await supabase
        .from("notifications")
        .select("id")
        .eq("user_id", user.id)
        .eq("type", "approval_update")
        .eq("title", "Application Submitted")
        .limit(1)
        .maybeSingle();

      if (existingSubmissionNotif) {
        return apiSuccess({
          status: "pending",
          message: "Your application is currently under review by our administration team.",
        });
      }
    }

    // 4. Update status to pending
    const { error: updateError } = await supabase
      .from("caregiver_profiles")
      .update({
        approval_status: "pending",
        updated_at: new Date().toISOString(),
      })
      .eq("id", user.id);

    if (updateError) {
      return apiError("UPDATE_FAILED", "Failed to submit application.", 500, updateError);
    }

    // 5. Create notification for the caregiver and admins
    await supabase.from("notifications").insert({
      user_id: user.id,
      title: "Application Submitted",
      message: "Your caregiver application details have been submitted for verification.",
      type: "approval_update",
      is_read: false,
    });
    const { data: admins } = await supabase
      .from("profiles")
      .select("id")
      .eq("role", "admin")
      .eq("is_deleted", false);
    if (admins && admins.length > 0) {
      await supabase.from("notifications").insert(
        admins.map((a) => ({
          user_id: a.id,
          title: "New Caregiver Application",
          message: `${user.fullName || "A caregiver"} submitted an application for verification review.`,
          type: "approval_update",
          is_read: false,
        }))
      );
    }

    // 6. Send pending application review confirmation email to the provider
    if (user.email) {
      try {
        await sendCaregiverApplicationPendingEmail({
          to: user.email,
          fullName: user.fullName || "Caregiver",
        });
      } catch (emailErr) {
        console.error("[POST /api/caregivers/application] Pending email error:", emailErr);
      }
    }

    return apiSuccess({
      status: "pending",
      message: "Application submitted successfully for admin verification.",
    });
  } catch (err: any) {
    return apiError("INTERNAL_ERROR", "An unexpected error occurred while submitting application.", 500, err);
  }
}
