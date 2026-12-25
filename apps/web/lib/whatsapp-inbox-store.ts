import "server-only";

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const DEFAULT_PRODUCTION_DATA_DIR = ["", "var", "lib", "trapit"].join(path.sep);
const MAX_MESSAGES_PER_THREAD = 500;
export const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

export type WhatsAppInboxStatus = "received" | "sent" | "delivered" | "read" | "failed";

export type WhatsAppInboxMessage = {
  at: string;
  body: string;
  direction: "in" | "out";
  error?: string | null;
  id: string;
  status: WhatsAppInboxStatus;
  waMessageId: string | null;
};

export type WhatsAppInboxThread = {
  displayName: string | null;
  lastInboundAt: string | null;
  lastMessageAt: string;
  messages: WhatsAppInboxMessage[];
  phone: string;
  unreadCount: number;
};

type InboxState = { threads: Record<string, WhatsAppInboxThread> };

function resolveStorePath() {
  const configuredFilePath = process.env.TRAPIT_WHATSAPP_INBOX_FILE?.trim();
  if (configuredFilePath) return configuredFilePath;

  const configuredDataDir = process.env.TRAPIT_DATA_DIR?.trim();
  if (configuredDataDir) return path.join(configuredDataDir, "whatsapp-inbox.json");

  return process.env.NODE_ENV === "production"
    ? path.join(DEFAULT_PRODUCTION_DATA_DIR, "whatsapp-inbox.json")
    : path.join(process.cwd(), "data", "whatsapp-inbox.json");
}

const STORE_PATH = resolveStorePath();
let queue: Promise<unknown> = Promise.resolve();

// Webhooks can arrive in bursts, so every read-modify-write runs one at a time.
function withInboxLock<Result>(operation: () => Promise<Result>): Promise<Result> {
  const next = queue.then(operation, operation);
  queue = next.catch(() => undefined);
  return next;
}

export function normalizeInboxPhone(value: string | null | undefined) {
  return (value ?? "").replace(/\D/g, "");
}

async function readState(): Promise<InboxState> {
  try {
    const parsed = JSON.parse(await readFile(STORE_PATH, "utf8")) as Partial<InboxState>;
    return { threads: parsed.threads ?? {} };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { threads: {} };
    }
    throw error;
  }
}

async function writeState(state: InboxState) {
  await mkdir(path.dirname(STORE_PATH), { recursive: true });
  const temporaryPath = `${STORE_PATH}.${process.pid}.tmp`;
  await writeFile(temporaryPath, JSON.stringify(state), "utf8");
  await rename(temporaryPath, STORE_PATH);
}

function ensureThread(state: InboxState, phone: string, displayName: string | null, at: string) {
  const thread = state.threads[phone] ??= {
    displayName: displayName,
    lastInboundAt: null,
    lastMessageAt: at,
    messages: [],
    phone,
    unreadCount: 0,
  };

  if (displayName && !thread.displayName) {
    thread.displayName = displayName;
  }

  return thread;
}

function appendMessage(thread: WhatsAppInboxThread, message: WhatsAppInboxMessage) {
  thread.messages.push(message);
  thread.messages = thread.messages.slice(-MAX_MESSAGES_PER_THREAD);
  thread.lastMessageAt = message.at;
}

export function recordInboundWhatsAppMessage(input: {
  at: string;
  body: string;
  displayName?: string | null;
  phone: string;
  waMessageId: string | null;
}) {
  return withInboxLock(async () => {
    const phone = normalizeInboxPhone(input.phone);
    if (!phone) return false;

    const state = await readState();
    const thread = ensureThread(state, phone, input.displayName?.trim() || null, input.at);

    // Meta retries webhook deliveries, so the same message id must not be stored twice.
    if (input.waMessageId && thread.messages.some((message) => message.waMessageId === input.waMessageId)) {
      return false;
    }

    appendMessage(thread, {
      at: input.at,
      body: input.body,
      direction: "in",
      id: `in-${input.waMessageId ?? `${Date.parse(input.at)}-${thread.messages.length}`}`,
      status: "received",
      waMessageId: input.waMessageId,
    });
    thread.unreadCount += 1;
    thread.lastInboundAt = input.at;
    await writeState(state);
    return true;
  });
}

export function recordOutboundWhatsAppMessage(input: {
  body: string;
  error?: string | null;
  phone: string;
  status: WhatsAppInboxStatus;
  waMessageId: string | null;
}) {
  return withInboxLock(async () => {
    const phone = normalizeInboxPhone(input.phone);
    const state = await readState();
    const at = new Date().toISOString();
    const thread = ensureThread(state, phone, null, at);

    appendMessage(thread, {
      at,
      body: input.body,
      direction: "out",
      error: input.error ?? null,
      id: `out-${input.waMessageId ?? Date.parse(at)}`,
      status: input.status,
      waMessageId: input.waMessageId,
    });
    await writeState(state);
  });
}

const STATUS_RANK: Record<WhatsAppInboxStatus, number> = { failed: 0, received: 0, sent: 1, delivered: 2, read: 3 };

export function recordWhatsAppStatusUpdate(input: { error?: string | null; status: WhatsAppInboxStatus; waMessageId: string }) {
  return withInboxLock(async () => {
    const state = await readState();
    let changed = false;

    for (const thread of Object.values(state.threads)) {
      const message = thread.messages.find((entry) => entry.waMessageId === input.waMessageId && entry.direction === "out");

      if (message && (input.status === "failed" || STATUS_RANK[input.status] > STATUS_RANK[message.status])) {
        message.status = input.status;
        message.error = input.error ?? message.error ?? null;
        changed = true;
      }
    }

    if (changed) await writeState(state);
  });
}

export async function listWhatsAppInboxThreads() {
  const state = await withInboxLock(readState);

  return Object.values(state.threads)
    .map((thread) => ({
      displayName: thread.displayName,
      firstInboundAt: thread.messages.find((message) => message.direction === "in")?.at ?? thread.lastInboundAt,
      lastInboundAt: thread.lastInboundAt,
      lastMessageAt: thread.lastMessageAt,
      lastMessagePreview: thread.messages[thread.messages.length - 1]?.body.slice(0, 120) ?? "",
      phone: thread.phone,
      unreadCount: thread.unreadCount,
    }))
    .sort((first, second) => second.lastMessageAt.localeCompare(first.lastMessageAt));
}

export async function getWhatsAppInboxThread(phone: string) {
  const state = await withInboxLock(readState);
  const thread = state.threads[normalizeInboxPhone(phone)];

  if (!thread) return null;

  return {
    ...thread,
    canReply: Boolean(thread.lastInboundAt) && Date.now() - Date.parse(thread.lastInboundAt!) < WHATSAPP_REPLY_WINDOW_MS,
  };
}

export function markWhatsAppThreadRead(phone: string) {
  return withInboxLock(async () => {
    const state = await readState();
    const thread = state.threads[normalizeInboxPhone(phone)];

    if (thread && thread.unreadCount > 0) {
      thread.unreadCount = 0;
      await writeState(state);
    }
  });
}
