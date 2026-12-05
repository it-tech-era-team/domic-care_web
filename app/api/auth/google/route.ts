import { NextRequest, NextResponse } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { createPkceSupabaseClient, applyPkceCookie } from "@/lib/google-auth";

export async function GET(req: NextRequest) {
  try {
    const cookieJar: Record<string, string> = {};
    const supabase = createPkceSupabaseClient(req, cookieJar);

    const origin = req.nextUrl.origin || process.env.NEXT_PUBLIC_APP_URL || "https://domiccare.com";
    const role = req.nextUrl.searchParams.get("role") === "caregiver" ? "caregiver" : "user";
    const redirectTo = `${origin}/api/auth/callback`;

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        queryParams: {
          prompt: "select_account",
        },
      },
    });

    if (error || !data.url) {
      return apiError("OAUTH_INIT_FAILED", error?.message || "Failed to initialize Google OAuth.", 400, error);
    }

    const wantsJson = req.headers.get("accept")?.includes("application/json");
    const response = wantsJson
      ? apiSuccess({ url: data.url })
      : NextResponse.redirect(data.url);

    applyPkceCookie(response, cookieJar, role);
    return response;
  } catch (err: any) {
    return apiError("INTERNAL_ERROR", "Error initiating Google authentication.", 500, err);
  }
}
