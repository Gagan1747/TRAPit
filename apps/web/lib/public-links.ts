import { buildGroupInvitePath } from "./group-invite-path";

const DEFAULT_PUBLIC_BASE_URL = "https://trapit.in";

export function getPublicBaseUrl() {
  return (process.env.TRAPIT_PUBLIC_BASE_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || DEFAULT_PUBLIC_BASE_URL).replace(/\/+$/, "");
}

export function buildTestLink(test: { id: string; shareCode?: string | null }) {
  return test.shareCode?.trim()
    ? `${getPublicBaseUrl()}/test/${encodeURIComponent(test.shareCode.trim())}`
    : `${getPublicBaseUrl()}/user/test/${encodeURIComponent(test.id)}`;
}

export function buildGroupLink(group: { name?: string | null; shareCode?: string | null } | null | undefined) {
  const path = group?.shareCode ? buildGroupInvitePath(group.shareCode, group.name) : "";

  return path ? `${getPublicBaseUrl()}${path}` : null;
}
