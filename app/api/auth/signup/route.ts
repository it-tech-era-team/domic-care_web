import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { sendWelcomeEmail } from "@/lib/email";
import {
  normalizePhoneE164,
  validateEmail,
  validatePasswordStrength,
} from "@/lib/validation";
import bcrypt from "bcryptjs";

export async function POST(req: NextRequest) {
  try {
    const { fullName, email, phone, password, role, countryDialCode } = await req
      .json()
      .catch(() => ({}));

    const cleanName = typeof fullName === "string" ? fullName.trim() : "";
    if (!cleanName || !role) {
      return apiError("VALIDATION_ERROR", "Full name and role are required.", 400);
    }

    // 1. Strict email validation
    const emailCheck = validateEmail(email);
    if (!emailCheck.valid) {
      return apiError("INVALID_EMAIL", emailCheck.error || "Invalid email address.", 400);
    }
    const cleanEmail = emailCheck.normalized;

    // 2. Strong password validation
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      return apiError("WEAK_PASSWORD", pwCheck.error || "Password is too weak.", 400);
    }

    // 3. International E.164 phone validation & normalization
    const phoneCheck = normalizePhoneE164(
      typeof phone === "string" ? phone : "",
      typeof countryDialCode === "string" ? countryDialCode : "+359"
    );
    if (!phoneCheck.valid) {
      return apiError(
        "INVALID_PHONE",
        phoneCheck.error || "Please provide a valid international mobile phone number.",
        400
      );
    }
    const normalizedPhone = phoneCheck.e164;

    const supabaseServer = createServerSupabaseClient();

    // 4. Case-insensitive duplicate email & duplicate phone checks
    const [{ data: existingEmail }, { data: existingPhone }] = await Promise.all([
      supabaseServer
        .from("profiles")
        .select("id")
        .ilike("email", cleanEmail)
        .neq("is_deleted", true)
        .maybeSingle(),
      supabaseServer
        .from("profiles")
        .select("id")
        .eq("phone", normalizedPhone)
        .neq("is_deleted", true)
        .maybeSingle(),
    ]);

    if (existingEmail) {
      return apiError(
        "USER_EXISTS",
        "An account with this email already exists. Please log in instead.",
        409
      );
    }

    if (existingPhone) {
      return apiError(
        "PHONE_EXISTS",
        "An account with this phone number already exists. Please log in or use a different number.",
        409
      );
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

    const supabase = createClient(url, key, {
      auth: { persistSession: false },
    });

    const origin = req.headers.get("origin") || process.env.NEXT_PUBLIC_APP_URL || "https://domiccare.com";
    const emailRedirectTo = `${origin}/login?confirmed=true`;
    const avatarUrl = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(cleanName)}`;

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        emailRedirectTo,
        data: {
          full_name: cleanName,
          role,
          phone: normalizedPhone,
          avatar_url: avatarUrl,
        },
      },
    });

    if (error || !data.user) {
      const msg = (error?.message || "").toLowerCase();
      if (msg.includes("already registered") || msg.includes("already exists") || msg.includes("duplicate")) {
        return apiError(
          "USER_EXISTS",
          "An account with this email already exists. Please log in instead.",
          409
        );
      }
      return apiError("AUTH_SIGNUP_FAILED", error?.message || "Signup failed. Please try again.", 400);
    }

    // Supabase returns empty identities array when email already exists in auth.users with confirm enabled
    if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return apiError(
        "USER_EXISTS",
        "An account with this email already exists. Please log in instead.",
        409
      );
    }

    // Hash password and store normalized fields in profiles table
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    await supabaseServer
      .from("profiles")
      .update({
        email: cleanEmail,
        phone: normalizedPhone,
        password_hash: passwordHash,
        full_name: cleanName,
        role,
        avatar_url: avatarUrl,
      })
      .eq("id", data.user.id);

    // If caregiver, insert default caregiver profile shell with Phase 2 onboarding defaults
    if (role === "caregiver") {
      const { error: caregiverError } = await supabaseServer
        .from("caregiver_profiles")
        .upsert(
          {
            id: data.user.id,
            bio: "Professional caregiver dedicated to providing high-quality compassionate care.",
            job_title: "Caregiver",
            languages_spoken: ["English"],
            service_location: "",
            preferred_working_hours: "Flexible / On-Demand",
            experience_years: 0,
            hourly_rate: 25.0,
            gender: "Other",
            date_of_birth: "1990-01-01",
            address: "",
            city: "",
            approval_status: "pending",
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" }
        );

      if (caregiverError) {
        console.error("[POST /api/auth/signup] Caregiver shell creation error:", caregiverError);
        return apiError(
          "CAREGIVER_SETUP_FAILED",
          "Account was created, but caregiver profile initialization failed. Please sign in and complete your profile.",
          500
        );
      }
    }

    // Trigger branded DomicCare Welcome Email
    try {
      await sendWelcomeEmail({
        to: cleanEmail,
        fullName: cleanName,
        roleTitle: role === "caregiver" ? "Caregiver" : "Family Member",
        loginUrl: `${origin}/login`,
      });
    } catch (emailErr) {
      console.error("[Signup] Welcome email send error:", emailErr);
    }

    return apiSuccess({
      user: {
        id: data.user.id,
        email: cleanEmail,
        phone: normalizedPhone,
        fullName: cleanName,
        role,
        requiresEmailConfirmation: !data.session,
      },
      message: data.session
        ? "Account created successfully."
        : "Account created. Please check your email to confirm your registration before signing in.",
    });
  } catch (err: any) {
    console.error("[POST /api/auth/signup] Error:", err);
    return apiError("INTERNAL_ERROR", "An unexpected error occurred during signup. Please try again.", 500);
  }
}
