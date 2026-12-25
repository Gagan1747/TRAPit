import { describe, expect, it, vi } from "vitest";

import { resolveInitialDashboardTab } from "../../../apps/web/lib/link-destination";
import { releaseOtpSend, reserveOtpSend } from "../../../apps/web/lib/otp-cooldown";
import { getWebSession } from "../../../apps/web/lib/session";
import { SESSION_USER_HEADER } from "../../../apps/web/lib/session-sync";

vi.mock("server-only", () => ({}));
vi.mock("../../../apps/web/node_modules/next/headers", () => ({
  cookies: () => ({ get: () => ({ value: "token-of-second-user" }) }),
  headers: () => new Headers(),
}));
vi.mock("../../../apps/web/node_modules/next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("../../../apps/web/lib/auth-config", () => ({ getWebAuthSetupMessage: () => "", isWebAuthConfigured: () => true }));
vi.mock("../../../apps/web/lib/cognito", () => ({ verifyWebTokens: async () => ({ role: "user", sub: "second-user" }) }));
vi.mock("../../../apps/web/lib/sign-in-activity-store", () => ({ getSignInActivity: vi.fn(), recordSignInActivity: vi.fn() }));
vi.mock("../../../apps/web/lib/user-category-store", () => ({ resolveAssignedCategoryForSession: async () => null }));

describe("stale account tabs", () => {
  const request = (user?: string) => new Request("http://localhost/api/user/dashboard", { headers: user ? { [SESSION_USER_HEADER]: user } : {} });

  it("rejects requests from a tab rendered for an account that is no longer signed in", async () => {
    expect(await getWebSession(request("first-user"))).toBeNull();
    expect(await getWebSession(request("second-user"))).toMatchObject({ sub: "second-user" });
    expect(await getWebSession(request())).toMatchObject({ sub: "second-user" });
  });
});

describe("OTP cooldown", () => {
  it("blocks a repeat send to the same number for 30 seconds", () => {
    expect(reserveOtpSend("+919000000001", 1_000)).toBe(0);
    expect(reserveOtpSend("+91 90000 00001", 11_000)).toBe(20);
    expect(reserveOtpSend("+919000000002", 11_000)).toBe(0);
    expect(reserveOtpSend("+919000000001", 31_000)).toBe(0);
  });

  it("allows an immediate retry when nothing was sent", () => {
    expect(reserveOtpSend("+919000000003", 1_000)).toBe(0);
    releaseOtpSend("+919000000003");
    expect(reserveOtpSend("+919000000003", 1_001)).toBe(0);
  });
});

describe("landing tab", () => {
  it("opens Test by default and keeps appointment links on Apportion", () => {
    expect(resolveInitialDashboardTab(undefined)).toBe("test");
    expect(resolveInitialDashboardTab({ appointmentId: "a1" })).toBe("apportion");
    expect(resolveInitialDashboardTab({ open: "appointments" })).toBe("apportion");
    expect(resolveInitialDashboardTab({ tab: "poll", appointmentId: "a1" })).toBe("poll");
  });
});
