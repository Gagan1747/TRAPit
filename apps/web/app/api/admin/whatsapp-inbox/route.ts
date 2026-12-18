import { NextResponse } from "next/server";

import { sendWhatsAppTextMessage } from "../../../../lib/whatsapp";
import {
  getWhatsAppInboxThread,
  listWhatsAppInboxThreads,
  markWhatsAppThreadRead,
  recordOutboundWhatsAppMessage,
} from "../../../../lib/whatsapp-inbox-store";
import { getSuperAdminActor } from "../../../../lib/workspace-actor";

const MAX_REPLY_LENGTH = 1000;

export async function GET(request: Request) {
  const actor = await getSuperAdminActor(request);

  if (!actor) {
    return NextResponse.json({ error: "Super admin access is required." }, { status: 403 });
  }

  const phone = new URL(request.url).searchParams.get("phone")?.trim();

  if (!phone) {
    const threads = await listWhatsAppInboxThreads();

    return NextResponse.json({
      threads,
      unreadThreadCount: threads.filter((thread) => thread.unreadCount > 0).length,
    });
  }

  const thread = await getWhatsAppInboxThread(phone);

  if (!thread) {
    return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
  }

  // Opening a conversation clears its unread indicator.
  await markWhatsAppThreadRead(phone);

  return NextResponse.json({ thread: { ...thread, unreadCount: 0 } });
}

export async function POST(request: Request) {
  const actor = await getSuperAdminActor(request);

  if (!actor) {
    return NextResponse.json({ error: "Super admin access is required." }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as { message?: string; phone?: string };
  const phone = body.phone?.trim() ?? "";
  const message = body.message?.trim() ?? "";

  if (!phone || !message) {
    return NextResponse.json({ error: "Phone number and message are required." }, { status: 400 });
  }

  if (message.length > MAX_REPLY_LENGTH) {
    return NextResponse.json({ error: `Replies can be up to ${MAX_REPLY_LENGTH} characters.` }, { status: 400 });
  }

  const thread = await getWhatsAppInboxThread(phone);

  if (!thread?.canReply) {
    return NextResponse.json(
      { error: "WhatsApp only allows free-form replies within 24 hours of the user's last message." },
      { status: 409 },
    );
  }

  const result = await sendWhatsAppTextMessage({ body: message, recipientPhone: phone });

  await recordOutboundWhatsAppMessage({
    body: message,
    error: result.sent ? null : result.error ?? result.reason ?? "Not sent",
    phone,
    status: result.sent ? "sent" : "failed",
    waMessageId: result.messageId ?? null,
  });

  if (!result.sent) {
    return NextResponse.json({ error: result.error ?? "Unable to send the reply." }, { status: 502 });
  }

  return NextResponse.json({ thread: await getWhatsAppInboxThread(phone) });
}
