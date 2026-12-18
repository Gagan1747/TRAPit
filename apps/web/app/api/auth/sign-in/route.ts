import { getDashboardPath, getSessionDisplayName, getSessionIdentifier } from "@trapit/auth";
import { NextResponse } from "next/server";

import { reconcileUnregisteredApportionRecordsForUser } from "../../../../lib/apportion-store";
import { getCognitoErrorMessage, signInWithCognito, verifyWebTokens } from "../../../../lib/cognito";
import { removeOwnedWebPushSubscription } from "../../../../lib/notification-store";
import { createWebSession, destroyWebSession, getWebSession, recordWebSignIn } from "../../../../lib/session";
import { hasAcceptedCurrentTerms, recordTermsConsentForSession } from "../../../../lib/terms-consent-store";
import { resolveAssignedCategoryForSession } from "../../../../lib/user-category-store";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      phoneNumber?: string;
      password?: string;
      acceptedTerms?: boolean;
      pushEndpoint?: string;
    };
    const phoneNumber = body.phoneNumber?.trim();
    const password = body.password?.trim();

    if (!phoneNumber || !password) {
      return NextResponse.json(
        { error: "Phone number and password are required." },
        { status: 400 },
      );
    }

    const tokens = await signInWithCognito(phoneNumber, password);
    const session = await verifyWebTokens(tokens);
    const resolvedSession = {
      ...session,
      userCategory: session.role === "user"
        ? await resolveAssignedCategoryForSession(session)
        : null,
    };

    if (!body.acceptedTerms && !await hasAcceptedCurrentTerms(resolvedSession)) {
      return NextResponse.json(
        {
          error: "Review and accept the TRAPit.in Terms of Service to continue.",
          requiresTermsConsent: true,
        },
        { status: 428 },
      );
    }

    const existingSession = await getWebSession();
    const switchedAccount = Boolean(
      existingSession &&
      ((existingSession.sub && session.sub && existingSession.sub !== session.sub) ||
        (!existingSession.sub && !session.sub && existingSession.phoneNumber !== session.phoneNumber)),
    );

    if (switchedAccount) {
      // Sign the previous account out of this device before the new account takes over.
      const pushEndpoint = body.pushEndpoint?.trim();
      if (pushEndpoint && existingSession?.sub) {
        await removeOwnedWebPushSubscription(pushEndpoint, existingSession.sub).catch(() => undefined);
      }
      await destroyWebSession();
    }

    await createWebSession(tokens);
    await recordTermsConsentForSession(resolvedSession);
    const signInActivity = await recordWebSignIn(resolvedSession);
    await reconcileUnregisteredApportionRecordsForUser({
      identifier: getSessionIdentifier(resolvedSession) ?? resolvedSession.phoneNumber,
      registeredName: getSessionDisplayName(resolvedSession),
    }).catch(() => undefined);

    return NextResponse.json({
      previousSignInAt: signInActivity.previousSignInAt,
      redirectTo: getDashboardPath(resolvedSession.role),
      session: resolvedSession,
      switchedAccount,
    });
  } catch (error) {
    return NextResponse.json(
      { error: getCognitoErrorMessage(error) },
      { status: 400 },
    );
  }
}