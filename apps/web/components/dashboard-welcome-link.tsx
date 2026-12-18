"use client";

import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";

export const WORKSPACE_REFRESH_EVENT = "trapit:refresh-workspace";

export function DashboardWelcomeLink({ displayName, href = "/user" }: { displayName: string; href?: string }) {
  const router = useRouter();

  // Refresh in place so the user stays on the current page and tab.
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    router.refresh();
    window.dispatchEvent(new Event(WORKSPACE_REFRESH_EVENT));
  }

  return (
    <a className="dashboard-title-link" href={href} onClick={handleClick}>
      Welcome, {displayName}!
    </a>
  );
}
