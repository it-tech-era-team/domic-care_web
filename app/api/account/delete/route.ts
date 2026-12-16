import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { verifyRequestSession } from "@/lib/supabase-auth";
import { apiSuccess, apiError } from "@/lib/api-response";
import {
  buildAnonymizedProfileUpdate,
  validateAccountDeletionPreconditions,
} from "@/lib/auth-security";

export async function POST(req: NextRequest) {
  try {
    const user = await verifyRequestSession(req);
    if (!user) {
      return apiError("UNAUTHORIZED", "You must be logged in to delete your account.", 401);
    }

    const body = await req.json().catch(() => ({}));
    const password = typeof body?.password === "string" ? body.password : "";
    const confirmation = typeof body?.confirmation === "string" ? body.confirmation : "";

    const supabaseServer = createServerSupabaseClient();

    // 1. Fetch profile, active/escrow bookings, and any historical bookings in parallel
    const [{ data: profile }, { data: activeBookings }, { data: anyBookings }] = await Promise.all([
      supabaseServer
        .from("profiles")
        .select("id, email, role, password_hash, is_deleted")
        .eq("id", user.id)
        .maybeSingle(),
      supabaseServer
        .from("bookings")
        .select("id, status")
        .or(`user_id.eq.${user.id},caregiver_id.eq.${user.id}`)
        .in("status", ["accepted", "awaiting_family_approval"])
        .limit(1),
      supabaseServer
        .from("bookings")
        .select("id")
        .or(`user_id.eq.${user.id},caregiver_id.eq.${user.id}`)
        .limit(1),
    ]);

    if (!profile || profile.is_deleted) {
      return apiError("NOT_FOUND", "Account not found or already deleted.", 404);
    }

    const hasPasswordAuth = Boolean(profile.password_hash);
    const guard = validateAccountDeletionPreconditions({
      role: profile.role || user.role,
      hasActiveBookings: Boolean(activeBookings && activeBookings.length > 0),
      hasPasswordAuth,
      passwordProvided: password,
      confirmationText: confirmation,
    });

    if (!guard.allowed) {
      return apiError(guard.code || "DELETE_BLOCKED", guard.message || "Cannot delete account.", guard.statusCode);
    }

    // 2. Verify password for email/password accounts
    if (hasPasswordAuth) {
      let passwordValid = false;
      if (profile.password_hash) {
        try {
          passwordValid = await bcrypt.compare(password, profile.password_hash);
        } catch {}
      }

      if (!passwordValid && profile.email) {
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (url && anonKey) {
          const anonClient = createClient(url, anonKey, { auth: { persistSession: false } });
          const { data: signInData } = await anonClient.auth.signInWithPassword({
            email: profile.email,
            password,
          });
          if (signInData?.user?.id === user.id) {
            passwordValid = true;
          }
        }
      }

      if (!passwordValid) {
        return apiError("INVALID_PASSWORD", "Incorrect password. Please try again.", 403);
      }
    }

    // 3. Soft-delete & anonymize profile (preserves ledger/booking audit integrity)
    const anonymized = buildAnonymizedProfileUpdate(user.id);
    const { error: updateErr } = await supabaseServer
      .from("profiles")
      .update(anonymized)
      .eq("id", user.id);

    if (updateErr) {
      console.error("[POST /api/account/delete] Profile anonymize error:", updateErr);
      return apiError("DELETE_FAILED", "Could not delete account right now. Please try again.", 500);
    }

    // 4. Hide caregiver listing from marketplace if caregiver
    if (profile.role === "caregiver") {
      await supabaseServer
        .from("caregiver_profiles")
        .update({
          approval_status: "rejected",
          address: "",
          city: "",
          bio: "",
          updated_at: new Date().toISOString(),
        })
        .eq("id", user.id);
    }

    // 5. Permanently revoke Supabase Auth access:
    //    - If the user has NO historical bookings, hard-delete the auth user cleanly so Google OAuth identities
    //      are completely removed (prevents "User is banned" on future Google Sign-In / Re-Signup).
    //    - If historical bookings exist, preserve the anonymized profile tombstone for ledger integrity and ban
    //      the auth tombstone (mobile Google auth handles self-deleted tombstones cleanly).
    const hasHistoricalBookings = Boolean(anyBookings && anyBookings.length > 0);
    try {
      if (!hasHistoricalBookings) {
        const { error: deleteAuthErr } = await supabaseServer.auth.admin.deleteUser(user.id);
        if (deleteAuthErr) {
          console.warn("[POST /api/account/delete] Hard auth delete fallback to tombstone:", deleteAuthErr);
          await supabaseServer.auth.admin.updateUserById(user.id, {
            email: anonymized.email,
            ban_duration: "876000h",
          });
        }
      } else {
        await supabaseServer.auth.admin.updateUserById(user.id, {
          email: anonymized.email,
          ban_duration: "876000h",
        });
      }
    } catch (authErr) {
      console.warn("[POST /api/account/delete] Supabase auth revoke warning:", authErr);
    }

    // 6. Clear auth cookies on response
    const response = apiSuccess({
      deleted: true,
      message: "Your account has been permanently deleted.",
    });

    const cookieNames = ["sb-access-token", "sb-refresh-token", "domiccare_token"];
    for (const name of cookieNames) {
      response.cookies.set(name, "", {
        httpOnly: true,
        path: "/",
        maxAge: 0,
      });
    }

    return response;
  } catch (err: any) {
    console.error("[POST /api/account/delete] Error:", err);
    return apiError("INTERNAL_ERROR", "An unexpected error occurred while deleting your account.", 500);
  }
}
