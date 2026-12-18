import { createHmac, timingSafeEqual } from "node:crypto";
import { estimateGroupPaymentSettlementAt } from "@trapit/testing";
import { NextResponse } from "next/server";

import { applyGroupPaymentSettlementUpdate, listProcessingGroupPaymentTransfers } from "../../../../lib/testing-store";
import { sendGroupPaymentProcessedWhatsAppNotification } from "../../../../lib/whatsapp";

async function notifySettlements(result: Awaited<ReturnType<typeof applyGroupPaymentSettlementUpdate>>) {
  await Promise.allSettled(
    result.newlySettled.map((notice) =>
      sendGroupPaymentProcessedWhatsAppNotification({
        amountInr: notice.amountInr,
        groupName: notice.groupName,
        participantName: notice.memberLabel,
        participantPhone: notice.memberIdentifier,
        transactionId: notice.transactionId,
      }),
    ),
  );
}

type RazorpayEvent = {
  event?: string;
  payload?: {
    payment?: { entity?: { created_at?: number; id?: string; order_id?: string } };
    transfer?: {
      entity?: {
        id?: string;
        on_hold_until?: number | null;
        processed_at?: number | null;
        recipient_settlement_id?: string | null;
        settlement_status?: string | null;
        source?: string;
      };
    };
  };
};

const MAX_RECONCILED_TRANSFERS = 25;

function toIso(seconds: number | null | undefined) {
  return typeof seconds === "number" && Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : null;
}

function isSignatureValid(rawBody: string, signature: string, secret: string) {
  const expected = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("hex"), "utf8");
  const actual = Buffer.from(signature, "utf8");

  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// A settlement.processed event does not say which transfers it covers, so check the pending ones directly.
async function reconcileProcessingTransfers() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID?.trim() || "";
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || "";

  if (!keyId || !keySecret) {
    return;
  }

  const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const pending = (await listProcessingGroupPaymentTransfers()).slice(0, MAX_RECONCILED_TRANSFERS);

  for (const transfer of pending) {
    try {
      const response = await fetch(`https://api.razorpay.com/v1/transfers/${encodeURIComponent(transfer.transferId)}`, {
        headers: { Authorization: `Basic ${authHeader}` },
      });

      if (!response.ok) {
        continue;
      }

      const details = (await response.json()) as { recipient_settlement_id?: string | null; settlement_status?: string | null };

      if (details.settlement_status === "settled" || details.recipient_settlement_id) {
        await notifySettlements(await applyGroupPaymentSettlementUpdate({
          orderId: transfer.orderId,
          paymentId: transfer.paymentId,
          settled: true,
          settlementId: details.recipient_settlement_id ?? null,
        }));
      }
    } catch {
      // The next settlement event retries this transfer.
    }
  }
}

export async function POST(request: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() ?? "";

  if (!secret) {
    return NextResponse.json({ error: "Webhook secret is not configured." }, { status: 503 });
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature") ?? "";

  if (!signature || !isSignatureValid(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let event: RazorpayEvent;

  try {
    event = JSON.parse(rawBody) as RazorpayEvent;
  } catch {
    return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
  }

  try {
    if (event.event === "payment.captured") {
      const payment = event.payload?.payment?.entity;

      if (payment?.order_id) {
        const capturedAt = toIso(payment.created_at) ?? new Date().toISOString();

        await applyGroupPaymentSettlementUpdate({
          estimatedSettlementAt: estimateGroupPaymentSettlementAt(capturedAt),
          orderId: payment.order_id,
          paymentId: payment.id ?? null,
        });
      }
    } else if (event.event === "transfer.processed") {
      const transfer = event.payload?.transfer?.entity;

      if (transfer?.source) {
        const processedAt = toIso(transfer.processed_at) ?? new Date().toISOString();
        const isSettled = transfer.settlement_status === "settled" || Boolean(transfer.recipient_settlement_id);

        await notifySettlements(await applyGroupPaymentSettlementUpdate({
          estimatedSettlementAt: toIso(transfer.on_hold_until) ?? estimateGroupPaymentSettlementAt(processedAt),
          orderId: transfer.source,
          settled: isSettled,
          settlementId: transfer.recipient_settlement_id ?? null,
          transferId: transfer.id ?? null,
        }));
      }
    } else if (event.event === "settlement.processed") {
      await reconcileProcessingTransfers();
    }
  } catch (error) {
    // A non-2xx response makes Razorpay retry the delivery.
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to apply the webhook." },
      { status: 500 },
    );
  }

  return NextResponse.json({ received: true });
}
