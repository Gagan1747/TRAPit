import { NextResponse } from "next/server";

import { getCognitoErrorMessage, resendCognitoConfirmationCode } from "../../../../lib/cognito";
import { otpCooldownResponse, releaseOtpSend, reserveOtpSend } from "../../../../lib/otp-cooldown";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      phoneNumber?: string;
    };
    const phoneNumber = body.phoneNumber?.trim();

    if (!phoneNumber) {
      return NextResponse.json(
        { error: "Phone number is required." },
        { status: 400 },
      );
    }

    const waitSeconds = reserveOtpSend(phoneNumber);
    if (waitSeconds) return otpCooldownResponse(waitSeconds);

    const result = await resendCognitoConfirmationCode(phoneNumber).catch((error: unknown) => {
      releaseOtpSend(phoneNumber);
      throw error;
    });

    return NextResponse.json({
      deliveryDestination: result.CodeDeliveryDetails?.Destination ?? null,
      resent: true,
    });
  } catch (error) {
    return NextResponse.json(
      { error: getCognitoErrorMessage(error) },
      { status: 400 },
    );
  }
}