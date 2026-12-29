import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import {
  findExistingProfileByUserOrEmail,
  isBrandNewAuthUser,
  isPendingRoleSelection,
  cleanupOrphanAuthUserIfNew,
  ensureProfileForOAuthUser,
  verifyGoogleIdTokenInfo,
  findAuthUserByGoogleSub,
} from "@/lib/google-auth";

export async function POST(req: NextRequest) {
  try {
    const { idToken, role: preferredRole, mode } = await req.json().catch(() => ({}));

    if (!idToken || typeof idToken !== "string") {
      return NextResponse.json({ error: "Google idToken is required." }, { status: 400 });
    }

    const authMode = mode === "signup" ? "signup" : "login";
    const resolvedSignupRole = preferredRole === "caregiver" ? "caregiver" : "user";
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const supabase = createClient(url, key, {
      auth: { persistSession: false },
    });

    let { data, error } = await supabase.auth.signInWithIdToken({
      provider: "google",
      token: idToken,
    });

    // Handle previously self-deleted Google accounts that were tombstoned with ban_duration
    if (error && error.message.toLowerCase().includes("banned")) {
      const tokenInfo = await verifyGoogleIdTokenInfo(idToken);
      if (tokenInfo) {
        const bannedAuthUser = await findAuthUserByGoogleSub(tokenInfo.sub);
        if (bannedAuthUser) {
          const supabaseAdmin = createServerSupabaseClient();
          const { data: bannedProfile } = await supabaseAdmin
            .from("profiles")
            .select("id, is_deleted, account_status")
            .eq("id", bannedAuthUser.id)
            .maybeSingle();

          const isSelfDeleted =
            !bannedProfile ||
            bannedProfile.is_deleted === true ||
            bannedProfile.account_status === "deleted";

          if (isSelfDeleted) {
            if (authMode === "login") {
              return NextResponse.json(
                { error: "No account found with this email. Please sign up first." },
                { status: 404 }
              );
            }

            // Re-signup after self-deletion: unban & cleanly restore the auth user + fresh profile
            const freshAvatar =
              tokenInfo.picture ||
              `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(tokenInfo.name)}`;

            await supabaseAdmin.auth.admin.updateUserById(bannedAuthUser.id, {
              email: tokenInfo.email,
              email_confirm: true,
              ban_duration: "none",
              user_metadata: {
                full_name: tokenInfo.name,
                avatar_url: freshAvatar,
                role: resolvedSignupRole,
                role_confirmed: true,
              },
            });

            await supabaseAdmin.from("profiles").upsert(
              {
                id: bannedAuthUser.id,
                email: tokenInfo.email,
                full_name: tokenInfo.name,
                avatar_url: freshAvatar,
                role: resolvedSignupRole,
                phone: null,
                password_hash: null,
                is_deleted: false,
                account_status: "active",
                updated_at: new Date().toISOString(),
              },
              { onConflict: "id" }
            );

            if (resolvedSignupRole === "caregiver") {
              await supabaseAdmin.from("caregiver_profiles").upsert(
                {
                  id: bannedAuthUser.id,
                  bio: "Professional caregiver dedicated to providing high-quality compassionate care.",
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
            }

            const retry = await supabase.auth.signInWithIdToken({
              provider: "google",
              token: idToken,
            });
            data = retry.data;
            error = retry.error;

            if (!error && data?.session && data?.user) {
              return NextResponse.json({
                session: data.session,
                user: {
                  id: data.user.id,
                  email: tokenInfo.email,
                  fullName: tokenInfo.name,
                  role: resolvedSignupRole,
                  phone: "",
                  avatarUrl: freshAvatar,
                },
              });
            }
          } else {
            return NextResponse.json(
              { error: "Your account has been suspended. Please contact support." },
              { status: 403 }
            );
          }
        }
      }
    }

    if (error || !data?.session || !data?.user) {
      const rawErr = (error?.message || "").toLowerCase();
      if (rawErr.includes("banned")) {
        return NextResponse.json(
          {
            error:
              authMode === "login"
                ? "No account found with this email. Please sign up first."
                : "Could not complete Google sign-up for this previously deleted account. Please try again.",
          },
          { status: authMode === "login" ? 404 : 400 }
        );
      }
      return NextResponse.json(
        { error: error?.message || "Failed to authenticate Google token with Supabase." },
        { status: 401 }
      );
    }

    const existing = await findExistingProfileByUserOrEmail(data.user.id, data.user.email);
    const isDeletedProfile = existing?.is_deleted === true || existing?.account_status === "deleted";
    // Note: Supabase's on_auth_user_created DB trigger inserts a public.profiles row immediately on first OAuth sign-in,
    // so we must check isBrandNewAuthUser / isPendingRoleSelection to distinguish incomplete signups from active accounts.
    const isNewUser =
      !existing ||
      isDeletedProfile ||
      isBrandNewAuthUser(data.user) ||
      isPendingRoleSelection(data.user, existing);

    if (authMode === "login" && isNewUser) {
      if (!isDeletedProfile) {
        await cleanupOrphanAuthUserIfNew(data.user);
      }
      return NextResponse.json(
        { error: "No account found with this email. Please sign up first." },
        { status: 404 }
      );
    }

    if (authMode === "signup" && !isNewUser) {
      return NextResponse.json(
        { error: "An account with this email already exists. Please log in instead." },
        { status: 409 }
      );
    }

    const profileInfo = isNewUser
      ? await ensureProfileForOAuthUser(data.user, resolvedSignupRole, undefined, true)
      : {
          role: existing!.role,
          fullName: existing!.full_name,
          avatarUrl: existing!.avatar_url,
        };

    return NextResponse.json({
      session: data.session,
      user: {
        id: data.user.id,
        email: data.user.email,
        fullName: profileInfo.fullName,
        role: profileInfo.role,
        phone: existing?.phone || "",
        avatarUrl: profileInfo.avatarUrl,
      },
    });
  } catch (err: any) {
    console.error("[POST /api/auth/google/mobile] Error:", err);
    return NextResponse.json({ error: "Internal server error during Google sign-in." }, { status: 500 });
  }
}
