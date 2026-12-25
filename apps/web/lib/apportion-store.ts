import "server-only";

import { createHash } from "node:crypto";
import { assertApportionRecurringWeekdays, createEntityId, getApportionBookableServices, getApportionWeeklyIntervals, intersectApportionWeeklyIntervals, matchApportionIdentity, normalizeApportionProviderSettings, participantIdentifiersMatch, planApportionDateKeys, resolveApportionDailySchedule, resolveApportionController, type ApportionRecurrence, type ApportionProviderSettings } from "@trapit/testing";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { getApportionBusinessContext, getApportionBusinessContexts, resolveApportionProviderContact, type ApportionBusinessContext } from "./apportion-directory";
import { getApportionLifecycleBoundaries, getApportionSlotExpiry, resolveAppointmentLocationSchedule, validateAppointmentLocationSlot } from "./appointment-locations";
import { getWhatsAppNotificationPreference } from "./notification-store";
import {
  sendAppointmentBookedWhatsAppNotification,
  sendAppointmentCancelledByOwnerWhatsAppNotification,
  sendAppointmentCancelledByUserWhatsAppNotification,
  sendAppointmentInvitationWhatsAppNotification,
} from "./whatsapp";

// Cancellation messages carry the reason; a failure to deliver must never undo the cancellation.
async function notifyAppointmentCancelled(appointment: ApportionAppointment, cancelledByRequester: boolean, reason: string) {
  const isSelfAppointment = participantIdentifiersMatch(appointment.requesterIdentifier, appointment.ownerIdentifier)
    || Boolean(
      appointment.assignedStaffIdentifier
      && participantIdentifiersMatch(appointment.requesterIdentifier, appointment.assignedStaffIdentifier),
    );

  if (isSelfAppointment) {
    return;
  }

  try {
    const details = { ...appointment, reason };

    if (cancelledByRequester) {
      await sendAppointmentCancelledByUserWhatsAppNotification(details);
    } else if (await getWhatsAppNotificationPreference({ identifier: appointment.requesterIdentifier })) {
      await sendAppointmentCancelledByOwnerWhatsAppNotification(details);
    }
  } catch (error) {
    console.warn("Unable to send the appointment cancellation WhatsApp message.", error);
  }
}

const DEFAULT_PRODUCTION_DATA_DIR = ["", "var", "lib", "trapit"].join(path.sep);
const IST_OFFSET_MINUTES = 5 * 60 + 30;

export type ApportionAppointment = {
  managementTransferred?: boolean;
  sourceInvitationId?: string;
  messageReadCursors?: Record<string, string>;
  messageReadBaselineId?: string | null;
  hasUnreadMessages?: boolean;
  serviceId?: string;
  serviceName?: string;
  assignedStaffIdentifier?: string | null;
  assignedStaffName?: string | null;
  assignedStaffPhone?: string | null;
  bookedSettings?: ApportionProviderSettings;
  notifications?: ApportionNotification[];
  canceledAt: string | null;
  canceledByIdentifier: string | null;
  bookedQueuePosition: number;
  createdAt: string;
  currentStatus: ApportionAppointmentStatus;
  history: ApportionAppointmentHistoryEntry[];
  id: string;
  justAddToList: boolean;
  locationAddress: string;
  locationId: string;
  locationLink?: string | null;
  locationName: string;
  messages: ApportionAppointmentMessage[];
  notes: string | null;
  originalStartsAt?: string;
  slotEndsAt?: string;
  slotExpiresAt?: string;
  slotRestoredAt?: string;
  queueConversionReviewAt?: string;
  queueExpiresAt?: string;
  queueConvertedAt?: string;
  ownerIdentifier: string;
  ownerName: string | null;
  presentInPersonAt: string | null;
  queueOrder: number;
  requesterIdentifier: string;
  requesterName: string;
  requesterPhone: string | null;
  serviceDateKey: string;
  statusUpdatedAt: string;
  startsAt: string;
};

export type ApportionAppointmentMessage = {
  id: string;
  authorIdentifier: string;
  createdAt: string;
  body: string;
};

export type ApportionAppointmentStatus =
  | "delayed"
  | "pending"
  | "present-in-person"
  | "done"
  | "pushed-back"
  | "rejected"
  | "missed"
  | "cancelled";

export type ApportionAppointmentHistoryAction =
  | "delayed"
  | "slot-restored"
  | "booked"
  | "present-in-person"
  | "done"
  | "pushed-back"
  | "rejected"
  | "missed"
  | "cancelled"
  | "rescheduled"
  | "address-opt-out";

export type ApportionAppointmentHistoryEntry = {
  action: ApportionAppointmentHistoryAction;
  actorIdentifier: string;
  at: string;
  fromStartsAt: string | null;
  note: string | null;
  toStartsAt: string | null;
};

type ApportionState = {
  appointments: ApportionAppointment[];
  invitations: ApportionInvitation[];
  browserNotificationVersion?: number;
  browserObservedInstances?: string[];
  browserNotificationIntents?: ApportionBrowserNotificationIntent[];
};

export type ApportionInvitation = {
  assignedStaffIdentifier?: string | null;
  assignedStaffName?: string | null;
  assignedStaffPhone?: string | null;
  messages?: ApportionAppointmentMessage[];
  canceledByIdentifier?: string | null;
  recurrence?: ApportionRecurrence | null;
  recurrenceStartDateKey?: string;
  id: string;
  status: "pending" | "accepted" | "declined" | "expired" | "cancelled";
  ownerIdentifier: string;
  creatorIdentifier: string;
  requesterIdentifier: string;
  requesterName: string;
  requesterPhone?: string | null;
  ownerName: string | null;
  locationId: string;
  locationLink?: string | null;
  locationName: string;
  locationAddress: string;
  serviceId: string;
  serviceName: string;
  notes: string | null;
  createdAt: string;
  statusUpdatedAt: string;
  expiresAt: string;
  occurrences: Array<{ serviceDateKey: string; startsAt: string; slotEndsAt: string }>;
  appointmentIds: string[];
  notifications: ApportionNotification[];
  bookedSettings: ApportionProviderSettings;
};

export class ApportionInvitationError extends Error {
  constructor(message: string, public readonly status: 400 | 403 = 400) {
    super(message);
  }
}

function cancellationReason(reason: unknown) {
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 2000
    || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(reason)) {
    throw new Error("Enter a cancellation reason of 1 to 2000 characters without control characters.");
  }
  return reason.trim();
}

export type ApportionNotification = {
  mobilePushEligible?: boolean;
  webPushEligible?: boolean;
  id: string;
  recipientIdentifier: string;
  title: string;
  body: string;
  url: string;
  createdAt: string;
  deliveredAt?: string | null;
};

type ApportionBrowserNotificationIntent = ApportionNotification & {
  sourceKind: "appointment" | "invitation";
  entityId: string;
  startsAt: string;
  phase: "confirmed" | "30min" | "1min";
  dueAt: string;
};

function browserAppointmentSchedules(state: ApportionState) {
  return [
    ...state.appointments.filter((appointment) => isActiveStatus(appointment.currentStatus)).map((appointment) => ({
      sourceKind: "appointment" as const, entityId: appointment.id, startsAt: appointment.startsAt,
      endsAt: appointment.justAddToList ? appointment.queueExpiresAt : appointment.slotExpiresAt || appointment.slotEndsAt,
      recipientIdentifier: appointment.requesterIdentifier,
      createdAt: appointment.history.filter((entry) => entry.action === "rescheduled").at(-1)?.at || appointment.createdAt,
    })),
    ...state.invitations.filter((invitation) => invitation.status === "pending").flatMap((invitation) =>
      invitation.occurrences.map((occurrence) => ({
        sourceKind: "invitation" as const, entityId: invitation.id, startsAt: occurrence.startsAt,
        endsAt: invitation.expiresAt, recipientIdentifier: invitation.requesterIdentifier, createdAt: invitation.createdAt,
      }))),
  ];
}

function browserAppointmentInstanceKey(schedule: { sourceKind: string; entityId: string; startsAt: string; recipientIdentifier: string }) {
  return `${schedule.sourceKind}:${schedule.entityId}:${schedule.startsAt}:${schedule.recipientIdentifier.trim().toLowerCase()}`;
}

function reconcileBrowserAppointmentIntents(state: ApportionState) {
  const now = Date.now();
  const baseline = state.browserNotificationVersion !== 1;
  const observed = new Set(baseline ? [] : state.browserObservedInstances ?? []);
  const intents = baseline ? [] : state.browserNotificationIntents ?? [];
  // The separate browser outbox never changes native or in-app event delivery.
  // In particular, legacy invitation/provider alerts cannot replay after upgrade.
  for (const notification of apportionNotifications(state)) {
    if (notification.webPushEligible === true) notification.webPushEligible = false;
  }
  for (const schedule of browserAppointmentSchedules(state)) {
    const start = Date.parse(schedule.startsAt);
    if (!Number.isFinite(start) || !schedule.recipientIdentifier || (schedule.endsAt && Date.parse(schedule.endsAt) <= now)) continue;
    const instanceKey = browserAppointmentInstanceKey(schedule);
    if (observed.has(instanceKey)) continue;
    observed.add(instanceKey);
    const cutoff = baseline ? now : Date.parse(schedule.createdAt);
    const phases: Array<[ApportionBrowserNotificationIntent["phase"], number]> = [
      ["30min", start - 30 * 60_000], ["1min", start - 60_000],
    ];
    if (!baseline) phases.unshift(["confirmed", Number.isFinite(cutoff) ? cutoff : now]);
    for (const [phase, due] of phases) {
      if (phase !== "confirmed" && due < (Number.isFinite(cutoff) ? cutoff : now)) continue;
      const id = `apportion-browser:${createHash("sha256").update(`${instanceKey}:${phase}`).digest("hex")}`;
      if (intents.some((intent) => intent.id === id)) continue;
      intents.push({
        id, sourceKind: schedule.sourceKind, entityId: schedule.entityId, startsAt: schedule.startsAt,
        phase, dueAt: new Date(due).toISOString(), createdAt: new Date(now).toISOString(), deliveredAt: null,
        recipientIdentifier: schedule.recipientIdentifier, mobilePushEligible: false, webPushEligible: true,
        title: "TRAPit.in appointment update", body: "Sign in to view your scheduled appointment.",
        url: `/user?section=apportion&${schedule.sourceKind === "appointment" ? "appointmentId" : "invitationId"}=${encodeURIComponent(schedule.entityId)}`,
      });
    }
  }
  state.browserNotificationVersion = 1;
  state.browserObservedInstances = [...observed];
  state.browserNotificationIntents = intents;
}

function pendingBrowserAppointmentIntents(state: ApportionState) {
  const now = Date.now();
  const eligible = new Set(browserAppointmentSchedules(state)
    .filter((schedule) => !schedule.endsAt || Date.parse(schedule.endsAt) > now)
    .map(browserAppointmentInstanceKey));
  return (state.browserNotificationIntents ?? []).filter((intent) =>
    !intent.deliveredAt && intent.webPushEligible === true && intent.mobilePushEligible === false
    && ["confirmed", "30min", "1min"].includes(intent.phase)
    && eligible.has(browserAppointmentInstanceKey(intent))
    && Date.parse(intent.dueAt) <= now && (intent.phase === "confirmed" || now < Date.parse(intent.startsAt)));
}

function resolveStorePath() {
  const configuredDataDir = process.env.TRAPIT_DATA_DIR?.trim();

  if (configuredDataDir) {
    return path.join(configuredDataDir, "apportion-appointments.json");
  }

  return process.env.NODE_ENV === "production"
    ? path.join(DEFAULT_PRODUCTION_DATA_DIR, "apportion-appointments.json")
    : path.join(process.cwd(), "data", "apportion-appointments.json");
}

const STORE_PATH = resolveStorePath();

const appointmentGlobal = globalThis as typeof globalThis & { __trapitApportionQueues?: Map<string, Promise<void>> };
const appointmentQueues = appointmentGlobal.__trapitApportionQueues ??= new Map();

function withAppointmentLock<Result>(operation: () => Promise<Result>): Promise<Result> {
  const previous = appointmentQueues.get(STORE_PATH) ?? Promise.resolve();
  const result = previous.then(operation);
  appointmentQueues.set(STORE_PATH, result.then(() => undefined, () => undefined));
  return result;
}

function normalizeStatus(value: string | null | undefined, canceledAt: string | null): ApportionAppointmentStatus {
  if (value === "delayed"
    || value === "pending"
    || value === "present-in-person"
    || value === "done"
    || value === "pushed-back"
    || value === "rejected"
    || value === "missed"
    || value === "cancelled") {
    return value;
  }

  return canceledAt ? "cancelled" : "pending";
}

function normalizeHistoryAction(value: string | null | undefined): ApportionAppointmentHistoryAction | null {
  if (value === "delayed"
    || value === "slot-restored"
    || value === "booked"
    || value === "present-in-person"
    || value === "done"
    || value === "pushed-back"
    || value === "rejected"
    || value === "missed"
    || value === "cancelled"
    || value === "rescheduled"
    || value === "address-opt-out") {
    return value;
  }

  return null;
}

function createHistoryEntry(input: {
  action: ApportionAppointmentHistoryAction;
  actorIdentifier: string;
  at?: string;
  fromStartsAt?: string | null;
  note?: string | null;
  toStartsAt?: string | null;
}): ApportionAppointmentHistoryEntry {
  return {
    action: input.action,
    actorIdentifier: input.actorIdentifier.trim(),
    at: input.at ?? new Date().toISOString(),
    fromStartsAt: input.fromStartsAt ?? null,
    note: input.note?.trim() || null,
    toStartsAt: input.toStartsAt ?? null,
  };
}

function getAppointmentDayKey(startsAt: string) {
  const date = new Date(startsAt);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const shifted = new Date(date.getTime() + (IST_OFFSET_MINUTES * 60 * 1000));
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

type ApportionServiceDay = Pick<ApportionAppointment, "locationId" | "ownerIdentifier" | "serviceId" | "serviceDateKey" | "startsAt">;

function getOwnerDayKey(appointment: ApportionServiceDay) {
  return `${appointment.ownerIdentifier}::${appointment.locationId || "location-1"}::${appointment.serviceId || "consultation"}::${appointment.serviceDateKey || getAppointmentDayKey(appointment.startsAt)}`;
}

function appointmentsShareServiceDay(first: ApportionServiceDay, second: ApportionServiceDay) {
  return participantIdentifiersMatch(first.ownerIdentifier, second.ownerIdentifier)
    && first.locationId === second.locationId
    && (first.serviceId || "consultation") === (second.serviceId || "consultation")
    && (first.serviceDateKey || getAppointmentDayKey(first.startsAt)) === (second.serviceDateKey || getAppointmentDayKey(second.startsAt));
}

function resolveServiceDateKey(value: string | undefined, startsAt: string, allowPastDay = false) {
  const serviceDateKey = value?.trim() || getAppointmentDayKey(startsAt);
  const date = new Date(`${serviceDateKey}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDateKey) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== serviceDateKey
    || (!allowPastDay && serviceDateKey < getAppointmentDayKey(new Date().toISOString()) && new Date(startsAt).getTime() < Date.now())) {
    throw new Error("Choose a valid current or future service day.");
  }
  return serviceDateKey;
}

function assertProviderOpenOnDay(context: ApportionBusinessContext, providerIdentifier: string | null, locationId: string, serviceDateKey: string) {
  if (!providerIdentifier) return;
  const providerClosedDates = Object.entries(context.providerClosedDateKeys ?? {})
    .find(([identifier]) => participantIdentifiersMatch(identifier, providerIdentifier))?.[1] ?? [];
  if (providerClosedDates.includes(serviceDateKey)) throw new Error("Provider unavailable on this day.");
  const membership = context.memberships.find((entry) => entry.locationId === locationId
    && participantIdentifiersMatch(entry.ownerIdentifier, context.business.ownerIdentifier)
    && participantIdentifiersMatch(entry.providerIdentifier, providerIdentifier));
  if (membership?.closedDateKeys.includes(serviceDateKey)) throw new Error("Staff address unavailable on this day.");
}

function providerIsLinked(context: ApportionBusinessContext, provider: string, locationId: string) {
  return participantIdentifiersMatch(provider, context.business.ownerIdentifier)
    || context.memberships.some((membership) => membership.locationId === locationId
      && participantIdentifiersMatch(membership.ownerIdentifier, context.business.ownerIdentifier)
      && participantIdentifiersMatch(membership.providerIdentifier, provider));
}

export async function resolveApportionAppointmentAccess(appointment: ApportionAppointment, actorIdentifier: string) {
  const context = await getApportionBusinessContext(appointment.ownerIdentifier);
  return appointmentAccessFromContext(appointment, actorIdentifier, context);
}

function appointmentAccessFromContext(appointment: ApportionAppointment, actorIdentifier: string, context: ApportionBusinessContext | null) {
  const serviceId = appointment.serviceId || "consultation";
  const service = context?.business.services.find((entry) => entry.id === serviceId);
  let controllerIdentifier: string | null = appointment.ownerIdentifier;
  if (serviceId === "consultation") {
    controllerIdentifier = appointment.ownerIdentifier;
  } else if (context) {
    const assignedIdentifier = service?.assignedIdentifier;
    const pendingTransfer = context.pendingAddressOptOuts?.some((entry) => entry.locationId === appointment.locationId
      && participantIdentifiersMatch(entry.providerIdentifier, appointment.assignedStaffIdentifier ?? "")
      && (!entry.optedOutAt || appointment.createdAt <= entry.optedOutAt));
    const linked = !appointment.managementTransferred && !pendingTransfer && assignedIdentifier
      && participantIdentifiersMatch(assignedIdentifier, appointment.assignedStaffIdentifier ?? "")
      && service.locationIds.includes(appointment.locationId)
      && providerIsLinked(context, assignedIdentifier, appointment.locationId);
    controllerIdentifier = resolveApportionController(context.business, {
      id: serviceId, name: service?.name || appointment.serviceName || serviceId,
      active: service?.active ?? false, locationIds: service?.locationIds ?? [],
      assignedIdentifier: linked ? assignedIdentifier : null,
    });
  }
  const isOwner = participantIdentifiersMatch(appointment.ownerIdentifier, actorIdentifier);
  const isRequester = participantIdentifiersMatch(appointment.requesterIdentifier, actorIdentifier);
  const isAssignedStaff = Boolean(appointment.assignedStaffIdentifier
    && participantIdentifiersMatch(appointment.assignedStaffIdentifier, actorIdentifier));
  const isAdminDelegate = Boolean(context?.business.adminDelegateIdentifier
    && participantIdentifiersMatch(context.business.adminDelegateIdentifier, actorIdentifier));
  const canManage = Boolean(controllerIdentifier && participantIdentifiersMatch(controllerIdentifier, actorIdentifier));
  return { controllerIdentifier, isOwner, isRequester, isAssignedStaff, isAdminDelegate, canManage, canView: isOwner || isRequester || isAssignedStaff || isAdminDelegate || canManage };
}

async function resolveBookingContext(ownerIdentifier: string, locationId: string, serviceId: string, existingBooking = false, ownerContext?: ApportionBusinessContext) {
  const context = ownerContext ?? await getApportionBusinessContext(ownerIdentifier);
  if (!context || !matchApportionIdentity(context.business.ownerIdentifier, ownerIdentifier)) {
    throw new Error("Appointment business is unavailable.");
  }
  const service = (existingBooking ? context.business.services : getApportionBookableServices(context.business, context.ownerCategory, locationId)).find((entry) => entry.id === serviceId);
  const location = context.branding.appointmentLocations?.find((entry) => entry.id === locationId);
  if (!service || !location || !service.locationIds.includes(locationId)) {
    throw new Error("This service is not bookable at this address.");
  }
  const providerIdentifier = service.assignedIdentifier || (service.id === "consultation" ? context.business.ownerIdentifier : null);
  if (providerIdentifier && !providerIsLinked(context, providerIdentifier, locationId)) {
    throw new Error("Staff address unavailable.");
  }
  if (providerIdentifier && !participantIdentifiersMatch(providerIdentifier, context.business.ownerIdentifier)) {
    const membership = context.memberships.find((entry) => entry.locationId === locationId
      && participantIdentifiersMatch(entry.providerIdentifier, providerIdentifier));
    if (!membership || !resolveApportionDailySchedule(membership).some((day) => day.workingHours || day.workingHoursSecondWindow)) {
      throw new Error("Staff working hours unavailable at this address.");
    }
  }
  const settingsKey = providerIdentifier
    ? Object.keys(context.providerSettings).find((identifier) => participantIdentifiersMatch(identifier, providerIdentifier))
    : undefined;
  const settings = normalizeApportionProviderSettings(settingsKey
    ? context.providerSettings[settingsKey]
    : providerIdentifier
      ? undefined
      : {
          appointmentsPerSlot: context.branding.appointmentsPerSlot ?? undefined,
          justAddToList: context.branding.justAddToList ?? undefined,
          slotDurationMinutes: context.branding.slotDurationMinutes ?? undefined,
        });
  return { context, service, location, providerIdentifier, settings };
}

function isActiveStatus(status: ApportionAppointmentStatus) {
  return status === "pending" || status === "present-in-person" || status === "pushed-back" || status === "delayed";
}

function addAppointmentNotifications(appointment: ApportionAppointment, title: string, body: string, timestamp: string, controllerIdentifier?: string | null) {
  const recipients = [appointment.requesterIdentifier, appointment.ownerIdentifier, controllerIdentifier ?? appointment.assignedStaffIdentifier]
    .filter((identifier): identifier is string => Boolean(identifier))
    .filter((identifier, index, identifiers) => !identifiers.slice(0, index).some((other) => participantIdentifiersMatch(identifier, other)));
  appointment.notifications ??= [];
  for (const recipientIdentifier of recipients) {
    appointment.notifications.push({ id: createEntityId("apportion-notification"), recipientIdentifier, title, body,
      url: `/user?section=apportion&appointmentId=${encodeURIComponent(appointment.id)}`, createdAt: timestamp, deliveredAt: null });
  }
}

function bookingBoundaries(appointment: Pick<ApportionAppointment, "assignedStaffIdentifier" | "locationId" | "serviceDateKey" | "startsAt">, context: ApportionBusinessContext | null, duration: number) {
  const membership = context?.memberships.find((entry) => entry.locationId === appointment.locationId
    && appointment.assignedStaffIdentifier && participantIdentifiersMatch(entry.providerIdentifier, appointment.assignedStaffIdentifier));
  const branding = context ? { ...context.branding, ...(membership ? {
    appointmentLocations: context.branding.appointmentLocations?.map((location) => location.id === appointment.locationId ? { ...location, ...membership } : location),
    appointmentDateOverrides: { closedDateKeys: [], openedDateKeys: [] },
    appointmentDateHoursOverrides: [], appointmentWeeklyHoursOverrides: [],
  } : {}) } : null;
  return getApportionLifecycleBoundaries({
    location: branding ? resolveAppointmentLocationSchedule(branding, appointment.locationId, appointment.serviceDateKey) : null,
    serviceDateKey: appointment.serviceDateKey, startsAt: appointment.startsAt, slotDurationMinutes: duration,
  });
}

function moveToQueue(state: ApportionState, appointment: ApportionAppointment, timestamp: string, actorIdentifier: string, action: "rejected" | "pushed-back") {
  const active = state.appointments.filter((entry) => appointmentsShareServiceDay(entry, appointment) && isActiveStatus(entry.currentStatus)).sort(compareQueueOrder);
  const currentIndex = active.findIndex((entry) => entry.id === appointment.id);
  const remaining = active.filter((entry) => entry.id !== appointment.id);
  if (!appointment.justAddToList) {
    appointment.justAddToList = true;
    appointment.queueConvertedAt = timestamp;
    remaining.push(appointment);
  } else {
    remaining.splice(Math.min(remaining.length, currentIndex + 4), 0, appointment);
  }
  remaining.forEach((entry, index) => { entry.queueOrder = index + 1; });
  appointment.currentStatus = "pushed-back";
  appointment.presentInPersonAt = null;
  appointment.statusUpdatedAt = timestamp;
  appointment.history.push(createHistoryEntry({ action, actorIdentifier, at: timestamp, toStartsAt: appointment.startsAt,
    note: action === "rejected" ? "Absent: moved back in the service-day queue." : "Booked slot ended: moved to the end of the service-day queue." }));
}

async function applyMissedTransitions(state: ApportionState) {
  const timestamp = new Date().toISOString();
  let changed = false;
  const contexts = new Map<string, ApportionBusinessContext | null>();

  for (const appointment of state.appointments) {
    if (!isActiveStatus(appointment.currentStatus)) continue;
    if (appointment.justAddToList && appointment.queueConvertedAt && !appointment.slotRestoredAt) {
      const conversionIndex = appointment.history.findIndex((entry) => entry.action === "pushed-back"
        && entry.actorIdentifier === "system" && entry.at === appointment.queueConvertedAt);
      const automaticallyConverted = appointment.bookedSettings?.justAddToList === false && conversionIndex >= 0
        && !appointment.history.slice(conversionIndex + 1).some((entry) => ["rejected", "pushed-back", "rescheduled"].includes(entry.action));
      if (automaticallyConverted) {
        appointment.justAddToList = false;
        delete appointment.queueConvertedAt;
        appointment.slotRestoredAt = timestamp;
        appointment.currentStatus = "pending";
        appointment.history.push(createHistoryEntry({ action: "slot-restored", actorIdentifier: "system", at: timestamp,
          toStartsAt: appointment.startsAt, note: "Restored an automatically converted slot; original history retained." }));
        for (const notice of appointment.notifications ?? []) {
          if (notice.title === "Appointment moved to queue" && !notice.deliveredAt) notice.deliveredAt = timestamp;
        }
        changed = true;
      } else if (!appointment.queueConversionReviewAt && conversionIndex >= 0) {
        console.warn("Unable to safely restore automatically converted appointment; manual review required.", { appointmentId: appointment.id });
        appointment.queueConversionReviewAt = timestamp;
        changed = true;
      }
    }
    if (!appointment.slotEndsAt || !appointment.queueExpiresAt) {
      if (!contexts.has(appointment.ownerIdentifier)) contexts.set(appointment.ownerIdentifier, await getApportionBusinessContext(appointment.ownerIdentifier));
      const context = contexts.get(appointment.ownerIdentifier) ?? null;
      const settingsKey = Object.keys(context?.providerSettings ?? {}).find((identifier) => participantIdentifiersMatch(identifier, appointment.assignedStaffIdentifier ?? appointment.ownerIdentifier));
      const duration = appointment.bookedSettings?.slotDurationMinutes ?? (settingsKey ? context?.providerSettings[settingsKey].slotDurationMinutes : undefined) ?? 10;
      const boundaries = bookingBoundaries(appointment, context, duration);
      appointment.slotEndsAt ||= boundaries.slotEndsAt;
      appointment.queueExpiresAt ||= boundaries.queueExpiresAt;
      changed = true;
    }
    if (!appointment.justAddToList && !appointment.slotExpiresAt) {
      appointment.slotExpiresAt = getApportionSlotExpiry(appointment.slotEndsAt!);
      changed = true;
    }
    const expiresAt = appointment.justAddToList ? appointment.queueExpiresAt! : appointment.slotExpiresAt!;
    if (Date.now() < new Date(expiresAt).getTime()) {
      if (!appointment.justAddToList && appointment.currentStatus !== "delayed" && Date.now() >= new Date(appointment.slotEndsAt!).getTime()) {
        appointment.currentStatus = "delayed";
        appointment.statusUpdatedAt = timestamp;
        appointment.history.push(createHistoryEntry({ action: "delayed", actorIdentifier: "system", at: timestamp, toStartsAt: appointment.startsAt }));
        const { controllerIdentifier } = await resolveApportionAppointmentAccess(appointment, "system");
        addAppointmentNotifications(appointment, "Appointment delayed", `${appointment.serviceName || "Consultation"} at ${appointment.locationName}: the booked slot ended. The appointment remains active with its original slot time.`, timestamp, controllerIdentifier);
        changed = true;
      }
      continue;
    }
    appointment.currentStatus = "missed";
    appointment.presentInPersonAt = null;
    appointment.statusUpdatedAt = timestamp;
    appointment.history.push(createHistoryEntry({
      action: "missed",
      actorIdentifier: "system",
      at: timestamp,
      toStartsAt: appointment.startsAt,
    }));
    const { controllerIdentifier } = await resolveApportionAppointmentAccess(appointment, "system");
    addAppointmentNotifications(appointment, "Appointment missed", `${appointment.serviceName || "Consultation"} at ${appointment.locationName} on ${appointment.serviceDateKey} was not completed before its day-end cutoff.`, timestamp, controllerIdentifier);
    changed = true;
  }

  return changed;
}

function compareAppointments(left: Pick<ApportionAppointment, "createdAt" | "queueOrder" | "startsAt">, right: Pick<ApportionAppointment, "createdAt" | "queueOrder" | "startsAt">) {
  const leftStartsAtMs = new Date(left.startsAt).getTime();
  const rightStartsAtMs = new Date(right.startsAt).getTime();

  if (leftStartsAtMs !== rightStartsAtMs) {
    return leftStartsAtMs - rightStartsAtMs;
  }

  if (left.queueOrder !== right.queueOrder) {
    return left.queueOrder - right.queueOrder;
  }

  return new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
}

function compareQueueOrder(left: Pick<ApportionAppointment, "createdAt" | "queueOrder" | "startsAt">, right: Pick<ApportionAppointment, "createdAt" | "queueOrder" | "startsAt">) {
  if (left.queueOrder !== right.queueOrder) {
    return left.queueOrder - right.queueOrder;
  }

  return compareAppointments(left, right);
}

function normalizeHistory(
  history: ApportionAppointment["history"] | null | undefined,
  fallbackAppointment: Pick<ApportionAppointment, "canceledAt" | "canceledByIdentifier" | "createdAt" | "currentStatus" | "ownerIdentifier" | "requesterIdentifier" | "startsAt">,
) {
  const normalizedHistory = (history ?? []).map((entry) => {
    const action = normalizeHistoryAction(entry?.action) ?? entry?.action;

    if (!action) {
      return null;
    }

    return {
      ...entry,
      action,
      actorIdentifier: entry.actorIdentifier ?? fallbackAppointment.requesterIdentifier,
      at: entry.at ?? fallbackAppointment.createdAt,
      fromStartsAt: entry.fromStartsAt ?? null,
      note: entry.note ?? null,
      toStartsAt: entry.toStartsAt ?? null,
    };
  }).filter((entry): entry is ApportionAppointmentHistoryEntry => Boolean(entry));

  if (!normalizedHistory.length) {
    normalizedHistory.push(createHistoryEntry({
      action: "booked",
      actorIdentifier: fallbackAppointment.requesterIdentifier,
      at: fallbackAppointment.createdAt,
      toStartsAt: fallbackAppointment.startsAt,
    }));
  }

  if (fallbackAppointment.currentStatus === "cancelled" && fallbackAppointment.canceledAt) {
    const hasCancelEntry = normalizedHistory.some((entry) => entry.action === "cancelled" && entry.at === fallbackAppointment.canceledAt);

    if (!hasCancelEntry) {
      normalizedHistory.push(createHistoryEntry({
        action: "cancelled",
        actorIdentifier: fallbackAppointment.canceledByIdentifier ?? fallbackAppointment.requesterIdentifier,
        at: fallbackAppointment.canceledAt,
        toStartsAt: fallbackAppointment.startsAt,
      }));
    }
  }

  return normalizedHistory;
}

function originalAppointmentStartsAt(appointment: Pick<ApportionAppointment, "history" | "startsAt">) {
  const bookedEntry = appointment.history.find((entry) => entry.action === "booked" && entry.toStartsAt);
  if (bookedEntry?.toStartsAt) return bookedEntry.toStartsAt;
  const earliestReschedule = appointment.history
    .filter((entry) => entry.action === "rescheduled" && entry.fromStartsAt)
    .sort((left, right) => left.at.localeCompare(right.at))[0];
  return earliestReschedule?.fromStartsAt ?? appointment.startsAt;
}

function normalizeMessages(appointment: Pick<ApportionAppointment, "createdAt" | "id" | "messages" | "notes" | "requesterIdentifier">) {
  const messages = (appointment.messages ?? []).filter((entry) => entry
    && typeof entry.id === "string"
    && typeof entry.authorIdentifier === "string"
    && typeof entry.createdAt === "string"
    && typeof entry.body === "string");
  const initialMessageId = `initial-note:${appointment.id}`;
  if (appointment.notes && !messages.some((entry) => entry.id === initialMessageId)) {
    messages.unshift({
      id: initialMessageId,
      authorIdentifier: appointment.requesterIdentifier,
      createdAt: appointment.createdAt,
      body: appointment.notes,
    });
  }
  return messages;
}

function appointmentProjection(appointment: ApportionAppointment, identifier: string) {
  const { messageReadCursors, messageReadBaselineId, hasUnreadMessages: ignoredUnread, ...visible } = appointment;
  const cursorKey = Object.keys(messageReadCursors ?? {}).find((key) => matchApportionIdentity(key, identifier));
  const cursorId = cursorKey ? messageReadCursors![cursorKey] : messageReadBaselineId;
  const readIndex = cursorId ? appointment.messages.findIndex((message) => message.id === cursorId) : -1;
  return { ...visible, hasUnreadMessages: appointment.messages.some((message, index) => index > readIndex && !matchApportionIdentity(message.authorIdentifier, identifier)), notifications: appointment.notifications?.filter((notification) => matchApportionIdentity(notification.recipientIdentifier, identifier)) };
}

function normalizeAppointments(appointments: ApportionAppointment[]) {
  const bookedCountsByOwnerDay = new Map<string, number>();
  const owners: string[] = [];
  const ownerDayKeyFor = (appointment: ApportionAppointment) => {
    let ownerIdentifier = owners.find((identifier) => participantIdentifiersMatch(identifier, appointment.ownerIdentifier));
    if (!ownerIdentifier) {
      ownerIdentifier = appointment.ownerIdentifier;
      owners.push(ownerIdentifier);
    }
    return getOwnerDayKey({ ...appointment, ownerIdentifier });
  };

  const normalized = appointments
    .sort(compareAppointments)
    .map((appointment) => {
      const ownerDayKey = ownerDayKeyFor(appointment);
      const nextBookedPosition = (bookedCountsByOwnerDay.get(ownerDayKey) ?? 0) + 1;
      bookedCountsByOwnerDay.set(ownerDayKey, nextBookedPosition);

      return {
        ...appointment,
        bookedQueuePosition: Number.isFinite(appointment.bookedQueuePosition) && appointment.bookedQueuePosition > 0
          ? Math.floor(appointment.bookedQueuePosition)
          : nextBookedPosition,
        queueOrder: Number.isFinite(appointment.queueOrder) && appointment.queueOrder > 0
          ? Math.floor(appointment.queueOrder)
          : nextBookedPosition,
      };
    });

  const activeAppointmentsByOwnerDay = normalized.reduce<Map<string, ApportionAppointment[]>>((groups, appointment) => {
    if (!isActiveStatus(appointment.currentStatus)) {
      return groups;
    }

    const ownerDayKey = ownerDayKeyFor(appointment);
    const entries = groups.get(ownerDayKey) ?? [];
    entries.push(appointment);
    groups.set(ownerDayKey, entries);
    return groups;
  }, new Map<string, ApportionAppointment[]>());

  activeAppointmentsByOwnerDay.forEach((appointmentsForDay) => {
    appointmentsForDay
      .sort(compareQueueOrder)
      .forEach((appointment, index) => {
        appointment.queueOrder = index + 1;
      });
  });

  return normalized;
}

function normalizeState(parsed: Partial<ApportionState>): ApportionState {
  const invitationByAppointmentId = new Map<string, string>();
  for (const invitation of parsed.invitations ?? []) {
    if (invitation.status === "accepted") for (const appointmentId of invitation.appointmentIds ?? []) invitationByAppointmentId.set(appointmentId, invitation.id);
  }
  return {
    ...parsed,
    invitations: (parsed.invitations ?? []).map((invitation) => ({ ...invitation,
      occurrences: invitation.occurrences.map((occurrence) => ({ ...occurrence })),
      appointmentIds: [...(invitation.appointmentIds ?? [])],
      notifications: (invitation.notifications ?? []).map((notification) => ({ ...notification })),
    })),
    appointments: normalizeAppointments(
      (parsed.appointments ?? [])
        .map((appointment) => {
          const canceledAt = appointment.canceledAt?.trim() || null;
          const canceledByIdentifier = appointment.canceledByIdentifier?.trim() || null;
          const createdAt = appointment.createdAt ?? new Date().toISOString();
          const currentStatus = normalizeStatus(appointment.currentStatus, canceledAt);
          const ownerIdentifier = appointment.ownerIdentifier?.trim() ?? "";
          const requesterIdentifier = appointment.requesterIdentifier?.trim() ?? "";
          const startsAt = appointment.startsAt ?? "";

          const normalizedAppointment: ApportionAppointment = {
            ...appointment,
            sourceInvitationId: appointment.sourceInvitationId || invitationByAppointmentId.get(appointment.id),
            serviceId: appointment.serviceId?.trim() || "consultation",
            serviceName: appointment.serviceName?.trim() || "Consultation",
            assignedStaffIdentifier: appointment.assignedStaffIdentifier === null ? null : appointment.assignedStaffIdentifier?.trim() || ownerIdentifier,
            bookedSettings: appointment.bookedSettings ? { ...appointment.bookedSettings } : undefined,
            notifications: (appointment.notifications ?? []).map((notification) => ({ ...notification })),
            canceledAt,
            canceledByIdentifier,
            bookedQueuePosition: Number.isFinite(appointment.bookedQueuePosition) ? appointment.bookedQueuePosition : 0,
            createdAt,
            currentStatus,
            history: [],
            id: appointment.id ?? createEntityId("appointment"),
            justAddToList: appointment.justAddToList === true,
            locationAddress: appointment.locationAddress?.trim() || "",
            locationId: appointment.locationId?.trim() || "location-1",
            locationName: appointment.locationName?.trim() || "Location 1",
            messages: [],
            notes: appointment.notes?.trim() || null,
            originalStartsAt: appointment.originalStartsAt?.trim() || undefined,
            ownerIdentifier,
            ownerName: appointment.ownerName?.trim() || null,
            presentInPersonAt: appointment.presentInPersonAt?.trim() || null,
            queueOrder: Number.isFinite(appointment.queueOrder) ? appointment.queueOrder : 0,
            requesterIdentifier,
            requesterName: appointment.requesterName?.trim() || "Registered user",
            requesterPhone: appointment.requesterPhone?.trim() || null,
            serviceDateKey: appointment.serviceDateKey?.trim() || getAppointmentDayKey(startsAt),
            statusUpdatedAt: appointment.statusUpdatedAt?.trim() || canceledAt || createdAt,
            startsAt,
          };

          normalizedAppointment.history = normalizeHistory(appointment.history, normalizedAppointment);
          normalizedAppointment.originalStartsAt ||= originalAppointmentStartsAt(normalizedAppointment);
          normalizedAppointment.messages = normalizeMessages({ ...normalizedAppointment, messages: appointment.messages ?? [] });
          normalizedAppointment.messageReadCursors = { ...(appointment.messageReadCursors ?? {}) };
          normalizedAppointment.messageReadBaselineId = Object.prototype.hasOwnProperty.call(appointment, "messageReadBaselineId") ? appointment.messageReadBaselineId : normalizedAppointment.messages.at(-1)?.id ?? null;

          return normalizedAppointment;
        })
        .filter((appointment) => appointment.ownerIdentifier && appointment.requesterIdentifier && appointment.startsAt),
    ),
  };
}

async function ensureStoreDirectory() {
  await mkdir(path.dirname(STORE_PATH), { recursive: true });
}

let cachedApportionStore: { path: string; rawContent: string; state: ApportionState } | null = null;

async function readState(applyLifecycle = true): Promise<ApportionState> {
  try {
    const rawValue = await readFile(STORE_PATH, "utf8");
    let state: ApportionState;
    let changed = false;

    if (cachedApportionStore && cachedApportionStore.path === STORE_PATH && cachedApportionStore.rawContent === rawValue) {
      state = structuredClone(cachedApportionStore.state);
    } else {
      const parsed = JSON.parse(rawValue) as Partial<ApportionState>;
      state = normalizeState(parsed);
      changed = JSON.stringify(parsed) !== JSON.stringify(state);
    }

    if (applyLifecycle && expireApportionInvitations(state)) changed = true;
    if (applyLifecycle && await applyMissedTransitions(state)) {
      state.appointments = normalizeAppointments(state.appointments);
      changed = true;
    }
    const beforeBrowser = JSON.stringify(state.browserNotificationIntents ?? []);
    reconcileBrowserAppointmentIntents(state);
    if (JSON.stringify(state.browserNotificationIntents ?? []) !== beforeBrowser) changed = true;
    if (changed) {
      await writeState(state);
    } else if (!cachedApportionStore || cachedApportionStore.path !== STORE_PATH || cachedApportionStore.rawContent !== rawValue) {
      cachedApportionStore = { path: STORE_PATH, rawContent: rawValue, state: structuredClone(state) };
    }

    return state;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      const state = normalizeState({});
      await writeState(state);
      return state;
    }

    throw error;
  }
}

async function writeState(state: ApportionState) {
  reconcileBrowserAppointmentIntents(state);
  await mkdir(path.dirname(STORE_PATH), { recursive: true });
  const temporaryPath = `${STORE_PATH}.${createEntityId("write")}.tmp`;
  const serialized = JSON.stringify(state, null, 2);
  try {
    await writeFile(temporaryPath, serialized, "utf8");
    await rename(temporaryPath, STORE_PATH);
    cachedApportionStore = { path: STORE_PATH, rawContent: serialized, state: structuredClone(state) };
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

export async function listApportionAppointmentsForOwner(ownerIdentifier: string) {
  return withAppointmentLock(async () => {
  const state = await readState();

  return state.appointments
    .filter((appointment) => participantIdentifiersMatch(appointment.ownerIdentifier, ownerIdentifier))
    .map((appointment) => appointmentProjection(appointment, ownerIdentifier))
    .sort(compareAppointments);
  });
}

export async function listApportionAppointmentsForRequester(requesterIdentifier: string) {
  return withAppointmentLock(async () => {
  const state = await readState();

  return state.appointments
    .filter((appointment) => participantIdentifiersMatch(appointment.requesterIdentifier, requesterIdentifier))
    .map((appointment) => appointmentProjection(appointment, requesterIdentifier))
    .sort(compareAppointments);
  });
}

export async function listApportionAppointmentsForActor(identifier: string) {
  return withAppointmentLock(async () => {
    const state = await readState();
    const contexts = await getApportionBusinessContexts(state.appointments.map((appointment) => appointment.ownerIdentifier));
    let snapshotsChanged = false;
    const contacts = new Map<string, Awaited<ReturnType<typeof resolveApportionProviderContact>>>();
    for (const appointment of state.appointments) {
      const context = contexts.get(appointment.ownerIdentifier) ?? null;
      if (!appointmentAccessFromContext(appointment, identifier, context).canView) continue;
      if (!Object.prototype.hasOwnProperty.call(appointment, "assignedStaffName") || !appointment.assignedStaffIdentifier && !appointment.assignedStaffPhone) {
        const provider = appointment.assignedStaffIdentifier || appointment.ownerIdentifier;
        if (!contacts.has(provider)) contacts.set(provider, await resolveApportionProviderContact(provider));
        const contact = contacts.get(provider)!;
        appointment.assignedStaffName = contact.name;
        appointment.assignedStaffPhone = contact.phone;
        snapshotsChanged = true;
      }
      if (!appointment.ownerName && context?.branding.instituteName) {
        appointment.ownerName = context.branding.instituteName;
        snapshotsChanged = true;
      }
      if (!appointment.requesterName?.trim() || appointment.requesterName.trim().toLowerCase() === "unregistered") {
        if (!contacts.has(appointment.requesterIdentifier)) {
          contacts.set(appointment.requesterIdentifier, await resolveApportionProviderContact(appointment.requesterIdentifier));
        }
        const requesterContact = contacts.get(appointment.requesterIdentifier)!;
        if (
          requesterContact?.name
          && requesterContact.name.trim()
          && !participantIdentifiersMatch(requesterContact.name, appointment.requesterIdentifier)
          && requesterContact.name.trim().toLowerCase() !== "unregistered"
        ) {
          appointment.requesterName = requesterContact.name.trim();
          snapshotsChanged = true;
        }
      }
    }
    if (snapshotsChanged) await writeState(state);
    const projections = state.appointments.map((appointment) => {
      const access = appointmentAccessFromContext(appointment, identifier, contexts.get(appointment.ownerIdentifier) ?? null);
      return access.canView ? { ...appointmentProjection(appointment, identifier), canManage: access.canManage, canMessage: isActiveStatus(appointment.currentStatus) && (access.isRequester || access.canManage) } : null;
    });
    return projections.filter((entry): entry is NonNullable<typeof entry> => entry !== null).sort(compareAppointments);
  });
}

export async function listApportionSlotCounts(ownerIdentifier: string, locationId?: string, serviceId = "consultation") {
  return withAppointmentLock(async () => {
  const appointments = (await readState()).appointments
    .filter((appointment) => participantIdentifiersMatch(appointment.ownerIdentifier, ownerIdentifier))
    .filter((appointment) => appointment.serviceId === serviceId)
    .filter((appointment) => isActiveStatus(appointment.currentStatus))
    .filter((appointment) => !locationId || appointment.locationId === locationId);

  return Object.values(
    appointments.reduce<Record<string, { count: number; locationId: string; serviceId: string; startsAt: string }>>((counts, appointment) => {
      const key = `${appointment.locationId}::${appointment.startsAt}`;
      counts[key] = counts[key] ?? { count: 0, locationId: appointment.locationId, serviceId, startsAt: appointment.startsAt };
      counts[key].count += 1;
      return counts;
    }, {}),
  );
  });
}

type ApportionAppointmentInput = {
  appointmentsPerSlot?: number;
  serviceId?: string;
  bookedSettings?: ApportionProviderSettings;
  bookedQueuePosition?: number;
  justAddToList?: boolean;
  locationAddress?: string;
  locationId: string;
  locationName: string;
  notes?: string | null;
  ownerIdentifier: string;
  ownerName?: string | null;
  requesterIdentifier: string;
  requesterName: string;
  requesterPhone?: string | null;
  serviceDateKey?: string;
  startsAt: string;
};

export async function createApportionAppointment(input: ApportionAppointmentInput) {
  const appointment = await withAppointmentLock(async () => {
    const state = await readState();
    const created = await buildApportionAppointment(state, input);
    state.appointments.push(created);
    state.appointments = normalizeAppointments(state.appointments);
    await writeState(state);
    return created;
  });
  const isSelfAppointment = participantIdentifiersMatch(appointment.requesterIdentifier, appointment.ownerIdentifier)
    || Boolean(
      appointment.assignedStaffIdentifier
      && participantIdentifiersMatch(appointment.requesterIdentifier, appointment.assignedStaffIdentifier),
    );
  if (!isSelfAppointment) {
    const canSendWhatsApp = await getWhatsAppNotificationPreference({
      identifier: appointment.requesterIdentifier,
    });
    if (canSendWhatsApp) {
      await sendAppointmentBookedWhatsAppNotification(appointment);
    }
  }
  return appointment;
}

export async function reconcileUnregisteredApportionRecordsForUser(input: {
  identifier: string | null | undefined;
  registeredName: string | null | undefined;
}) {
  const identifier = input.identifier?.trim() || "";
  const registeredName = input.registeredName?.trim() || "";
  if (!identifier || !registeredName || registeredName.toLowerCase() === "unregistered") {
    return false;
  }

  return withAppointmentLock(async () => {
    const state = await readState(false);
    let changed = false;

    for (const invitation of state.invitations) {
      if (
        participantIdentifiersMatch(invitation.requesterIdentifier, identifier)
        && (!invitation.requesterName?.trim()
          || invitation.requesterName.trim().toLowerCase() === "unregistered"
          || participantIdentifiersMatch(invitation.requesterName, identifier))
      ) {
        invitation.requesterName = registeredName;
        changed = true;
      }
    }

    for (const appointment of state.appointments) {
      if (
        participantIdentifiersMatch(appointment.requesterIdentifier, identifier)
        && (!appointment.requesterName?.trim()
          || appointment.requesterName.trim().toLowerCase() === "unregistered"
          || participantIdentifiersMatch(appointment.requesterName, identifier))
      ) {
        appointment.requesterName = registeredName;
        changed = true;
      }
    }

    if (changed) {
      await writeState(state);
    }

    return changed;
  });
}

async function buildApportionAppointment(state: ApportionState, input: ApportionAppointmentInput, allowStartedSlot = false, validatedBooking?: Awaited<ReturnType<typeof resolveBookingContext>>) {
  const startsAt = new Date(input.startsAt);

  if (Number.isNaN(startsAt.getTime())) {
    throw new Error("Choose a valid appointment date and time.");
  }

  const ownerIdentifier = input.ownerIdentifier.trim();
  const requesterIdentifier = input.requesterIdentifier.trim();
  const locationId = input.locationId.trim();

  if (!ownerIdentifier || !requesterIdentifier || !locationId) {
    throw new Error("Appointment owner, requester, and location are required.");
  }

  const serviceId = input.serviceId?.trim() || "consultation";
  const booking = validatedBooking ?? await resolveBookingContext(ownerIdentifier, locationId, serviceId);
  if (!allowStartedSlot && !booking.settings.justAddToList && startsAt.getTime() <= Date.now()) {
    throw new Error("Choose a future appointment time.");
  }
  const serviceDateKey = resolveServiceDateKey(input.serviceDateKey, startsAt.toISOString(), allowStartedSlot);
  assertProviderOpenOnDay(booking.context, booking.providerIdentifier, locationId, serviceDateKey);
  const slotCount = state.appointments.filter((appointment) =>
    participantIdentifiersMatch(appointment.ownerIdentifier, ownerIdentifier)
    && appointment.locationId === locationId
    && appointment.serviceId === serviceId
    && isActiveStatus(appointment.currentStatus)
    && appointment.startsAt === startsAt.toISOString(),
  ).length;

  if (!booking.settings.justAddToList && slotCount >= booking.settings.appointmentsPerSlot) {
    throw new Error("This appointment slot is already full.");
  }

  const serviceDay = { ownerIdentifier: booking.context.business.ownerIdentifier, locationId, serviceId, serviceDateKey, startsAt: startsAt.toISOString() };
  const ownerDayAppointments = state.appointments.filter((appointment) => appointmentsShareServiceDay(appointment, serviceDay));
  const activeOwnerDayAppointments = ownerDayAppointments.filter((appointment) => isActiveStatus(appointment.currentStatus));
  const createdAt = new Date().toISOString();
  const bookedQueuePosition = Number.isFinite(input.bookedQueuePosition) && (input.bookedQueuePosition ?? 0) > 0
    ? Math.floor(input.bookedQueuePosition ?? 0)
    : ownerDayAppointments.length + 1;
  const providerContact = await resolveApportionProviderContact(booking.providerIdentifier || booking.context.business.ownerIdentifier);

  const appointment: ApportionAppointment = {
    messageReadCursors: {}, messageReadBaselineId: null,
    serviceId,
    serviceName: booking.service.name,
    assignedStaffIdentifier: booking.service.assignedIdentifier,
    assignedStaffName: providerContact?.name ?? null,
    assignedStaffPhone: providerContact?.phone ?? null,
    bookedSettings: { ...booking.settings },
    notifications: [],
    canceledAt: null,
    canceledByIdentifier: null,
    bookedQueuePosition,
    createdAt,
    currentStatus: "pending",
    history: [createHistoryEntry({
      action: "booked",
      actorIdentifier: requesterIdentifier,
      at: createdAt,
      toStartsAt: startsAt.toISOString(),
    })],
    id: createEntityId("appointment"),
    justAddToList: booking.settings.justAddToList,
    locationAddress: booking.location.address,
    locationId,
    locationLink: booking.location.locationLink?.trim() || null,
    locationName: booking.location.name,
    messages: [],
    notes: input.notes?.trim() || null,
    originalStartsAt: startsAt.toISOString(),
    ...bookingBoundaries({ assignedStaffIdentifier: booking.service.assignedIdentifier, locationId, serviceDateKey, startsAt: startsAt.toISOString() }, booking.context, booking.settings.slotDurationMinutes),
    ownerIdentifier: booking.context.business.ownerIdentifier,
    ownerName: booking.context.branding.instituteName?.trim() || input.ownerName?.trim() || null,
    presentInPersonAt: null,
    queueOrder: activeOwnerDayAppointments.length + 1,
    requesterIdentifier,
    requesterName: input.requesterName.trim() || "Registered user",
    requesterPhone: input.requesterPhone?.trim() || null,
    serviceDateKey,
    statusUpdatedAt: createdAt,
    startsAt: startsAt.toISOString(),
  };
  appointment.messages = normalizeMessages(appointment);
  if (!appointment.justAddToList) appointment.slotExpiresAt = getApportionSlotExpiry(appointment.slotEndsAt!);
  appointment.notifications!.push({
    mobilePushEligible: false,
    id: createEntityId("apportion-notification"), recipientIdentifier: appointment.ownerIdentifier,
    title: "New appointment", body: `A new ${appointment.serviceName || "Consultation"} appointment was booked at ${appointment.locationName}.`,
    url: `/user?section=apportion&appointmentId=${encodeURIComponent(appointment.id)}`, createdAt, deliveredAt: null,
  });

  return appointment;
}

function invitationProjection(invitation: ApportionInvitation, identifier: string): ApportionInvitation {
  return { ...invitation, notifications: invitation.notifications.filter((notification) => matchApportionIdentity(notification.recipientIdentifier, identifier)) };
}

function addInvitationNotifications(invitation: ApportionInvitation, title: string, body: string, timestamp: string) {
  for (const recipientIdentifier of [invitation.ownerIdentifier, invitation.requesterIdentifier]) {
    invitation.notifications.push({ id: createEntityId("apportion-notification"), recipientIdentifier, title, body,
      url: `/user?section=apportion&invitationId=${encodeURIComponent(invitation.id)}`, createdAt: timestamp, deliveredAt: null });
  }
}

function expireApportionInvitations(state: ApportionState) {
  let changed = false;
  const timestamp = new Date().toISOString();
  for (const invitation of state.invitations) {
    if (invitation.status !== "pending" || Date.now() < new Date(invitation.expiresAt).getTime()) continue;
    invitation.status = "expired";
    invitation.statusUpdatedAt = timestamp;
    addInvitationNotifications(invitation, "Appointment invitation expired", `${invitation.serviceName} at ${invitation.locationName}: the acceptance deadline has passed.`, timestamp);
    changed = true;
  }
  return changed;
}

async function validateInvitationOccurrence(ownerIdentifier: string, locationId: string, serviceId: string, occurrence: { serviceDateKey: string; startsAt: string }, allowPastDay = false, savedSettings?: ApportionProviderSettings, ownerContext?: ApportionBusinessContext) {
  const booking = await resolveBookingContext(ownerIdentifier, locationId, serviceId, false, ownerContext);
  if (savedSettings) booking.settings = { ...booking.settings, slotDurationMinutes: savedSettings.slotDurationMinutes, justAddToList: savedSettings.justAddToList };
  const startsAt = new Date(occurrence.startsAt);
  if (Number.isNaN(startsAt.getTime())) throw new Error("Choose a valid appointment date and time.");
  const serviceDateKey = resolveServiceDateKey(occurrence.serviceDateKey, startsAt.toISOString(), allowPastDay);
  assertProviderOpenOnDay(booking.context, booking.providerIdentifier, locationId, serviceDateKey);
  const master = resolveAppointmentLocationSchedule(booking.context.branding, locationId, serviceDateKey);
  if (!master) throw new Error("This address is unavailable on this day.");
  const membership = booking.providerIdentifier ? booking.context.memberships.find((entry) => entry.locationId === locationId
    && matchApportionIdentity(entry.ownerIdentifier, booking.context.business.ownerIdentifier)
    && matchApportionIdentity(entry.providerIdentifier, booking.providerIdentifier!)) : undefined;
  const provider = membership ? resolveAppointmentLocationSchedule({ ...booking.context.branding,
    appointmentLocations: [{ ...booking.location, ...membership }], appointmentDateOverrides: { closedDateKeys: [], openedDateKeys: [] },
    appointmentDateHoursOverrides: [], appointmentWeeklyHoursOverrides: [],
  }, locationId, serviceDateKey) : master;
  if (!provider) throw new Error("Provider unavailable on this day.");
  const weekday = new Date(`${serviceDateKey}T00:00:00Z`).getUTCDay();
  const masterIntervals = getApportionWeeklyIntervals({ dailyHours: [{ weekday, workingHours: master.workingHours, workingHoursSecondWindow: master.workingHoursSecondWindow }] });
  const providerIntervals = getApportionWeeklyIntervals({ dailyHours: [{ weekday, workingHours: provider.workingHours, workingHoursSecondWindow: provider.workingHoursSecondWindow }] });
  const effectiveIntervals = intersectApportionWeeklyIntervals(
    getApportionWeeklyIntervals({ dailyHours: [{ weekday: 0, workingHours: provider.workingHours, workingHoursSecondWindow: provider.workingHoursSecondWindow }] }),
    getApportionWeeklyIntervals({ dailyHours: [{ weekday: 0, workingHours: master.workingHours, workingHoursSecondWindow: master.workingHoursSecondWindow }] }),
  );
  if (!effectiveIntervals.length) throw new Error("Provider hours are outside the business schedule.");
  if (!booking.settings.justAddToList) {
    validateAppointmentLocationSlot({ location: provider, serviceDateKey, startsAt: startsAt.toISOString(), slotDurationMinutes: booking.settings.slotDurationMinutes });
    const day = new Date(`${serviceDateKey}T00:00:00+05:30`);
    const startMinute = (weekday * 1440 + (startsAt.getTime() - day.getTime()) / 60_000) % 10080;
    const endMinute = startMinute + booking.settings.slotDurationMinutes;
    const segments = [{ start: startMinute, end: Math.min(endMinute, 10080) }, ...(endMinute > 10080 ? [{ start: 0, end: endMinute - 10080 }] : [])];
    if (!segments.every((segment) => masterIntervals.some((interval) => interval.startMinute <= segment.start && interval.endMinute >= segment.end))) {
      throw new Error("Choose a slot within the current business hours.");
    }
  }
  return { booking, effectiveIntervals };
}

function estimateInvitationQueueStart(state: ApportionState, invitation: ApportionInvitation, occurrence: ApportionInvitation["occurrences"][number], validated: Awaited<ReturnType<typeof validateInvitationOccurrence>>) {
  const activeCount = state.appointments.filter((entry) => matchApportionIdentity(entry.ownerIdentifier, invitation.ownerIdentifier)
    && entry.locationId === invitation.locationId && entry.serviceId === invitation.serviceId
    && entry.serviceDateKey === occurrence.serviceDateKey && isActiveStatus(entry.currentStatus)).length;
  const { slotDurationMinutes, appointmentsPerSlot } = validated.booking.settings;
  let remaining = Math.ceil(activeCount / Math.max(1, appointmentsPerSlot)) * slotDurationMinutes;
  const dayStart = new Date(`${occurrence.serviceDateKey}T00:00:00+05:30`).getTime();
  for (const interval of validated.effectiveIntervals) {
    const start = Math.max(dayStart + interval.startMinute * 60_000, Date.now());
    const end = dayStart + interval.endMinute * 60_000;
    const available = Math.max(0, (end - start) / 60_000);
    if (remaining + slotDurationMinutes <= available) return new Date(start + remaining * 60_000).toISOString();
    remaining = Math.max(0, remaining - available);
  }
  throw new ApportionInvitationError("No queue appointment fits within the current working hours.");
}

export async function listApportionInvitationsForActor(identifier: string) {
  return withAppointmentLock(async () => {
    const state = await readState();
    let changed = false;
    const hasUnregistered = state.invitations.some(
      (inv) =>
        (matchApportionIdentity(inv.ownerIdentifier, identifier) || matchApportionIdentity(inv.requesterIdentifier, identifier))
        && (!inv.requesterName?.trim() || inv.requesterName.trim().toLowerCase() === "unregistered"),
    );
    if (hasUnregistered) {
      for (const inv of state.invitations) {
        if (!inv.requesterName?.trim() || inv.requesterName.trim().toLowerCase() === "unregistered") {
          const contact = await resolveApportionProviderContact(inv.requesterIdentifier);
          if (contact?.name && contact.name.trim() && !participantIdentifiersMatch(contact.name, inv.requesterIdentifier) && contact.name.trim().toLowerCase() !== "unregistered") {
            inv.requesterName = contact.name.trim();
            changed = true;
          }
        }
      }
      if (changed) {
        await writeState(state);
      }
    }
    return state.invitations
      .filter((invitation) => matchApportionIdentity(invitation.ownerIdentifier, identifier) || matchApportionIdentity(invitation.requesterIdentifier, identifier))
      .map((invitation) => invitationProjection(invitation, identifier))
      .sort((first, second) => second.createdAt.localeCompare(first.createdAt));
  });
}

// One row per invitation sent to a number that has not signed up yet; sign-up renames the requester and the row drops out.
export async function listUnregisteredInvitedNumbers() {
  const state = await withAppointmentLock(() => readState(false));
  const contacts = new Map<string, Awaited<ReturnType<typeof resolveApportionProviderContact>> | null>();
  const rows = [];

  for (const invitation of state.invitations) {
    const requesterName = invitation.requesterName?.trim() ?? "";
    const isUnregistered = !requesterName
      || requesterName.toLowerCase() === "unregistered"
      || participantIdentifiersMatch(requesterName, invitation.requesterIdentifier);

    if (!isUnregistered || (invitation.status !== "pending" && invitation.status !== "accepted")) {
      continue;
    }

    if (!contacts.has(invitation.ownerIdentifier)) {
      // The inviter's name is optional; a directory failure must not hide the invited numbers.
      contacts.set(invitation.ownerIdentifier, await resolveApportionProviderContact(invitation.ownerIdentifier).catch(() => null));
    }

    rows.push({
      id: invitation.id,
      invitedAt: invitation.createdAt,
      invitedByIdentifier: invitation.ownerIdentifier,
      invitedByName: contacts.get(invitation.ownerIdentifier)?.name?.trim() || null,
      phoneNumber: invitation.requesterIdentifier,
    });
  }

  return rows.sort((first, second) => second.invitedAt.localeCompare(first.invitedAt));
}

export async function createApportionInvitation(input: {
  actorIdentifier: string; ownerIdentifier: string; serviceId: string; locationId: string;
  requesterIdentifier: string; requesterName: string; requesterPhone?: string | null; notes?: string | null;
  occurrences: Array<{ serviceDateKey: string; startsAt: string }>;
  recurrence?: ApportionRecurrence | null;
  recurrenceStartDateKey?: string;
  // Books the appointments immediately; the invitee can still decline and the owner can cancel.
  autoAccept?: boolean;
}) {
  return withAppointmentLock(async () => {
    const state = await readState();
    if (!input.actorIdentifier?.trim() || !input.ownerIdentifier?.trim() || !input.requesterIdentifier?.trim()) throw new ApportionInvitationError("Owner and registered requester are required.");
    if (!matchApportionIdentity(input.actorIdentifier, input.ownerIdentifier)) throw new ApportionInvitationError("Only the business owner can invite a requester.", 403);
    if (matchApportionIdentity(input.requesterIdentifier, input.ownerIdentifier)) throw new ApportionInvitationError("Use normal booking for your own appointment.");
    if (!Array.isArray(input.occurrences) || !input.occurrences.length || input.occurrences.length > (input.recurrence?.durationCount !== undefined ? 186 : 6)) throw new ApportionInvitationError(input.recurrence?.durationCount !== undefined ? "Choose valid bounded appointment occurrences." : "Choose one to six total occurrences.");
    const occurrences: ApportionInvitation["occurrences"] = [];
    let snapshot: Awaited<ReturnType<typeof resolveBookingContext>> | undefined;
    for (const occurrence of input.occurrences) {
      const { booking } = await validateInvitationOccurrence(input.ownerIdentifier, input.locationId, input.serviceId, occurrence, false, snapshot?.settings, snapshot?.context);
      if (input.recurrence?.mode === "monthly") {
        const weekday = new Date(`${occurrence.serviceDateKey}T00:00:00Z`).getUTCDay();
        const hours = resolveApportionDailySchedule(booking.location)[weekday];
        if (!hours.workingHours && !hours.workingHoursSecondWindow) throw new ApportionInvitationError("Monthly occurrences cannot fall on a weekly off day.");
      }
      snapshot ??= booking;
      const startsAt = new Date(occurrence.startsAt).toISOString();
      if (occurrences.some((entry) => entry.serviceDateKey === occurrence.serviceDateKey)) throw new ApportionInvitationError("Choose distinct service days.");
      occurrences.push({ serviceDateKey: occurrence.serviceDateKey, startsAt,
        slotEndsAt: new Date(new Date(startsAt).getTime() + booking.settings.slotDurationMinutes * 60_000).toISOString() });
    }
    occurrences.sort((first, second) => first.startsAt.localeCompare(second.startsAt));
    if (new Date(occurrences[0].slotEndsAt).getTime() <= Date.now()) throw new ApportionInvitationError("The first appointment slot has already ended.");
    const booking = snapshot!;
    const recurringMembership = booking.context.memberships.find((entry) => entry.locationId === input.locationId
      && booking.providerIdentifier && matchApportionIdentity(entry.providerIdentifier, booking.providerIdentifier));
    assertApportionRecurringWeekdays(input.recurrence, [booking.location, ...(recurringMembership ? [recurringMembership] : [])]);
    if (input.recurrence?.durationCount !== undefined) {
      const horizon = new Date(`${getAppointmentDayKey(new Date().toISOString())}T00:00:00Z`);
      horizon.setUTCMonth(horizon.getUTCMonth() + 6);
      const planned = planApportionDateKeys(input.recurrenceStartDateKey ?? "", input.recurrence, (dateKey) => {
        try {
          assertProviderOpenOnDay(booking.context, booking.providerIdentifier, input.locationId, dateKey);
          const master = resolveAppointmentLocationSchedule(booking.context.branding, input.locationId, dateKey);
          const membership = booking.context.memberships.find((entry) => entry.locationId === input.locationId && booking.providerIdentifier && matchApportionIdentity(entry.providerIdentifier, booking.providerIdentifier));
          const provider = membership ? resolveAppointmentLocationSchedule({ ...booking.context.branding, appointmentLocations: [{ ...booking.location, ...membership }], appointmentDateOverrides: { closedDateKeys: [], openedDateKeys: [] }, appointmentDateHoursOverrides: [], appointmentWeeklyHoursOverrides: [] }, input.locationId, dateKey) : master;
          if (!master || !provider) return false;
          if (input.recurrence?.mode === "monthly") {
            const weekday = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
            const hours = resolveApportionDailySchedule(booking.location)[weekday];
            if (!hours.workingHours && !hours.workingHoursSecondWindow) return false;
          }
          const active = state.appointments.filter((entry) => matchApportionIdentity(entry.ownerIdentifier, input.ownerIdentifier)
            && entry.locationId === input.locationId && entry.serviceId === input.serviceId
            && entry.serviceDateKey === dateKey && isActiveStatus(entry.currentStatus));
          if (!booking.settings.justAddToList) {
            const first = new Date(input.occurrences[0].startsAt).getTime() - new Date(`${input.occurrences[0].serviceDateKey}T00:00:00+05:30`).getTime();
            const startsAt = new Date(new Date(`${dateKey}T00:00:00+05:30`).getTime() + first).toISOString();
            validateAppointmentLocationSlot({ location: provider, serviceDateKey: dateKey, startsAt, slotDurationMinutes: booking.settings.slotDurationMinutes });
            validateAppointmentLocationSlot({ location: master, serviceDateKey: dateKey, startsAt, slotDurationMinutes: booking.settings.slotDurationMinutes });
            if (active.filter((entry) => entry.startsAt === startsAt).length >= booking.settings.appointmentsPerSlot) return false;
          } else {
            const intervals = intersectApportionWeeklyIntervals(
              getApportionWeeklyIntervals({ dailyHours: [{ weekday: 0, workingHours: master.workingHours, workingHoursSecondWindow: master.workingHoursSecondWindow }] }),
              getApportionWeeklyIntervals({ dailyHours: [{ weekday: 0, workingHours: provider.workingHours, workingHoursSecondWindow: provider.workingHoursSecondWindow }] }),
            );
            const day = new Date(`${dateKey}T00:00:00+05:30`).getTime();
            const available = intervals.reduce((total, interval) => total + Math.max(0, day + interval.endMinute * 60_000 - Math.max(Date.now(), day + interval.startMinute * 60_000)) / 60_000, 0);
            if ((Math.ceil(active.length / booking.settings.appointmentsPerSlot) + 1) * booking.settings.slotDurationMinutes > available) return false;
          }
          return true;
        } catch { return false; }
      }, horizon.toISOString().slice(0, 10));
      if (planned.join() !== occurrences.map((entry) => entry.serviceDateKey).sort().join()) throw new ApportionInvitationError("Occurrences must match the selected duration and working dates.");
    }
    const timestamp = new Date().toISOString();
    const providerContact = await resolveApportionProviderContact(booking.providerIdentifier || booking.context.business.ownerIdentifier);
    const invitation: ApportionInvitation = {
      assignedStaffIdentifier: booking.providerIdentifier,
      assignedStaffName: providerContact?.name ?? null, assignedStaffPhone: providerContact?.phone ?? null,
      recurrence: input.recurrence ? structuredClone(input.recurrence) : null, recurrenceStartDateKey: input.recurrenceStartDateKey,
      id: createEntityId("apportion-invitation"), status: "pending", ownerIdentifier: booking.context.business.ownerIdentifier,
      creatorIdentifier: input.actorIdentifier.trim(), requesterIdentifier: input.requesterIdentifier.trim(), requesterName: input.requesterName.trim() || "Registered user",
      requesterPhone: input.requesterPhone?.trim() || null, ownerName: booking.context.branding.instituteName || null,
      serviceId: booking.service.id, serviceName: booking.service.name, locationId: booking.location.id, locationName: booking.location.name,
      locationAddress: booking.location.address, locationLink: booking.location.locationLink?.trim() || null, notes: input.notes?.trim() || null, createdAt: timestamp, statusUpdatedAt: timestamp,
      expiresAt: occurrences[0].slotEndsAt, occurrences, appointmentIds: [], notifications: [], bookedSettings: { ...booking.settings },
    };
    state.invitations.push(invitation);
    if (input.autoAccept) {
      await acceptInvitationIntoState(state, invitation, input.actorIdentifier, timestamp);
      invitation.status = "accepted";
      addInvitationNotifications(invitation, "Appointment invitation accepted", `${invitation.serviceName} at ${invitation.locationName}: ${occurrences.length} appointment(s) booked and accepted.`, timestamp);
    } else {
      addInvitationNotifications(invitation, "Appointment invitation", `${invitation.serviceName} at ${invitation.locationName}: ${occurrences.length} appointment(s) awaiting acceptance.`, timestamp);
    }
    await writeState(state);
    return { invitation, projected: invitationProjection(invitation, input.actorIdentifier) };
  }).then(async ({ invitation, projected }) => {
    const canSendWhatsApp = await getWhatsAppNotificationPreference({
      identifier: invitation.creatorIdentifier || invitation.ownerIdentifier,
    });
    if (canSendWhatsApp) {
      await sendAppointmentInvitationWhatsAppNotification(invitation);
    }
    return projected;
  });
}

async function acceptInvitationIntoState(state: ApportionState, invitation: ApportionInvitation, actorIdentifier: string, timestamp: string) {
  const ownerContext = await getApportionBusinessContext(invitation.ownerIdentifier);
  if (!ownerContext) throw new ApportionInvitationError("Appointment business is unavailable.");
  const staged: ApportionState = { ...state, appointments: [...state.appointments] };
  const appointments: ApportionAppointment[] = [];
  for (const occurrence of invitation.occurrences) {
    const validated = await validateInvitationOccurrence(invitation.ownerIdentifier, invitation.locationId, invitation.serviceId, occurrence, true, invitation.bookedSettings, ownerContext);
    if (staged.appointments.some((entry) => appointmentsShareServiceDay(entry, { ...occurrence, ...invitation })
      && matchApportionIdentity(entry.requesterIdentifier, invitation.requesterIdentifier) && entry.currentStatus !== "cancelled" && entry.currentStatus !== "rejected")) {
      throw new ApportionInvitationError("The requester already has an appointment for this service day.");
    }
    const startsAt = validated.booking.settings.justAddToList ? estimateInvitationQueueStart(staged, invitation, occurrence, validated) : occurrence.startsAt;
    const appointment = await buildApportionAppointment(staged, { ...invitation, ...occurrence, startsAt }, true, validated.booking);
    appointment.sourceInvitationId = invitation.id;
    appointment.notifications = [];
    staged.appointments.push(appointment);
    appointments.push(appointment);
  }
  for (const appointment of appointments) {
    const { controllerIdentifier } = appointmentAccessFromContext(appointment, actorIdentifier, ownerContext);
    addAppointmentNotifications(appointment, "Appointment booked", `${appointment.serviceName} at ${appointment.locationName} on ${appointment.serviceDateKey}: invitation accepted.`, timestamp, controllerIdentifier);
  }
  state.appointments = normalizeAppointments(staged.appointments);
  invitation.appointmentIds = appointments.map((appointment) => appointment.id);
}

function cancelInvitationAppointments(state: ApportionState, invitation: ApportionInvitation, actorIdentifier: string, reason: string, timestamp: string) {
  for (const appointment of state.appointments) {
    if (!invitation.appointmentIds.includes(appointment.id) || !isActiveStatus(appointment.currentStatus)) continue;
    appointment.canceledAt = timestamp;
    appointment.canceledByIdentifier = actorIdentifier;
    appointment.currentStatus = "cancelled";
    appointment.statusUpdatedAt = timestamp;
    appointment.presentInPersonAt = null;
    appointment.history.push(createHistoryEntry({ action: "cancelled", actorIdentifier, at: timestamp, toStartsAt: appointment.startsAt, note: reason }));
    appointment.messages.push({ id: createEntityId("message"), authorIdentifier: actorIdentifier, createdAt: timestamp, body: `Cancellation reason: ${reason}` });
  }
}

export async function respondToApportionInvitation(input: { actorIdentifier: string; actorDisplayName?: string | null; invitationId: string; action: "accept" | "decline" | "cancel"; reason?: string }) {
  return withAppointmentLock(async () => {
    if (!["accept", "decline", "cancel"].includes(input.action)) throw new ApportionInvitationError("Choose a valid invitation action.");
    const state = await readState();
    const invitation = state.invitations.find((entry) => entry.id === input.invitationId);
    if (!invitation) throw new ApportionInvitationError("Invitation not found.");
    const authorized = matchApportionIdentity(input.actorIdentifier, input.action === "cancel" ? invitation.ownerIdentifier : invitation.requesterIdentifier);
    if (!authorized) throw new ApportionInvitationError(input.action === "cancel" ? "Only the owner can cancel this invitation." : "Only the target requester can respond to this invitation.", 403);
    const wasAccepted = invitation.status === "accepted";
    const reason = input.action === "cancel"
      ? cancellationReason(input.reason)
      : input.action === "decline" && wasAccepted
        ? (input.reason?.trim() ? cancellationReason(input.reason) : "Declined by the invitee")
        : null;
    const nextStatus = input.action === "accept" ? "accepted" : input.action === "decline" ? "declined" : "cancelled";
    if (invitation.status === nextStatus) return { invitation: invitationProjection(invitation, input.actorIdentifier), appointmentIds: [...invitation.appointmentIds] };
    if (input.action === "accept" ? invitation.status !== "pending" : invitation.status !== "pending" && !wasAccepted) {
      throw new ApportionInvitationError(input.action === "accept" ? "This invitation is no longer pending." : "This invitation can no longer be changed.");
    }
    const timestamp = new Date().toISOString();
    if (
      input.actorDisplayName?.trim()
      && input.action !== "cancel"
      && (!invitation.requesterName?.trim() || invitation.requesterName.trim().toLowerCase() === "unregistered")
    ) {
      invitation.requesterName = input.actorDisplayName.trim();
    }
    if (input.action === "accept") {
      await acceptInvitationIntoState(state, invitation, input.actorIdentifier, timestamp);
    } else if (wasAccepted && reason) {
      cancelInvitationAppointments(state, invitation, input.actorIdentifier.trim(), reason, timestamp);
    }
    invitation.status = nextStatus;
    invitation.statusUpdatedAt = timestamp;
    if (reason) {
      invitation.canceledByIdentifier = input.actorIdentifier.trim();
      invitation.messages ??= [];
      invitation.messages.push({ id: createEntityId("message"), authorIdentifier: input.actorIdentifier.trim(), createdAt: timestamp, body: `${input.action === "cancel" ? "Cancellation" : "Decline"} reason: ${reason}` });
    }
    addInvitationNotifications(invitation, `Appointment invitation ${nextStatus}`, `${invitation.serviceName} at ${invitation.locationName}: invitation ${nextStatus}.`, timestamp);
    await writeState(state);
    if (wasAccepted && reason) {
      const firstCancelled = state.appointments.find((entry) => invitation.appointmentIds.includes(entry.id) && entry.currentStatus === "cancelled");
      if (firstCancelled) void notifyAppointmentCancelled(firstCancelled, input.action === "decline", reason);
    }
    return { invitation: invitationProjection(invitation, input.actorIdentifier), appointmentIds: [...invitation.appointmentIds] };
  });
}

function getLatestInPersonAppointment(state: ApportionState, ownerIdentifier: string, locationId: string, serviceDateKey: string, serviceId: string, excludedAppointmentId?: string) {
  const serviceDay = { ownerIdentifier, locationId, serviceDateKey, serviceId, startsAt: "" };

  return state.appointments
    .filter((appointment) => appointmentsShareServiceDay(appointment, serviceDay))
    .filter((appointment) => appointment.id !== excludedAppointmentId)
    .filter((appointment) => isActiveStatus(appointment.currentStatus))
    .sort(compareQueueOrder)[0] ?? null;
}

function reindexOwnerDayQueue(state: ApportionState, ownerIdentifier: string, locationId: string, serviceDateKey: string, serviceId: string) {
  const serviceDay = { ownerIdentifier, locationId, serviceDateKey, serviceId, startsAt: "" };

  state.appointments
    .filter((appointment) => appointmentsShareServiceDay(appointment, serviceDay))
    .filter((appointment) => isActiveStatus(appointment.currentStatus))
    .sort(compareQueueOrder)
    .forEach((appointment, index) => {
      appointment.queueOrder = index + 1;
    });
}

export async function updateApportionAppointment(input: {
  action: "cancel" | "done" | "present-in-person" | "push-back" | "reject" | "reschedule" | "send-message" | "mark-read";
  actorIdentifier: string;
  appointmentsPerSlot?: number;
  appointmentId: string;
  nextServiceDateKey?: string;
  nextStartsAt?: string;
  notes?: string | null;
  message?: string;
  lastMessageId?: string;
  requesterOnly?: boolean;
  reason?: string;
}) {
  return withAppointmentLock(async () => {
  const actorIdentifier = input.actorIdentifier.trim();
  const appointmentId = input.appointmentId.trim();

  if (!actorIdentifier || !appointmentId) {
    throw new Error("Appointment and signed-in user are required.");
  }

  const state = await readState();
  const appointment = state.appointments.find((entry) => entry.id === appointmentId);

  if (!appointment) {
    throw new Error("Appointment not found.");
  }

  const { canManage, canView, isRequester, controllerIdentifier } = await resolveApportionAppointmentAccess(appointment, actorIdentifier);

  if (input.action === "mark-read") {
    if (!canView) throw new Error("You can only read your own appointments.");
    const displayedIndex = appointment.messages.findIndex((message) => message.id === input.lastMessageId);
    if (displayedIndex < 0) throw new Error("Choose a displayed message to acknowledge.");
    appointment.messageReadCursors ??= {};
    const key = Object.keys(appointment.messageReadCursors).find((identifier) => matchApportionIdentity(identifier, actorIdentifier)) ?? actorIdentifier;
    const previousId = appointment.messageReadCursors[key] ?? appointment.messageReadBaselineId;
    const previousIndex = appointment.messages.findIndex((message) => message.id === previousId);
    if (displayedIndex > previousIndex) {
      appointment.messageReadCursors[key] = appointment.messages[displayedIndex].id;
      await writeState(state);
    }
    return { appointment: appointmentProjection(appointment, actorIdentifier), nextInPersonAppointment: null };
  }

  if (!canManage && !isRequester) {
    throw new Error("You can only update your own appointments.");
  }

  const timestamp = new Date().toISOString();

  if (input.action === "send-message") {
    if (!canManage && !isRequester) throw new Error("Only the requester or current controller can send a message.");
    if (!isActiveStatus(appointment.currentStatus)) throw new Error("Messages are closed for this appointment.");
    const body = input.message?.trim() ?? "";
    if (!body || body.length > 2000 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(body)) {
      throw new Error("Enter a message of 1 to 2000 characters without control characters.");
    }
    appointment.messages.push({ id: createEntityId("message"), authorIdentifier: actorIdentifier, createdAt: timestamp, body });
    await writeState(state);
    return { appointment: appointmentProjection(appointment, actorIdentifier), nextInPersonAppointment: null };
  } else if (input.action === "cancel") {
    if (!isRequester && !canManage) throw new Error("Only the requester or current controller can cancel this appointment.");
    const reason = cancellationReason(input.reason);

    if (appointment.currentStatus === "cancelled" && appointment.canceledByIdentifier
      && participantIdentifiersMatch(appointment.canceledByIdentifier, actorIdentifier)) {
      return { appointment: appointmentProjection(appointment, actorIdentifier), nextInPersonAppointment: null };
    }

    if (!isActiveStatus(appointment.currentStatus)) {
      throw new Error("This appointment is no longer active.");
    }

    appointment.canceledAt = timestamp;
    appointment.canceledByIdentifier = actorIdentifier;
    appointment.currentStatus = "cancelled";
    appointment.statusUpdatedAt = timestamp;
    appointment.presentInPersonAt = null;
    appointment.history.push(createHistoryEntry({
      action: "cancelled",
      actorIdentifier,
      at: timestamp,
      toStartsAt: appointment.startsAt,
      note: reason,
    }));
    appointment.messages.push({ id: createEntityId("message"), authorIdentifier: actorIdentifier, createdAt: timestamp, body: `Cancellation reason: ${reason}` });
  } else if (input.action === "present-in-person") {
    if (!canManage) {
      throw new Error("Only the current controller can mark a user present in person.");
    }

    if (!isActiveStatus(appointment.currentStatus)) {
      throw new Error("Only active appointments can be marked present.");
    }

    appointment.currentStatus = !appointment.justAddToList && appointment.slotEndsAt && Date.now() >= new Date(appointment.slotEndsAt).getTime() ? "delayed" : "present-in-person";
    appointment.presentInPersonAt = timestamp;
    appointment.statusUpdatedAt = timestamp;
    appointment.history.push(createHistoryEntry({
      action: "present-in-person",
      actorIdentifier,
      at: timestamp,
      toStartsAt: appointment.startsAt,
    }));
  } else if (input.action === "done") {
    if (!canManage) {
      throw new Error("Only the current controller can mark an appointment done.");
    }

    if (!isActiveStatus(appointment.currentStatus)) {
      throw new Error("Only active appointments can be marked done.");
    }

    appointment.currentStatus = "done";
    appointment.presentInPersonAt = null;
    appointment.statusUpdatedAt = timestamp;
    appointment.history.push(createHistoryEntry({
      action: "done",
      actorIdentifier,
      at: timestamp,
      toStartsAt: appointment.startsAt,
    }));
  } else if (input.action === "push-back") {
    if (!canManage) {
      throw new Error("Only the current controller can push back an appointment.");
    }

    if (!isActiveStatus(appointment.currentStatus)) {
      throw new Error("Only active appointments can be pushed back.");
    }
    if (!appointment.justAddToList) throw new Error("Slot appointments cannot be moved into a queue.");

    const activeAppointments = state.appointments
      .filter((entry) => appointmentsShareServiceDay(entry, appointment))
      .filter((entry) => isActiveStatus(entry.currentStatus))
      .sort(compareQueueOrder);
    const currentIndex = activeAppointments.findIndex((entry) => entry.id === appointment.id);

    if (currentIndex === -1) {
      throw new Error("Appointment queue could not be updated.");
    }

    const remainingAppointments = activeAppointments.filter((entry) => entry.id !== appointment.id);
    const targetIndex = Math.min(remainingAppointments.length, currentIndex + 4);
    remainingAppointments.splice(targetIndex, 0, appointment);
    remainingAppointments.forEach((entry, index) => {
      entry.queueOrder = index + 1;
    });

    appointment.currentStatus = "pushed-back";
    appointment.presentInPersonAt = null;
    appointment.statusUpdatedAt = timestamp;
    appointment.history.push(createHistoryEntry({
      action: "pushed-back",
      actorIdentifier,
      at: timestamp,
      toStartsAt: appointment.startsAt,
      note: "Moved back in queue",
    }));
  } else if (input.action === "reject") {
    if (!canManage) {
      throw new Error("Only the current controller can reject an appointment.");
    }

    if (!isActiveStatus(appointment.currentStatus)) {
      throw new Error("Only active appointments can be rejected.");
    }
    if (!appointment.justAddToList) throw new Error("Absent is available only for queue appointments.");

    moveToQueue(state, appointment, timestamp, actorIdentifier, "rejected");
    addAppointmentNotifications(appointment, "Appointment moved back", `${appointment.serviceName || "Consultation"} at ${appointment.locationName}: marked absent and moved in the service-day queue.`, timestamp, controllerIdentifier);
  } else {
    if (!isRequester) {
      throw new Error("Only the requester can reschedule an appointment.");
    }

    if (!isActiveStatus(appointment.currentStatus)) {
      throw new Error("Only active future appointments can be rescheduled.");
    }

    if (new Date(appointment.startsAt).getTime() <= Date.now()) {
      throw new Error("Only future appointments can be rescheduled.");
    }

    const nextStartsAt = new Date(input.nextStartsAt ?? "");

    if (Number.isNaN(nextStartsAt.getTime()) || nextStartsAt.getTime() <= Date.now()) {
      throw new Error("Choose a valid future appointment time.");
    }

    if (appointment.justAddToList) throw new Error("Queue appointments cannot be rescheduled.");
    const booking = await resolveBookingContext(appointment.ownerIdentifier, appointment.locationId, appointment.serviceId || "consultation", true);
    const nextServiceDateKey = resolveServiceDateKey(input.nextServiceDateKey, nextStartsAt.toISOString());
    assertProviderOpenOnDay(booking.context, booking.providerIdentifier, appointment.locationId, nextServiceDateKey);
    const slotCount = state.appointments.filter((entry) =>
      entry.id !== appointment.id
      && participantIdentifiersMatch(entry.ownerIdentifier, appointment.ownerIdentifier)
      && entry.locationId === appointment.locationId
      && entry.serviceId === appointment.serviceId
      && isActiveStatus(entry.currentStatus)
      && entry.startsAt === nextStartsAt.toISOString(),
    ).length;

    if (slotCount >= (appointment.bookedSettings?.appointmentsPerSlot ?? booking.settings.appointmentsPerSlot)) {
      throw new Error("This appointment slot is already full.");
    }

    const previousStartsAt = appointment.startsAt;
    appointment.startsAt = nextStartsAt.toISOString();
    appointment.serviceDateKey = nextServiceDateKey;
    Object.assign(appointment, bookingBoundaries(appointment, booking.context, appointment.bookedSettings?.slotDurationMinutes ?? booking.settings.slotDurationMinutes));
    appointment.slotExpiresAt = getApportionSlotExpiry(appointment.slotEndsAt!);
    appointment.currentStatus = "pending";
    appointment.presentInPersonAt = null;
    appointment.statusUpdatedAt = timestamp;
    appointment.history.push(createHistoryEntry({
      action: "rescheduled",
      actorIdentifier,
      at: timestamp,
      fromStartsAt: previousStartsAt,
      note: input.notes,
      toStartsAt: appointment.startsAt,
    }));

    const sameDayAppointments = state.appointments
      .filter((entry) => entry.id !== appointment.id)
      .filter((entry) => appointmentsShareServiceDay(entry, appointment))
      .filter((entry) => isActiveStatus(entry.currentStatus))
      .sort(compareQueueOrder);
    appointment.queueOrder = sameDayAppointments.length + 1;
  }

  reindexOwnerDayQueue(state, appointment.ownerIdentifier, appointment.locationId, appointment.serviceDateKey, appointment.serviceId || "consultation");
  state.appointments = normalizeAppointments(state.appointments);
  await writeState(state);

  if (input.action === "cancel") {
    void notifyAppointmentCancelled(appointment, isRequester && !canManage, input.reason?.trim() || "Cancelled");
  }

  return {
    appointment,
    nextInPersonAppointment: (input.action === "done" || input.action === "push-back")
      ? getLatestInPersonAppointment(state, appointment.ownerIdentifier, appointment.locationId, appointment.serviceDateKey, appointment.serviceId || "consultation", appointment.id)
      : null,
  };
  });
}

export async function cancelApportionAppointment(input: {
  actorIdentifier: string;
  appointmentId: string;
  reason?: string;
}) {
  const result = await updateApportionAppointment({
    action: "cancel",
    actorIdentifier: input.actorIdentifier,
    appointmentId: input.appointmentId,
    reason: input.reason,
  });

  return result.appointment;
}

export async function applyApportionAddressOptOut(ownerIdentifier: string, locationId: string, providerIdentifier: string, optedOutDateKey?: string, optedOutAt?: string) {
  return withAppointmentLock(async () => {
    const state = await readState(false);
    const timestamp = new Date().toISOString();
    const changed: ApportionAppointment[] = [];
    for (const appointment of state.appointments) {
      if (!participantIdentifiersMatch(appointment.ownerIdentifier, ownerIdentifier)
        || appointment.locationId !== locationId
        || !appointment.assignedStaffIdentifier
        || !participantIdentifiersMatch(appointment.assignedStaffIdentifier, providerIdentifier)
        || (optedOutAt && appointment.createdAt > optedOutAt)
        || appointment.managementTransferred) continue;
      appointment.managementTransferred = true;
      if (isActiveStatus(appointment.currentStatus)) {
        const { controllerIdentifier } = await resolveApportionAppointmentAccess(appointment, providerIdentifier);
        addAppointmentNotifications(appointment, "Appointment management updated",
          `${appointment.serviceName || "Consultation"} at ${appointment.locationName}: management transferred to the business delegate or owner. Your booking is unchanged.`, timestamp, controllerIdentifier);
      }
      changed.push(appointment);
    }
    if (changed.length) {
      state.appointments = normalizeAppointments(state.appointments);
      await writeState(state);
    }
    return changed;
  });
}

export async function reconcileApportionLifecycle() {
  return withAppointmentLock(async () => {
    const before = await readFile(STORE_PATH, "utf8").catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return ""; throw error; });
    const state = await readState();
    return JSON.stringify(JSON.parse(before || '{"appointments":[]}')) !== JSON.stringify(state);
  });
}

export async function applyApportionProviderLeave(_providerIdentifier: string, _closedDateKeys: string[], _leaveDateKey: string, _leaveAt: string): Promise<ApportionAppointment[]> {
  // Legacy retry callers must not cancel bookings under the preservation policy.
  return [];
}

export async function listApportionNotificationsForActor(identifier: string) {
  return withAppointmentLock(async () => apportionNotifications(await readState())
    .filter((notification) => matchApportionIdentity(notification.recipientIdentifier, identifier))
    .sort((first, second) => second.createdAt.localeCompare(first.createdAt)));
}

export async function listApportionPendingNotifications() {
  return withAppointmentLock(async () => {
    const state = await readState();
    return [...apportionNotifications(state).filter((notification) => !notification.deliveredAt),
      ...pendingBrowserAppointmentIntents(state)];
  });
}

export async function markApportionNotificationDelivered(notificationId: string) {
  return withAppointmentLock(async () => {
    const state = await readState();
    const notification = [...apportionNotifications(state), ...(state.browserNotificationIntents ?? [])].find((entry) => entry.id === notificationId);
    if (notification && !notification.deliveredAt) {
      notification.deliveredAt = new Date().toISOString();
      await writeState(state);
    }
    return notification ?? null;
  });
}

function apportionNotifications(state: ApportionState) {
  return [...state.appointments.flatMap((appointment) => appointment.notifications ?? []),
    ...state.invitations.flatMap((invitation) => invitation.notifications)];
}