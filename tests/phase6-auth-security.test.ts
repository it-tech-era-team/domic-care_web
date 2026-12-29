import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { validatePasswordStrength } from "../lib/validation.ts";

describe("Phase 6 Step 1: Strong Password Enforcement & Deleted Account Login Safety", () => {
  it("enforces strong password rules (8+ chars, upper, lower, number, special)", () => {
    assert.equal(validatePasswordStrength("123456").valid, false);
    assert.equal(validatePasswordStrength("abcdefgh").valid, false);
    assert.equal(validatePasswordStrength("Abcdefg1").valid, false);
    assert.equal(validatePasswordStrength("Abcdef1!").valid, true);
  });

  it("enforces validatePasswordStrength on backend reset-password and profile PATCH /api/auth/me", () => {
    const resetRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/auth/reset-password/route.ts"),
      "utf8"
    );
    const meRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/auth/me/route.ts"),
      "utf8"
    );

    assert.ok(resetRoute.includes("validatePasswordStrength(password)"));
    assert.ok(!resetRoute.includes("password.length < 6"));
    assert.ok(meRoute.includes("validatePasswordStrength(password)"));
  });

  it("enforces validatePasswordStrength on all web password reset & profile pages", () => {
    const files = [
      "app/forgot-password/page.tsx",
      "app/reset-password/page.tsx",
      "app/user/profile/page.tsx",
      "app/caregiver/profile/page.tsx",
      "app/admin/profile/page.tsx",
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      assert.ok(
        content.includes("validatePasswordStrength"),
        `${rel} must enforce validatePasswordStrength`
      );
      assert.ok(
        content.includes("PasswordStrengthRules"),
        `${rel} must render PasswordStrengthRules`
      );
    }
  });

  it("never leaks 'User is banned' on deleted web accounts in login or Google callback", () => {
    const loginRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/auth/login/route.ts"),
      "utf8"
    );
    const callbackRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/auth/callback/route.ts"),
      "utf8"
    );

    assert.ok(loginRoute.includes('.eq("is_deleted", false)'));
    assert.ok(loginRoute.includes("No account exists with this email address."));
    assert.ok(loginRoute.includes('.includes("banned")'));
    assert.ok(callbackRoute.includes('.includes("banned")'));
    assert.ok(callbackRoute.includes("No account exists with this email address."));
  });

  it("routes /get-started Google signup without explicit role to /choose-role instead of auto-creating family", () => {
    const getStartedPage = fs.readFileSync(
      path.join(process.cwd(), "app/get-started/page.tsx"),
      "utf8"
    );
    const googleRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/auth/google/route.ts"),
      "utf8"
    );
    const callbackRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/auth/callback/route.ts"),
      "utf8"
    );

    assert.ok(getStartedPage.includes('href="/api/auth/google?mode=signup"'));
    assert.ok(!getStartedPage.includes("mode=signup&role=${selectedRole}"));
    assert.ok(googleRoute.includes('rawRole === "caregiver" || rawRole === "user" ? rawRole : undefined'));
    assert.ok(callbackRoute.includes('if (isNewUser && (mode === "login" || !hasExplicitRole))'));
  });

  it("persists and returns profiles.address in PATCH /api/auth/me and verifyRequestSessionDetails", () => {
    const meRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/auth/me/route.ts"),
      "utf8"
    );
    const supabaseAuth = fs.readFileSync(
      path.join(process.cwd(), "lib/supabase-auth.ts"),
      "utf8"
    );

    assert.ok(meRoute.includes("updates.address ="));
    assert.ok(meRoute.includes('address: updatedProfile.address || ""'));
    assert.ok(supabaseAuth.includes("avatar_url, address"));
    assert.ok(supabaseAuth.includes('address: profile.address || ""'));
  });

  it("persists pending_role on abandoned /choose-role and releases deleted Google identities without banning", () => {
    const googleAuth = fs.readFileSync(path.join(process.cwd(), "lib/google-auth.ts"), "utf8");
    const callbackRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/auth/callback/route.ts"),
      "utf8"
    );
    const deleteRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/account/delete/route.ts"),
      "utf8"
    );
    const mobileGoogleRoute = fs.readFileSync(
      path.join(process.cwd(), "app/api/auth/google/mobile/route.ts"),
      "utf8"
    );

    assert.ok(googleAuth.includes("markPendingRoleSelection"));
    assert.ok(googleAuth.includes("isPendingRoleSelection"));
    assert.ok(callbackRoute.includes("await markPendingRoleSelection(data.user)"));
    assert.ok(deleteRoute.includes("release_deleted_auth_identities"));
    assert.ok(!deleteRoute.includes('ban_duration: "876000h"'));
    assert.ok(mobileGoogleRoute.includes("isPendingRoleSelection"));
    assert.ok(mobileGoogleRoute.includes('rawErr.includes("banned")'));
  });
});
