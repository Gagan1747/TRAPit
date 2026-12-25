import "server-only";

import { matchApportionIdentity } from "@trapit/testing";

import { buildApportionBookingPath } from "./apportion-booking-path";
import { getApportionPanel, listApportionDirectLinkServices } from "./apportion-directory";
import { listApportionAppointmentsForActor } from "./apportion-store";
import {
  getOrCreateWorkspaceAppointmentShareCode,
  getWorkspaceBranding,
  getWorkspaceBrandingByAppointmentShareCode,
} from "./testing-store";
import type { WorkspaceActor } from "./workspace-actor";

// "Abacus and Vedic Maths by Nijhum Jain": where users without a business of their own land.
const DEFAULT_BOOKING_SHARE_CODE = "TRAPIT-APPT-ACCESS1783660640302LD3CQI";
const DEFAULT_BOOKING_NAME = "Abacus and Vedic Maths by Nijhum Jain";

async function bookingPathFor(ownerIdentifier: string) {
  const [shareCode, branding] = await Promise.all([
    getOrCreateWorkspaceAppointmentShareCode(ownerIdentifier),
    getWorkspaceBranding(ownerIdentifier),
  ]);
  return shareCode ? buildApportionBookingPath(shareCode, undefined, branding?.instituteName) : null;
}

/** The viewer's own Bookings page, else the business they work for, else the default business. */
export async function resolveApportionHomePath(actor: WorkspaceActor & { identifier: string }) {
  const services = await listApportionDirectLinkServices(actor.identifier);
  if (services.some((service) => matchApportionIdentity(service.ownerIdentifier, actor.identifier))) {
    const path = await bookingPathFor(actor.identifier);
    if (path) return path;
  }

  const panel = await getApportionPanel(actor);
  const employer = panel.businesses.find((entry) => entry.role !== "owner" && entry.bookableServiceIds.length);
  if (employer) {
    const path = await bookingPathFor(employer.business.ownerIdentifier);
    if (path) return path;
  }

  const shareCode = process.env.TRAPIT_DEFAULT_BOOKING_SHARE_CODE?.trim() || DEFAULT_BOOKING_SHARE_CODE;
  const linked = await getWorkspaceBrandingByAppointmentShareCode(shareCode);
  return buildApportionBookingPath(shareCode, undefined, linked?.branding.instituteName || DEFAULT_BOOKING_NAME);
}

function withQuery(path: string, query: Record<string, string>) {
  return `${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams(query)}`;
}

/** Where an Apportion link lands: the viewer's own booking in My Appointments, work for a business in its Business Panel. */
export async function resolveApportionDestination(
  actor: WorkspaceActor & { identifier: string },
  params: { appointmentId?: string; invitationId?: string; open?: string },
) {
  const { appointmentId, invitationId, open } = params;

  if (appointmentId) {
    const appointment = (await listApportionAppointmentsForActor(actor.identifier)).find((entry) => entry.id === appointmentId);
    if (appointment && !matchApportionIdentity(appointment.requesterIdentifier, actor.identifier)) {
      const path = await bookingPathFor(appointment.ownerIdentifier);
      if (path) return withQuery(path, { open: "business" });
    }
    return withQuery(await resolveApportionHomePath(actor), { appointmentId, open: "appointments" });
  }

  const target = invitationId ? "appointments" : open === "appointments" || open === "search" || open === "business" ? open : null;
  const home = await resolveApportionHomePath(actor);
  return target ? withQuery(home, { open: target }) : home;
}
