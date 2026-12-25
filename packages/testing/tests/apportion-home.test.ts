import { beforeEach, describe, expect, it, vi } from "vitest";

import { resolveApportionDestination, resolveApportionHomePath } from "../../../apps/web/lib/apportion-home";
import { resolveApportionRedirect } from "../../../apps/web/lib/link-destination";

const fixtures = vi.hoisted(() => ({
  appointments: [] as Array<{ id: string; ownerIdentifier: string; requesterIdentifier: string }>,
  panel: [] as Array<{ bookableServiceIds: string[]; business: { ownerIdentifier: string }; role: string }>,
  services: [] as Array<{ ownerIdentifier: string }>,
}));

vi.mock("server-only", () => ({}));
vi.mock("../../../apps/web/lib/apportion-store", () => ({
  listApportionAppointmentsForActor: async () => fixtures.appointments,
}));
vi.mock("../../../apps/web/lib/apportion-directory", () => ({
  getApportionPanel: async () => ({ businesses: fixtures.panel }),
  listApportionDirectLinkServices: async () => fixtures.services,
}));
vi.mock("../../../apps/web/lib/testing-store", () => ({
  getOrCreateWorkspaceAppointmentShareCode: async (owner: string) => `CODE-${owner.slice(-1)}`,
  getWorkspaceBranding: async () => ({ instituteName: "Clinic" }),
  getWorkspaceBrandingByAppointmentShareCode: async () => null,
}));

const actor = { identifier: "+919000000001" } as Parameters<typeof resolveApportionHomePath>[0];
const employer = "+919000000002";

beforeEach(() => {
  fixtures.panel = [];
  fixtures.services = [];
});

describe("where Apportion opens", () => {
  it("opens the viewer's own page, else the business they work for, else the default business", async () => {
    expect(await resolveApportionHomePath(actor)).toBe("/apportion/abacus-and-vedic-maths-by-nijhum-jain-TRAPIT-APPT-ACCESS1783660640302LD3CQI");

    fixtures.panel = [{ bookableServiceIds: ["s"], business: { ownerIdentifier: employer }, role: "staff" }];
    fixtures.services = [{ ownerIdentifier: employer }];
    expect(await resolveApportionHomePath(actor)).toBe("/apportion/clinic-CODE-2");

    fixtures.services = [{ ownerIdentifier: actor.identifier }];
    expect(await resolveApportionHomePath(actor)).toBe("/apportion/clinic-CODE-1");
  });

  it("sends old dashboard links to the booking or the Business Panel that concerns the viewer", async () => {
    expect(resolveApportionRedirect({ tab: "test" })).toBeNull();
    expect(resolveApportionRedirect({ section: "apportion" })).toBe("/apportion");
    expect(resolveApportionRedirect({ invitationId: "i1", section: "apportion" })).toBe("/apportion?invitationId=i1");
    expect(resolveApportionRedirect({ appointmentId: "a1" })).toBe("/apportion?appointmentId=a1");

    fixtures.services = [{ ownerIdentifier: actor.identifier }];
    fixtures.appointments = [
      { id: "mine", ownerIdentifier: employer, requesterIdentifier: actor.identifier },
      { id: "work", ownerIdentifier: employer, requesterIdentifier: "+919000000003" },
    ];
    expect(await resolveApportionDestination(actor, { appointmentId: "mine" })).toBe("/apportion/clinic-CODE-1?appointmentId=mine&open=appointments");
    expect(await resolveApportionDestination(actor, { appointmentId: "work" })).toBe("/apportion/clinic-CODE-2?open=business");
    expect(await resolveApportionDestination(actor, { invitationId: "i1" })).toBe("/apportion/clinic-CODE-1?open=appointments");
  });
});
