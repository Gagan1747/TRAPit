import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import {
  recordInboundWhatsAppMessage,
  recordWhatsAppStatusUpdate,
  type WhatsAppInboxStatus,
} from "../../../../lib/whatsapp-inbox-store";

type WhatsAppWebhookPayload = {
  entry?: Array<{
    changes?: Array<{
      value?: {
        contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
        messages?: Array<{
          button?: { text?: string };
          from?: string;
          id?: string;
          image?: { caption?: string };
          document?: { caption?: string; filename?: string };
          interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
          text?: { body?: string };
          timestamp?: string;
          type?: string;
        }>;
        statuses?: Array<{
          errors?: Array<{ message?: string; title?: string }>;
          id?: string;
          status?: string;
        }>;
      };
    }>;
  }>;
};

type InboundMessage = NonNullable<
  NonNullable<NonNullable<NonNullable<WhatsAppWebhookPayload["entry"]>[number]["changes"]>[number]["value"]>["messages"]
>[number];

function describeMessage(message: InboundMessage) {
  const type = message.type ?? "unknown";

  if (type === "text") return message.text?.body ?? "";
  if (type === "button") return message.button?.text ?? "[button]";
  if (type === "interactive") return message.interactive?.button_reply?.title ?? message.interactive?.list_reply?.title ?? "[interactive reply]";
  if (type === "image") return message.image?.caption ? `[Image] ${message.image.caption}` : "[Image]";
  if (type === "document") return `[Document] ${message.document?.filename ?? message.document?.caption ?? ""}`.trim();

  return `[${type} message]`;
}

function isSignatureValid(rawBody: string, signatureHeader: string, appSecret: string) {
  const expected = Buffer.from(`sha256=${createHmac("sha256", appSecret).update(rawBody).digest("hex")}`, "utf8");
  const actual = Buffer.from(signatureHeader, "utf8");

  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// Meta calls this once when the callback URL is saved in the app dashboard.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const verifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim() ?? "";

  if (params.get("hub.mode") === "subscribe" && verifyToken && params.get("hub.verify_token") === verifyToken) {
    return new Response(params.get("hub.challenge") ?? "", { headers: { "Content-Type": "text/plain" }, status: 200 });
  }

  return new Response("Forbidden", { status: 403 });
}

export async function POST(request: Request) {
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim() ?? "";

  if (!appSecret) {
    return NextResponse.json({ error: "Webhook app secret is not configured." }, { status: 503 });
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256") ?? "";

  if (!signature || !isSignatureValid(rawBody, signature, appSecret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let payload: WhatsAppWebhookPayload;

  try {
    payload = JSON.parse(rawBody) as WhatsAppWebhookPayload;
  } catch {
    return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
  }

  try {
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        const contacts = new Map((value?.contacts ?? []).map((contact) => [contact.wa_id ?? "", contact.profile?.name ?? null]));

        for (const message of value?.messages ?? []) {
          if (!message.from) continue;

          await recordInboundWhatsAppMessage({
            at: new Date(Number(message.timestamp) * 1000 || Date.now()).toISOString(),
            body: describeMessage(message),
            displayName: contacts.get(message.from) ?? null,
            phone: message.from,
            waMessageId: message.id ?? null,
          });
        }

        for (const status of value?.statuses ?? []) {
          if (!status.id || !["sent", "delivered", "read", "failed"].includes(status.status ?? "")) continue;

          await recordWhatsAppStatusUpdate({
            error: status.errors?.[0]?.message ?? status.errors?.[0]?.title ?? null,
            status: status.status as WhatsAppInboxStatus,
            waMessageId: status.id,
          });
        }
      }
    }
  } catch (error) {
    // A non-2xx response makes Meta retry the delivery.
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to store the message." }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
