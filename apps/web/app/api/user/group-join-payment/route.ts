import { createHmac, timingSafeEqual } from "node:crypto";
import { participantIdentifiersMatch } from "@trapit/testing";
import { NextResponse } from "next/server";

import { getPayoutAccountForUser, isPayoutAccountVerifiedAndReady } from "../../../../lib/payout-store";
import {
  getGroupPaymentMonthKeys,
  getPaidGroupForJoin,
  joinPaidGroupAfterPayment,
} from "../../../../lib/testing-store";
import { getUserActor } from "../../../../lib/user-api";

type JoinPaymentBody = {
  action?: "create-order" | "verify";
  commitmentAccepted?: boolean;
  groupId?: string;
  months?: number;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
};

const MAX_MONTHS = 12;

function clampMonths(value: unknown) {
  const parsed = Math.floor(Number(value));

  return Number.isFinite(parsed) ? Math.min(MAX_MONTHS, Math.max(1, parsed)) : 1;
}

export async function POST(request: Request) {
  const actor = await getUserActor(request);

  if (!actor) {
    return NextResponse.json({ error: "Sign in to join this group." }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as JoinPaymentBody;
  const groupId = body.groupId?.trim() ?? "";

  if (!groupId) {
    return NextResponse.json({ error: "Group id is required." }, { status: 400 });
  }

  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID?.trim() || "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || "";

  if (!keyId || !keySecret) {
    return NextResponse.json({ error: "Razorpay payment gateway is not configured yet." }, { status: 503 });
  }

  try {
    const group = await getPaidGroupForJoin(groupId, actor.identifier);
    const months = clampMonths(body.months);
    const monthKeys = getGroupPaymentMonthKeys(months);

    if (body.action === "create-order") {
      if (body.commitmentAccepted !== true) {
        return NextResponse.json({ error: "Read the group creator's note and tick the box before paying." }, { status: 400 });
      }

      const creatorPayoutAccount = group.ownerIdentifier
        ? await getPayoutAccountForUser({ userIdentifier: group.ownerIdentifier })
        : null;

      if (
        !creatorPayoutAccount
        || !isPayoutAccountVerifiedAndReady(creatorPayoutAccount)
        || (group.linkedPayoutAccountId && group.linkedPayoutAccountId !== creatorPayoutAccount.linkedAccountId)
      ) {
        return NextResponse.json(
          { error: "Payments are not active for this group until the creator's bank details are verified and linked." },
          { status: 400 },
        );
      }

      const amountInr = Math.round((group.monthlyPaymentAmountInr ?? 0) * months);
      const amountPaise = amountInr * 100;
      const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
      const baseOrderBody: Record<string, unknown> = {
        amount: amountPaise,
        currency: "INR",
        notes: {
          groupId: group.id,
          groupName: group.name,
          linkedAccountId: creatorPayoutAccount.linkedAccountId,
          memberIdentifier: actor.identifier,
          monthKeys: monthKeys.join(","),
          ownerIdentifier: group.ownerIdentifier ?? "",
          purpose: "group-join",
        },
        receipt: `join_${group.id.slice(-8)}_${Date.now()}`.slice(0, 40),
      };
      const createOrder = (payload: Record<string, unknown>) => fetch("https://api.razorpay.com/v1/orders", {
        body: JSON.stringify(payload),
        headers: { Authorization: `Basic ${authHeader}`, "Content-Type": "application/json" },
        method: "POST",
      });
      let orderResponse = await createOrder({
        ...baseOrderBody,
        transfers: [{
          account: creatorPayoutAccount.linkedAccountId,
          amount: amountPaise,
          currency: "INR",
          on_hold: 0,
        }],
      });

      // Some test keys do not support Route transfers on order creation.
      if (!orderResponse.ok) {
        orderResponse = await createOrder(baseOrderBody);
      }

      const orderPayload = (await orderResponse.json().catch(() => ({}))) as {
        amount?: number;
        currency?: string;
        error?: { description?: string };
        id?: string;
      };

      if (!orderResponse.ok || !orderPayload.id) {
        return NextResponse.json(
          { error: orderPayload.error?.description || "Unable to initialize Razorpay payment order." },
          { status: 502 },
        );
      }

      return NextResponse.json({
        amount: orderPayload.amount ?? amountPaise,
        amountInr,
        currency: orderPayload.currency ?? "INR",
        groupName: group.name,
        keyId,
        monthKeys,
        orderId: orderPayload.id,
      });
    }

    if (body.action === "verify") {
      const orderId = body.razorpayOrderId?.trim() ?? "";
      const paymentId = body.razorpayPaymentId?.trim() ?? "";
      const signature = body.razorpaySignature?.trim() ?? "";

      if (!orderId || !paymentId || !signature) {
        return NextResponse.json({ error: "Complete payment verification details are required." }, { status: 400 });
      }

      const expected = Buffer.from(createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex"), "utf8");
      const actual = Buffer.from(signature, "utf8");

      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        return NextResponse.json({ error: "Payment signature verification failed." }, { status: 400 });
      }

      // The paid months come from the Razorpay order itself so a client cannot claim more than it paid for.
      const orderLookup = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`, {
        headers: { Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}` },
      });
      const orderDetails = (await orderLookup.json().catch(() => ({}))) as {
        notes?: { groupId?: string; memberIdentifier?: string; monthKeys?: string };
      };
      const paidMonthKeys = (orderDetails.notes?.monthKeys ?? "").split(",").filter((key) => /^\d{4}-\d{2}$/.test(key));

      if (!orderLookup.ok || orderDetails.notes?.groupId !== group.id || !orderDetails.notes?.memberIdentifier || !participantIdentifiersMatch(orderDetails.notes.memberIdentifier, actor.identifier) || !paidMonthKeys.length) {
        return NextResponse.json({ error: "This payment does not belong to this group." }, { status: 400 });
      }

      await joinPaidGroupAfterPayment({
        commitmentText: group.paymentCommitment?.trim() || null,
        groupId: group.id,
        memberIdentifier: actor.identifier,
        memberLabel: actor.displayName?.trim() || actor.identifier,
        monthKeys: paidMonthKeys,
        orderId,
        paymentId,
      });

      return NextResponse.json({ joined: true });
    }

    return NextResponse.json({ error: "Unsupported payment action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to process the group payment." },
      { status: 400 },
    );
  }
}
