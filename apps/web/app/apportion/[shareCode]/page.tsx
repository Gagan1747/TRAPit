import { getDashboardPath, getSessionIdentifier } from "@trapit/auth";
import { redirect } from "next/navigation";

import { PublicApportionBookingWorkspace } from "../../../components/public-apportion-booking-workspace";
import { SessionGuard } from "../../../components/session-guard";
import { buildApportionBookingPath } from "../../../lib/apportion-booking-path";
import { getWebSession } from "../../../lib/session";
import { isSuperAdminIdentifier } from "../../../lib/workspace-actor";

export default async function PublicApportionBookingPage({
  params,
  searchParams,
}: {
  params: { shareCode: string };
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  const session = await getWebSession();
  const bookingPath = buildApportionBookingPath(params.shareCode, searchParams);

  if (!session) {
    redirect(`/?redirect=${encodeURIComponent(bookingPath)}`);
  }

  if (session.role !== "user" && session.role !== "admin") {
    redirect(getDashboardPath(session.role));
  }

  return (
    <main className="page-shell">
      <SessionGuard userId={session.sub} />
      <section className="panel hero-copy">
        <PublicApportionBookingWorkspace
          initialAppointmentId={typeof searchParams?.appointmentId === "string" ? searchParams.appointmentId : undefined}
          initialOpen={searchParams?.open === "appointments" || searchParams?.open === "business" || searchParams?.open === "search" ? searchParams.open : undefined}
          initialLocationId={typeof searchParams?.locationId === "string" ? searchParams.locationId : typeof searchParams?.addressId === "string" ? searchParams.addressId : undefined}
          initialOwnerIdentifier={typeof searchParams?.ownerIdentifier === "string" ? searchParams.ownerIdentifier : undefined}
          initialServiceId={typeof searchParams?.serviceId === "string" ? searchParams.serviceId : undefined}
          shareCode={params.shareCode}
          viewer={{
            category: session.userCategory,
            identifier: getSessionIdentifier(session),
            isSuperAdmin: isSuperAdminIdentifier(session.phoneNumber ?? getSessionIdentifier(session)),
            role: session.role,
          }}
        />
      </section>
    </main>
  );
}