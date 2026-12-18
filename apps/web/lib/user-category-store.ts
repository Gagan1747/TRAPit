import "server-only";

import {
  createEntityId,
} from "@trapit/testing";
import {
  defaultNormalUserCategory,
  findNextNormalUserCategory,
  getNormalUserCategoryDefinition,
  normalUserCategoryDefinitions,
  normalUserCategoryLabels,
  orderedNormalUserCategories,
  resolveNormalUserCategory,
  type AuthSession,
  type NormalUserCategory,
} from "@trapit/auth";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const DEFAULT_PRODUCTION_DATA_DIR = ["", "var", "lib", "trapit"].join(path.sep);

type UserCategoryAssignmentStatus = "active" | "expired" | "replaced";
type UserCategoryRequestStatus = "accepted" | "pending" | "rejected";

export type StoredUserCategoryAssignment = {
  assignedAt: string;
  assignedByDisplayName: string | null;
  assignedByIdentifier: string | null;
  category: NormalUserCategory;
  expiresAt: string | null;
  id: string;
  paymentId?: string | null;
  paymentOrderId?: string | null;
  reason: "manual" | "upgrade-request" | "razorpay";
  status: UserCategoryAssignmentStatus;
  userIdentifier: string | null;
  userSub: string | null;
};

export type StoredUserCategoryUpgradeRequest = {
  approvedDurationMonths: 3 | 12 | null;
  currentCategory: NormalUserCategory;
  id: string;
  requestedAt: string;
  requestedCategory: NormalUserCategory;
  requesterDisplayName: string | null;
  requesterIdentifier: string | null;
  requesterSub: string | null;
  resolvedAt: string | null;
  reviewerDisplayName: string | null;
  reviewerIdentifier: string | null;
  status: UserCategoryRequestStatus;
};

type UserCategoryState = {
  assignments: StoredUserCategoryAssignment[];
  requests: StoredUserCategoryUpgradeRequest[];
};

export type UserCategoryPlanSummary = {
  category: NormalUserCategory;
  definition: (typeof normalUserCategoryDefinitions)[NormalUserCategory];
  isCurrent: boolean;
  label: string;
};

function resolveStorePath() {
  const configuredFilePath = process.env.TRAPIT_USER_CATEGORY_FILE?.trim();

  if (configuredFilePath) {
    return configuredFilePath;
  }

  const configuredDataDir = process.env.TRAPIT_DATA_DIR?.trim();

  if (configuredDataDir) {
    return path.join(configuredDataDir, "user-category-state.json");
  }

  return process.env.NODE_ENV === "production"
    ? path.join(DEFAULT_PRODUCTION_DATA_DIR, "user-category-state.json")
    : path.join(process.cwd(), "data", "user-category-state.json");
}

const STORE_PATH = resolveStorePath();

function normalizeIdentifier(value: string | null | undefined) {
  return value?.trim().toLowerCase() ?? "";
}

async function ensureStoreDirectory() {
  await mkdir(path.dirname(STORE_PATH), { recursive: true });
}

function normalizeState(parsed: Partial<UserCategoryState>): UserCategoryState {
  return {
    assignments: (parsed.assignments ?? []).map((assignment) => ({
      assignedAt: assignment.assignedAt ?? new Date().toISOString(),
      assignedByDisplayName: assignment.assignedByDisplayName?.trim() || null,
      assignedByIdentifier: assignment.assignedByIdentifier?.trim() || null,
      category: resolveNormalUserCategory(assignment.category),
      expiresAt: assignment.expiresAt ?? null,
      id: assignment.id ?? createEntityId("user-category-assignment"),
      reason: assignment.reason ?? "manual",
      status: assignment.status ?? "active",
      userIdentifier: assignment.userIdentifier?.trim() || null,
      userSub: assignment.userSub?.trim() || null,
    })),
    requests: (parsed.requests ?? []).map((request) => ({
      approvedDurationMonths:
        request.approvedDurationMonths === 3 || request.approvedDurationMonths === 12
          ? request.approvedDurationMonths
          : null,
      currentCategory: resolveNormalUserCategory(request.currentCategory),
      id: request.id ?? createEntityId("user-category-request"),
      requestedAt: request.requestedAt ?? new Date().toISOString(),
      requestedCategory: resolveNormalUserCategory(request.requestedCategory),
      requesterDisplayName: request.requesterDisplayName?.trim() || null,
      requesterIdentifier: request.requesterIdentifier?.trim() || null,
      requesterSub: request.requesterSub?.trim() || null,
      resolvedAt: request.resolvedAt ?? null,
      reviewerDisplayName: request.reviewerDisplayName?.trim() || null,
      reviewerIdentifier: request.reviewerIdentifier?.trim() || null,
      status: request.status ?? "pending",
    })),
  };
}

let cachedUserCategoryState: { path: string; rawContent: string; state: UserCategoryState } | null = null;

async function writeState(state: UserCategoryState) {
  await mkdir(path.dirname(STORE_PATH), { recursive: true });
  const serialized = JSON.stringify(state, null, 2);
  await writeFile(STORE_PATH, serialized, "utf8");
  cachedUserCategoryState = { path: STORE_PATH, rawContent: serialized, state: structuredClone(state) };
}

function matchesUser(
  record: Pick<StoredUserCategoryAssignment, "userIdentifier" | "userSub"> | Pick<StoredUserCategoryUpgradeRequest, "requesterIdentifier" | "requesterSub">,
  user: { identifier?: string | null; sub?: string | null },
) {
  const userSub = user.sub?.trim() ?? "";
  const targetIdentifier = normalizeIdentifier(user.identifier);

  if (userSub) {
    if ("userSub" in record) {
      if ((record.userSub ?? "") === userSub) {
        return true;
      }

      return targetIdentifier ? normalizeIdentifier(record.userIdentifier) === targetIdentifier : false;
    }

    if ((record.requesterSub ?? "") === userSub) {
      return true;
    }

    return targetIdentifier ? normalizeIdentifier(record.requesterIdentifier) === targetIdentifier : false;
  }

  if (!targetIdentifier) {
    return false;
  }

  if ("userIdentifier" in record) {
    return normalizeIdentifier(record.userIdentifier) === targetIdentifier;
  }

  return normalizeIdentifier(record.requesterIdentifier) === targetIdentifier;
}

function applyAssignmentExpiry(state: UserCategoryState) {
  const now = Date.now();
  let didChange = false;

  state.assignments = state.assignments.map((assignment) => {
    if (assignment.status !== "active" || !assignment.expiresAt) {
      return assignment;
    }

    if (new Date(assignment.expiresAt).getTime() > now) {
      return assignment;
    }

    didChange = true;

    return {
      ...assignment,
      status: "expired",
    };
  });

  return didChange;
}

async function readState() {
  try {
    const rawValue = await readFile(STORE_PATH, "utf8");
    let state: UserCategoryState;
    if (cachedUserCategoryState && cachedUserCategoryState.path === STORE_PATH && cachedUserCategoryState.rawContent === rawValue) {
      state = structuredClone(cachedUserCategoryState.state);
    } else {
      state = normalizeState(JSON.parse(rawValue) as Partial<UserCategoryState>);
    }
    const didChange = applyAssignmentExpiry(state);

    if (didChange) {
      await writeState(state);
    } else if (!cachedUserCategoryState || cachedUserCategoryState.path !== STORE_PATH || cachedUserCategoryState.rawContent !== rawValue) {
      cachedUserCategoryState = { path: STORE_PATH, rawContent: rawValue, state: structuredClone(state) };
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

function findLatestActiveAssignment(
  state: UserCategoryState,
  user: { identifier?: string | null; sub?: string | null },
) {
  return state.assignments
    .filter((assignment) => assignment.status === "active")
    .filter((assignment) => matchesUser(assignment, user))
    .sort((leftAssignment, rightAssignment) =>
      new Date(rightAssignment.assignedAt).getTime() - new Date(leftAssignment.assignedAt).getTime(),
    )[0] ?? null;
}

function createPlanSummaries(currentCategory: NormalUserCategory): UserCategoryPlanSummary[] {
  return orderedNormalUserCategories.map((category) => ({
    category,
    definition: getNormalUserCategoryDefinition(category),
    isCurrent: category === currentCategory,
    label: normalUserCategoryLabels[category],
  }));
}

export async function resolveAssignedCategoryForSession(session: AuthSession) {
  const state = await readState();
  const assignment = findLatestActiveAssignment(state, {
    identifier: session.displayIdentifier,
    sub: session.sub,
  });

  return assignment?.category ?? session.userCategory ?? defaultNormalUserCategory;
}

const USAGE_PERIOD_MS = 30 * 86_400_000;

// Periods that began before the reduced Test limits took effect keep the earlier limits until they end.
const REDUCED_TEST_LIMITS_EFFECTIVE_AT = new Date(process.env.TRAPIT_REDUCED_TEST_LIMITS_EFFECTIVE_AT ?? "2026-12-19T00:00:00.000Z").getTime();
const LEGACY_TEST_LIMITS: Record<NormalUserCategory, number> = {
  "trapit-normal": 0,
  "trapit-pro": 10,
  "trapit-pro-max": 20,
};

export function getScheduledTestLimit(category: NormalUserCategory, periodStartsAt?: string | null) {
  const current = getNormalUserCategoryDefinition(category).test.maxScheduledTestsPerMonth;
  const periodStart = periodStartsAt ? new Date(periodStartsAt).getTime() : Number.NaN;

  if (Number.isFinite(periodStart) && Number.isFinite(REDUCED_TEST_LIMITS_EFFECTIVE_AT) && periodStart < REDUCED_TEST_LIMITS_EFFECTIVE_AT) {
    return Math.max(current, LEGACY_TEST_LIMITS[category]);
  }

  return current;
}

// A usage period is 30 days counted from the payment/upgrade that started the current category.
// Users without an active paid assignment fall back to 30-day windows from the start of the month.
export async function getUsagePeriod(user: { identifier?: string | null; sub?: string | null }) {
  const state = await readState();
  const assignment = findLatestActiveAssignment(state, user);
  const now = Date.now();
  const anchorTime = assignment ? new Date(assignment.assignedAt).getTime() : new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const anchor = Number.isFinite(anchorTime) ? anchorTime : now;
  const elapsedPeriods = Math.max(0, Math.floor((now - anchor) / USAGE_PERIOD_MS));
  const startTime = anchor + elapsedPeriods * USAGE_PERIOD_MS;

  return {
    endsAt: new Date(startTime + USAGE_PERIOD_MS).toISOString(),
    startsAt: new Date(startTime).toISOString(),
  };
}

export async function getUserCategorySnapshot(input: {
  identifier: string | null;
  currentCategory: NormalUserCategory;
  displayName: string | null;
  sub: string | null;
}) {
  const state = await readState();
  const requests = state.requests
    .filter((request) => matchesUser(request, input))
    .sort((leftRequest, rightRequest) =>
      new Date(rightRequest.requestedAt).getTime() - new Date(leftRequest.requestedAt).getTime(),
    );
  const activeAssignment = findLatestActiveAssignment(state, input);
  const usagePeriod = await getUsagePeriod(input);

  return {
    activeAssignment,
    availableCategories: createPlanSummaries(input.currentCategory),
    currentCategory: input.currentCategory,
    currentCategoryLabel: normalUserCategoryLabels[input.currentCategory],
    requests,
    scheduledTestLimit: getScheduledTestLimit(input.currentCategory, usagePeriod.startsAt),
    usagePeriod,
  };
}

export async function createUserCategoryUpgradeRequest(input: {
  currentCategory: NormalUserCategory;
  displayName: string | null;
  identifier: string | null;
  requestedCategory: NormalUserCategory;
  sub: string | null;
}) {
  if (!input.identifier?.trim() && !input.sub?.trim()) {
    throw new Error("A signed-in user identifier is required to send an upgrade request.");
  }

  if (input.requestedCategory === input.currentCategory) {
    throw new Error("You are already using this category.");
  }

  const currentCategoryIndex = orderedNormalUserCategories.indexOf(input.currentCategory);
  const requestedCategoryIndex = orderedNormalUserCategories.indexOf(input.requestedCategory);

  if (requestedCategoryIndex <= currentCategoryIndex) {
    throw new Error("Select a higher category before sending an upgrade request.");
  }

  const state = await readState();
  const nextRequest: StoredUserCategoryUpgradeRequest = {
    approvedDurationMonths: null,
    currentCategory: input.currentCategory,
    id: createEntityId("user-category-request"),
    requestedAt: new Date().toISOString(),
    requestedCategory: input.requestedCategory,
    requesterDisplayName: input.displayName?.trim() || null,
    requesterIdentifier: input.identifier?.trim() || null,
    requesterSub: input.sub?.trim() || null,
    resolvedAt: null,
    reviewerDisplayName: null,
    reviewerIdentifier: null,
    status: "pending",
  };

  state.requests = [
    nextRequest,
    ...state.requests.filter((request) => !(request.status === "pending" && matchesUser(request, input))),
  ];
  await writeState(state);

  return getUserCategorySnapshot({
    currentCategory: input.currentCategory,
    displayName: input.displayName,
    identifier: input.identifier,
    sub: input.sub,
  });
}

function replaceActiveAssignmentsForUser(
  state: UserCategoryState,
  user: { identifier?: string | null; sub?: string | null },
) {
  state.assignments = state.assignments.map((assignment) =>
    assignment.status === "active" && matchesUser(assignment, user)
      ? {
          ...assignment,
          status: "replaced",
        }
      : assignment,
  );
}

export async function assignUserCategory(input: {
  assignedByDisplayName: string | null;
  assignedByIdentifier: string | null;
  category: NormalUserCategory;
  durationMonths: 3 | 12 | null;
  reason: "manual" | "upgrade-request";
  userIdentifier: string | null;
  userSub: string | null;
}) {
  const state = await readState();

  replaceActiveAssignmentsForUser(state, {
    identifier: input.userIdentifier,
    sub: input.userSub,
  });

  if (input.reason === "manual") {
    const resolvedAt = new Date().toISOString();
    state.requests = state.requests.map((request) =>
      request.status === "pending" && matchesUser(request, { identifier: input.userIdentifier, sub: input.userSub })
        ? {
            ...request,
            approvedDurationMonths: input.category === defaultNormalUserCategory ? null : input.durationMonths,
            resolvedAt,
            reviewerDisplayName: input.assignedByDisplayName?.trim() || null,
            reviewerIdentifier: input.assignedByIdentifier?.trim() || null,
            status: input.category === defaultNormalUserCategory ? "rejected" : "accepted",
          }
        : request,
    );
  }

  if (input.category !== defaultNormalUserCategory) {
    const assignedAt = new Date();
    const expiresAt = new Date(assignedAt);

    if (input.durationMonths) {
      expiresAt.setMonth(expiresAt.getMonth() + input.durationMonths);
    }

    state.assignments = [
      {
        assignedAt: assignedAt.toISOString(),
        assignedByDisplayName: input.assignedByDisplayName?.trim() || null,
        assignedByIdentifier: input.assignedByIdentifier?.trim() || null,
        category: input.category,
        expiresAt: input.durationMonths ? expiresAt.toISOString() : null,
        id: createEntityId("user-category-assignment"),
        reason: input.reason,
        status: "active",
        userIdentifier: input.userIdentifier?.trim() || null,
        userSub: input.userSub?.trim() || null,
      },
      ...state.assignments,
    ];
  }

  await writeState(state);
}

export async function resolveUserCategoryUpgradeRequest(input: {
  decision: "accept" | "reject";
  durationMonths: 3 | 12 | null;
  reviewerDisplayName: string | null;
  reviewerIdentifier: string | null;
  requestId: string;
}) {
  const state = await readState();
  const request = state.requests.find((entry) => entry.id === input.requestId);

  if (!request) {
    throw new Error("Upgrade request not found.");
  }

  if (request.status !== "pending") {
    throw new Error("This upgrade request has already been reviewed.");
  }

  if (input.decision === "accept" && !input.durationMonths) {
    throw new Error("Choose 3 months or 1 year before accepting the request.");
  }

  const resolvedAt = new Date().toISOString();

  state.requests = state.requests.map((entry) =>
    entry.id === input.requestId
      ? {
          ...entry,
          approvedDurationMonths: input.decision === "accept" ? input.durationMonths : null,
          resolvedAt,
          reviewerDisplayName: input.reviewerDisplayName?.trim() || null,
          reviewerIdentifier: input.reviewerIdentifier?.trim() || null,
          status: input.decision === "accept" ? "accepted" : "rejected",
        }
      : entry,
  );

  await writeState(state);

  if (input.decision === "accept") {
    await assignUserCategory({
      assignedByDisplayName: input.reviewerDisplayName,
      assignedByIdentifier: input.reviewerIdentifier,
      category: request.requestedCategory,
      durationMonths: input.durationMonths,
      reason: "upgrade-request",
      userIdentifier: request.requesterIdentifier,
      userSub: request.requesterSub,
    });
  }

  return listUserCategoryManagementState();
}

export function calculateOneMonthSubscriptionExpiry(fromDate = new Date()): Date {
  const nextMonthSameDate = new Date(fromDate);
  const originalDay = nextMonthSameDate.getDate();
  nextMonthSameDate.setDate(1);
  nextMonthSameDate.setMonth(nextMonthSameDate.getMonth() + 1);
  const daysInNextMonth = new Date(nextMonthSameDate.getFullYear(), nextMonthSameDate.getMonth() + 1, 0).getDate();
  nextMonthSameDate.setDate(Math.min(originalDay, daysInNextMonth));
  // 1 month ends on one day before the same date in the next month
  nextMonthSameDate.setDate(nextMonthSameDate.getDate() - 1);
  nextMonthSameDate.setHours(23, 59, 59, 999);
  return nextMonthSameDate;
}

export async function assignPaidUserCategoryFromRazorpay(input: {
  category: NormalUserCategory;
  displayName: string | null;
  paymentId: string;
  paymentOrderId: string;
  userIdentifier: string | null;
  userSub: string | null;
}) {
  if (input.category === defaultNormalUserCategory) {
    throw new Error("Paid upgrade requires Pro or Pro Max category.");
  }

  const state = await readState();
  replaceActiveAssignmentsForUser(state, {
    identifier: input.userIdentifier,
    sub: input.userSub,
  });

  const assignedAt = new Date();
  const expiresAt = calculateOneMonthSubscriptionExpiry(assignedAt);
  const resolvedAt = assignedAt.toISOString();

  state.requests = state.requests.map((request) =>
    request.status === "pending" && matchesUser(request, { identifier: input.userIdentifier, sub: input.userSub })
      ? {
          ...request,
          approvedDurationMonths: null,
          resolvedAt,
          reviewerDisplayName: "Razorpay",
          reviewerIdentifier: input.paymentId,
          status: "accepted",
        }
      : request,
  );

  state.assignments = [
    {
      assignedAt: assignedAt.toISOString(),
      assignedByDisplayName: "Razorpay",
      assignedByIdentifier: input.paymentId,
      category: input.category,
      expiresAt: expiresAt.toISOString(),
      id: createEntityId("user-category-assignment"),
      paymentId: input.paymentId,
      paymentOrderId: input.paymentOrderId,
      reason: "razorpay",
      status: "active",
      userIdentifier: input.userIdentifier?.trim() || null,
      userSub: input.userSub?.trim() || null,
    },
    ...state.assignments,
  ];

  await writeState(state);

  return getUserCategorySnapshot({
    currentCategory: input.category,
    displayName: input.displayName,
    identifier: input.userIdentifier,
    sub: input.userSub,
  });
}

export async function listActiveUserCategoryAssignments() {
  const state = await readState();

  return state.assignments.filter((assignment) => assignment.status === "active");
}

export async function listUserCategoryManagementState() {
  const state = await readState();
  const activeAssignments = state.assignments.filter((assignment) => assignment.status === "active");

  return {
    activeAssignments,
    requests: [...state.requests].sort((leftRequest, rightRequest) =>
      new Date(rightRequest.requestedAt).getTime() - new Date(leftRequest.requestedAt).getTime(),
    ),
  };
}

export function getUpgradeTargetCategory(
  currentCategory: NormalUserCategory,
  predicate: (definition: ReturnType<typeof getNormalUserCategoryDefinition>) => boolean,
) {
  return findNextNormalUserCategory(currentCategory, (candidate) => predicate(getNormalUserCategoryDefinition(candidate)));
}