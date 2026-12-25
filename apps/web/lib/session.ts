import "server-only";

import {
  defaultNormalUserCategory,
  getDashboardPath,
  getSessionIdentifier,
  type AuthSession,
  type UserRole,
} from "@trapit/auth";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { getSafeAuthReturnPath } from "./auth-return-path";
import { getWebAuthSetupMessage, isWebAuthConfigured } from "./auth-config";
import { verifyWebTokens, type CognitoTokens } from "./cognito";
import { SESSION_USER_HEADER } from "./session-sync";
import { getSignInActivity, recordSignInActivity } from "./sign-in-activity-store";
import { resolveAssignedCategoryForSession } from "./user-category-store";

const COOKIE_NAMES = {
  accessToken: "trapit-access-token",
  idToken: "trapit-id-token",
  refreshToken: "trapit-refresh-token",
} as const;

function getCookieDomain() {
  if (process.env.NODE_ENV !== "production") {
    return undefined;
  }

  const configuredDomain = process.env.TRAPIT_COOKIE_DOMAIN?.trim();

  if (!configuredDomain) {
    return undefined;
  }

  return configuredDomain
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .replace(/^\./, "");
}

function getSessionActorKey(session: AuthSession) {
  if (session.sub) {
    return `sub:${session.sub}`;
  }

  const identifier = getSessionIdentifier(session) ?? session.phoneNumber ?? session.email;

  if (!identifier) {
    return null;
  }

  return `role:${session.role}:identifier:${identifier.trim().toLowerCase()}`;
}

function getCookieOptions(maxAge?: number) {
  const domain = getCookieDomain();

  return {
    ...(domain ? { domain } : {}),
    httpOnly: true,
    maxAge,
    path: "/",
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
  };
}

export async function createWebSession(tokens: CognitoTokens) {
  const cookieStore = cookies();

  cookieStore.set(
    COOKIE_NAMES.idToken,
    tokens.idToken,
    getCookieOptions(tokens.expiresIn),
  );
  cookieStore.set(
    COOKIE_NAMES.accessToken,
    tokens.accessToken,
    getCookieOptions(tokens.expiresIn),
  );

  if (tokens.refreshToken) {
    cookieStore.set(
      COOKIE_NAMES.refreshToken,
      tokens.refreshToken,
      getCookieOptions(60 * 60 * 24 * 30),
    );
  }
}

export async function destroyWebSession() {
  const cookieStore = cookies();

  cookieStore.set(COOKIE_NAMES.idToken, "", getCookieOptions(0));
  cookieStore.set(COOKIE_NAMES.accessToken, "", getCookieOptions(0));
  cookieStore.set(COOKIE_NAMES.refreshToken, "", getCookieOptions(0));
}

export async function recordWebSignIn(session: AuthSession) {
  const actorKey = getSessionActorKey(session);

  if (!actorKey) {
    return {
      actorKey: "",
      currentSignInAt: new Date().toISOString(),
      previousSignInAt: null,
    };
  }

  return recordSignInActivity(actorKey);
}

export async function getPreviousWebSignIn(session: AuthSession) {
  const actorKey = getSessionActorKey(session);

  if (!actorKey) {
    return null;
  }

  const activity = await getSignInActivity(actorKey);

  return activity?.previousSignInAt ?? null;
}

function getBearerToken(request: Request | null | undefined) {
  const authorizationHeader = request?.headers.get("authorization")?.trim() ?? "";

  if (!authorizationHeader.toLowerCase().startsWith("bearer ")) {
    return null;
  }

  return authorizationHeader.slice(7).trim() || null;
}

export async function getWebSession(request?: Request): Promise<AuthSession | null> {
  if (!isWebAuthConfigured()) {
    return {
      displayIdentifier: null,
      displayName: null,
      email: null,
      expiresAt: null,
      phoneNumber: null,
      role: "user",
      sub: null,
      userCategory: defaultNormalUserCategory,
    };
  }

  const idToken = getBearerToken(request) ?? cookies().get(COOKIE_NAMES.idToken)?.value;
  const accessToken = request?.headers.get("x-trapit-access-token")?.trim() || cookies().get(COOKIE_NAMES.accessToken)?.value;

  if (!idToken) {
    return null;
  }

  // A tab rendered for one account must not act for another that has since signed in on this browser.
  const expectedUser = (request?.headers ?? headers()).get(SESSION_USER_HEADER);

  try {
    const session = await verifyWebTokens({ accessToken, idToken });

    if (expectedUser && session.sub !== expectedUser) {
      return null;
    }

    return {
      ...session,
      userCategory: await resolveAssignedCategoryForSession(session),
    };
  } catch {
    return null;
  }
}

export async function requireWebSession(role: UserRole | UserRole[]) {
  const allowedRoles = Array.isArray(role) ? role : [role];

  if (!isWebAuthConfigured()) {
    return {
      displayIdentifier: getWebAuthSetupMessage(),
      displayName: null,
      email: getWebAuthSetupMessage(),
      expiresAt: null,
      phoneNumber: null,
      role: allowedRoles[0],
      sub: null,
      userCategory: allowedRoles[0] === "user" ? defaultNormalUserCategory : null,
    };
  }

  const session = await getWebSession();

  if (!session) {
    const returnPath = getSafeAuthReturnPath(headers().get("x-trapit-path"));
    redirect(`/sign-in?error=session${returnPath ? `&redirect=${encodeURIComponent(returnPath)}` : ""}`);
  }

  if (!allowedRoles.includes(session.role)) {
    redirect(getDashboardPath(session.role));
  }

  return session;
}