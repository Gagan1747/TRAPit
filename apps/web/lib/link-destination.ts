export type JoinTargetKind = "group" | "poll" | "test";

export type JoinTarget = {
  code: string;
  kind: JoinTargetKind;
};

export type DashboardTab = "apportion" | "groups" | "poll" | "test";

export function buildDashboardTabPath(tab: DashboardTab) {
  return `/user?tab=${tab}`;
}

export function buildJoinModalPath(target: JoinTarget) {
  return `/user?join=${target.kind}&code=${encodeURIComponent(target.code)}`;
}

export function parseJoinTarget(kind: string | null | undefined, code: string | null | undefined): JoinTarget | null {
  const trimmedCode = code?.trim();

  if (!trimmedCode || (kind !== "group" && kind !== "poll" && kind !== "test")) {
    return null;
  }

  return { code: trimmedCode, kind };
}

export function parseDashboardTab(value: string | null | undefined): DashboardTab | null {
  return value === "apportion" || value === "groups" || value === "poll" || value === "test" ? value : null;
}

export function resolveTestLinkDestination(input: {
  code: string;
  hasAttempt: boolean;
  isGroupMember: boolean;
  status: "completed" | "live" | "scheduled";
  testId: string;
}) {
  if (!input.isGroupMember) {
    return buildJoinModalPath({ code: input.code, kind: "test" });
  }

  if (input.status === "completed") {
    return `/test-results/${encodeURIComponent(input.testId)}`;
  }

  if (input.status === "live" && !input.hasAttempt) {
    return `/user/test/${encodeURIComponent(input.testId)}`;
  }

  return buildDashboardTabPath("test");
}

export function resolvePollLinkDestination(input: {
  code: string;
  isGroupMember: boolean;
  pollId: string;
  status: "completed" | "live" | "scheduled";
}) {
  if (!input.isGroupMember) {
    return buildJoinModalPath({ code: input.code, kind: "poll" });
  }

  if (input.status === "scheduled") {
    return buildDashboardTabPath("poll");
  }

  // Live polls (answered or not) and finished polls open the poll page, which shows live or final results.
  return `/user/poll/${encodeURIComponent(input.pollId)}`;
}

export function resolveGroupLinkDestination(input: { code: string; isGroupMember: boolean }) {
  return input.isGroupMember
    ? buildDashboardTabPath("groups")
    : buildJoinModalPath({ code: input.code, kind: "group" });
}
