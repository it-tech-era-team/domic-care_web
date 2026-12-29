import { NextRequest, NextResponse } from "next/server";
import { apiSuccess, apiError } from "@/lib/api-response";
import { createPkceSupabaseClient, applyPkceCookie, getPublicOrigin } from "@/lib/google-auth";

export async function GET(req: NextRequest) {
  try {
    const cookieJar: Record<string, string> = {};
    const supabase = createPkceSupabaseClient(req, cookieJar);

    const origin = getPublicOrigin(req);
    const mode = req.nextUrl.searchParams.get("mode") === "signup" ? "signup" : "login";
    const rawRole = req.nextUrl.searchParams.get("role");
    const role = rawRole === "caregiver" || rawRole === "user" ? rawRole : undefined;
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

    applyPkceCookie(response, cookieJar, role, req, mode);
    return response;
  } catch (err: any) {
    return apiError("INTERNAL_ERROR", "Error initiating Google authentication.", 500, err);
  }
}
