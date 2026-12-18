"use client";

import {
  findNextNormalUserCategory,
  normalUserCategoryDefinitions,
  orderedNormalUserCategories,
  type NormalUserCategory,
} from "@trapit/auth";
import {
  createPresentedQuestions,
  autofillApportionDailyHours,
  getApportionWeeklyIntervals,
  getApportionServiceLimit,
  formatElapsedTime,
  getCorrectOptionIndexes,
  getQuestionType,
  getScheduledTestEndTime,
  GROUP_PAYMENT_COMMITMENT_MAX_LENGTH,
  GROUP_PAYMENT_DEFAULT_COMMITMENT,
  MAX_OPTION_COUNT,
  MIN_OPTION_COUNT,
  POLL_SERIES_INSTANCE_COUNT,
  resolveApportionDailySchedule,
  type GroupJoinRequest,
  type GroupMembershipRecord,
  type GroupMonthlyPaymentRecord,
  type GameLeaderboardEntry,
  type AppointmentDateHoursOverride,
  type AppointmentDailyHours,
  type AppointmentWeeklyHoursOverride,
  type ApportionWeeklyInterval,
  type ObjectiveQuestion,
  type PollBulkImportPreview,
  type PollQuestionDraft,
  type PersistentPollQuestion,
  type PollParticipantType,
  type PollRecurrenceFrequency,
  type ScheduledPoll,
  validatePollQuestionDraft,
  validateQuestionDraft,
  type BulkImportPreview,
  type ParticipantGroup,
  type ParticipantProfile,
  type PersistentQuestion,
  type QuestionPool,
  type ScheduledTest,
  type TestLeaderboard,
  type TestLeaderboardEntry,
  type TestHistoryEntry,
  type TestResult,
  type WorkspaceBranding,
} from "@trapit/testing";
import { Fragment, type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, LoaderCircle, QrCode, Trash2, X } from "lucide-react";
import QRCode from "qrcode";
import { readJsonResponse } from "../lib/read-json-response";
import { createRefreshQueue } from "../lib/refresh-queue";
import { buildApportionBookingPath } from "../lib/apportion-booking-path";
import { createBusinessBookingQrCode } from "../lib/business-booking-qr";
import { buildGroupInvitePath, slugifyGroupName } from "../lib/group-invite-path";

import { formatGroupTimestamp, formatShortDate, formatShortDateTime, formatShortDateTimeIst } from "../lib/date-format";
import { formatPhoneNumberForDisplay } from "../lib/privacy";
import { type JoinTarget } from "../lib/link-destination";
import { GroupJoinModal } from "./group-join-modal";
import { SearchTestModal } from "./search-test-modal";
import { UnregisteredUsersModal } from "./unregistered-users-modal";
import { WhatsAppInboxDrawer } from "./whatsapp-inbox-drawer";
import { MyAppointmentsDrawer } from "./my-appointments-drawer";
import { WORKSPACE_REFRESH_EVENT } from "./dashboard-welcome-link";
import { AnswerStatusIndicator } from "./answer-status-indicator";
import { ApportionAppointmentLog, type ApportionInvitation } from "./apportion-appointment-log";
import { ApportionBusinessSearch } from "./apportion-business-search";
import { ApportionRolePanel } from "./apportion-role-panel";
import { AssessmentLogTable, type AssessmentLogRow } from "./assessment-log-table";
import { BrowserPushPrompt, markNotificationPromptOpportunity } from "./browser-push-prompt";
import { BusinessHoursGrid } from "./business-hours-grid";
import { CollapsibleWorkspaceSection } from "./collapsible-workspace-section";
import { FloatingWindowCloseButton } from "./floating-window-close-button";
import { SignOutButton } from "./sign-out-button";

const AI_OCR_EXAMPLE = `Question: 5+3?
Option A: 10
Option B: 6
Option C: 9
Option D: 8
Option E: 7
Answer: 8`;

const MAX_PROMOTIONAL_IMAGES = 4;
const MAX_PROMOTIONAL_IMAGE_BYTES = 2 * 1024 * 1024;

const AI_OCR_PROMPT = `convert the image/text to questions in the following format
-add colon after question, each options, answer
-question, each options and answer should be in separate line
-use 2 to 10 options labelled Option A to Option J
-if a question has more than one correct answer, list every correct option in the answer line separated by commas (for example Answer: A, C)
-Each set of 'question, each options and answer' should be separated from other set by a spacing of line

Example:
${AI_OCR_EXAMPLE}`;

const POLL_OCR_EXAMPLE = `Question: Which topic should we revise next?
Option A: Algebra
Option B: Geometry
Option C: Mensuration
Option D: Statistics`;

const POLL_OCR_PROMPT = `convert the image/text to poll questions in the following format
-add colon after question and each option
-question and each option should be on separate lines
-separate each poll question block with one blank line

Example:
${POLL_OCR_EXAMPLE}`;

const SELF_TEST_GROUP_OPTION_ID = "__self-test__";

const POLL_CADENCE_OPTIONS: Array<{ label: string; value: PollRecurrenceFrequency }> = [
  { label: "Every 1 week", value: "weekly" },
  { label: "Every 2 weeks", value: "biweekly" },
  { label: "Every 4 weeks", value: "four-weekly" },
  { label: "Quarterly", value: "quarterly" },
];

const BUSINESS_WEEK_DAYS = [
  { key: "Mon", label: "M", name: "Monday" },
  { key: "Tue", label: "T", name: "Tuesday" },
  { key: "Wed", label: "W", name: "Wednesday" },
  { key: "Thu", label: "T", name: "Thursday" },
  { key: "Fri", label: "F", name: "Friday" },
  { key: "Sat", label: "S", name: "Saturday" },
  { key: "Sun", label: "S", name: "Sunday" },
] as const;
const BUSINESS_WEEKDAY_KEYS_BY_JS_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const BUSINESS_TIME_STEP_MINUTES = 30;
const BUSINESS_DAY_START_MINUTES = 6 * 60;
const BUSINESS_DAY_END_MINUTES = 22 * 60;
const DEFAULT_BUSINESS_START_MINUTES = 10 * 60;
const DEFAULT_BUSINESS_END_MINUTES = 18 * 60;
const DEFAULT_APPOINTMENT_NOTES_PROMPT = "Share a brief about appointment purpose";
const IST_OFFSET_MINUTES = 5 * 60 + 30;

type TestRepeatMode = "none" | "weekly" | "biweekly" | "four-weekly";

const TEST_REPEAT_MODE_OPTIONS: ReadonlyArray<{ label: string; value: Exclude<TestRepeatMode, "none">; stepDays: number }> = [
  { label: "1 week", stepDays: 7, value: "weekly" },
  { label: "2 weeks", stepDays: 14, value: "biweekly" },
  { label: "4 weeks", stepDays: 28, value: "four-weekly" },
];

const TEST_REPEAT_INSTANCE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

function createEmptyOptions(count: number) {
  return Array.from({ length: count }, () => "");
}

function createDefaultScheduleTime() {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  const timezoneOffsetMs = date.getTimezoneOffset() * 60 * 1000;

  return new Date(date.getTime() - timezoneOffsetMs).toISOString().slice(0, 16);
}

function toDateTimeInputValue(value: string) {
  const date = new Date(value);
  const timezoneOffsetMs = date.getTimezoneOffset() * 60 * 1000;

  return new Date(date.getTime() - timezoneOffsetMs).toISOString().slice(0, 16);
}

function toIstDateTimeInputValue(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const shifted = new Date(date.getTime() + (IST_OFFSET_MINUTES * 60 * 1000));
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  const hours = String(shifted.getUTCHours()).padStart(2, "0");
  const minutes = String(shifted.getUTCMinutes()).padStart(2, "0");

  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function parseIstDateTimeInputToIso(value: string) {
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);

  if (!match) {
    return null;
  }

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const hour = Number.parseInt(match[4], 10);
  const minute = Number.parseInt(match[5], 10);

  if ([year, month, day, hour, minute].some((part) => Number.isNaN(part))) {
    return null;
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0) - (IST_OFFSET_MINUTES * 60 * 1000);
  const date = new Date(utcMs);

  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function getIstDateKey(value: Date) {
  const shifted = new Date(value.getTime() + (IST_OFFSET_MINUTES * 60 * 1000));
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatBusinessDays(selectedDayKeys: string[]) {
  return BUSINESS_WEEK_DAYS
    .filter((day) => selectedDayKeys.includes(day.key))
    .map((day) => day.name)
    .join(", ");
}

function parseBusinessDays(value: string): string[] {
  const normalizedValue = value.toLowerCase();

  if (!normalizedValue.trim()) {
    return [];
  }

  if (normalizedValue.includes("monday to friday") || normalizedValue.includes("mon to fri")) {
    return BUSINESS_WEEK_DAYS.slice(0, 5).map((day) => day.key);
  }

  return BUSINESS_WEEK_DAYS
    .filter((day) => normalizedValue.includes(day.name.toLowerCase()) || normalizedValue.includes(day.key.toLowerCase()))
    .map((day) => day.key);
}

const BUSINESS_DAILY_HOURS_DAYS = [
  { key: "Sun", label: "Sun", name: "Sunday", weekday: 0 },
  { key: "Mon", label: "Mon", name: "Monday", weekday: 1 },
  { key: "Tue", label: "Tue", name: "Tuesday", weekday: 2 },
  { key: "Wed", label: "Wed", name: "Wednesday", weekday: 3 },
  { key: "Thu", label: "Thu", name: "Thursday", weekday: 4 },
  { key: "Fri", label: "Fri", name: "Friday", weekday: 5 },
  { key: "Sat", label: "Sat", name: "Saturday", weekday: 6 },
] as const;

function BusinessWeeklyHoursEditor({
  blockedWeeklyIntervals = [],
  dailyHours,
  label,
  onDayToggle,
  onHoursChange,
  workingDays,
}: {
  blockedWeeklyIntervals?: ApportionWeeklyInterval[];
  dailyHours: AppointmentDailyHours[];
  label: string;
  onDayToggle: (weekday: number) => void;
  onHoursChange: (weekday: number, field: "workingHours" | "workingHoursSecondWindow", value: string) => void;
  workingDays: string;
}) {
  const activeDays = parseBusinessDays(workingDays);
  return <BusinessHoursGrid label={label} dailyHours={dailyHours} activeWeekdays={BUSINESS_DAILY_HOURS_DAYS.filter((day) => activeDays.includes(day.key)).map((day) => day.weekday)} blockedWeeklyIntervals={blockedWeeklyIntervals} onDayToggle={onDayToggle} onHoursChange={onHoursChange} />;
}

function copyScheduleToBlankActiveDays(
  dailyHours: AppointmentDailyHours[],
  activeWeekdays: number[],
  weekday: number,
  field: "workingHours" | "workingHoursSecondWindow",
  value: string,
  customizedWeekdays: number[] = [],
) {
  const current = resolveApportionDailySchedule({ dailyHours }).map((entry) => entry.weekday === weekday
    ? { ...entry, [field]: value }
    : entry);
  return autofillApportionDailyHours(current, weekday, activeWeekdays, customizedWeekdays);
}

function clearDailyHoursWeekday(dailyHours: AppointmentDailyHours[], weekday: number) {
  return dailyHours.map((entry) => entry.weekday === weekday
    ? { ...entry, workingHours: "", workingHoursSecondWindow: "" }
    : entry);
}

function getCustomizedScheduleWeekdays(dailyHours: AppointmentDailyHours[], workingDays: string) {
  const resolved = resolveApportionDailySchedule({ dailyHours });
  const activeWeekdays = new Set(parseBusinessDays(workingDays)
    .map((day) => BUSINESS_WEEKDAY_KEYS_BY_JS_DAY.indexOf(day as typeof BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[number])));
  const source = resolved.find((entry) => activeWeekdays.has(entry.weekday)
    && (entry.workingHours || entry.workingHoursSecondWindow));
  return source
    ? resolved.filter((entry) => activeWeekdays.has(entry.weekday)
      && (entry.workingHours || entry.workingHoursSecondWindow)
      && (entry.workingHours !== source.workingHours || entry.workingHoursSecondWindow !== source.workingHoursSecondWindow))
      .map((entry) => entry.weekday)
    : [];
}

function formatBusinessTime(minutes: number) {
  const hours24 = Math.floor(minutes / 60);
  const displayHour = hours24 % 12 || 12;
  const displayMinutes = String(minutes % 60).padStart(2, "0");
  const suffix = hours24 >= 12 ? "PM" : "AM";
  return `${displayHour}:${displayMinutes} ${suffix}`;
}

function parseBusinessTime(value: string) {
  const match = value.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);

  if (!match) {
    return null;
  }

  let hours = Number.parseInt(match[1], 10);
  const minutes = Number.parseInt(match[2] ?? "0", 10);
  const suffix = match[3]?.toUpperCase();

  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || minutes > 59) {
    return null;
  }

  if (suffix === "PM" && hours < 12) {
    hours += 12;
  }

  if (suffix === "AM" && hours === 12) {
    hours = 0;
  }

  return Math.min(BUSINESS_DAY_END_MINUTES, Math.max(BUSINESS_DAY_START_MINUTES, hours * 60 + minutes));
}

function parseBusinessTimeRange(value: string) {
  const [startValue, endValue] = value.split(/\s*-\s*/);
  const startMinutes = parseBusinessTime(startValue ?? "") ?? DEFAULT_BUSINESS_START_MINUTES;
  const endMinutes = parseBusinessTime(endValue ?? "") ?? DEFAULT_BUSINESS_END_MINUTES;

  if (startMinutes === endMinutes) {
    return { endMinutes, startMinutes };
  }

  if (startMinutes > endMinutes) {
    return {
      endMinutes: Math.min(BUSINESS_DAY_END_MINUTES, startMinutes + BUSINESS_TIME_STEP_MINUTES),
      startMinutes,
    };
  }

  return { endMinutes, startMinutes };
}

function formatBusinessTimeRange(startMinutes: number, endMinutes: number) {
  return `${formatBusinessTime(startMinutes)} - ${formatBusinessTime(endMinutes)}`;
}

function parseDateTimeInputValue(value: string) {
  const safeValue = (value ?? "").trim();
  if (!safeValue) return null;
  const [datePart, timePart = "00:00"] = safeValue.split("T");
  const [year, month, day] = (datePart ?? "").split("-").map(Number);
  const [hours, minutes] = (timePart ?? "00:00").split(":").map(Number);

  if (![year, month, day, hours, minutes].every(Number.isFinite)) {
    return null;
  }

  return { day, hours, minutes, month, year };
}

function formatDateTimeInputValue(parts: { day: number; hours: number; minutes: number; month: number; year: number }) {
  const year = String(parts.year).padStart(4, "0");
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  const hours = String(parts.hours).padStart(2, "0");
  const minutes = String(parts.minutes).padStart(2, "0");

  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}

function addMonthsToDateTimeInput(value: string, monthOffset: number) {
  const parts = parseDateTimeInputValue(value);

  if (!parts) {
    return value;
  }

  const zeroBasedMonth = parts.month - 1 + monthOffset;
  const targetYear = parts.year + Math.floor(zeroBasedMonth / 12);
  const targetMonthIndex = ((zeroBasedMonth % 12) + 12) % 12;
  const targetMonth = targetMonthIndex + 1;
  const targetDay = Math.min(parts.day, getDaysInMonth(targetYear, targetMonth));

  return formatDateTimeInputValue({
    ...parts,
    day: targetDay,
    month: targetMonth,
    year: targetYear,
  });
}

function addDaysToDateTimeInput(value: string, dayOffset: number) {
  const safeValue = (value ?? "").trim();
  const parts = parseDateTimeInputValue(safeValue);

  if (!parts) {
    return safeValue;
  }

  const shiftedUtc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + dayOffset, parts.hours, parts.minutes));
  return formatDateTimeInputValue({
    day: shiftedUtc.getUTCDate(),
    hours: parts.hours,
    minutes: parts.minutes,
    month: shiftedUtc.getUTCMonth() + 1,
    year: shiftedUtc.getUTCFullYear(),
  });
}

function getRecurringScheduleInputs(startsAtInput: string, repeatMode: TestRepeatMode, instanceCount = 1) {
  const safeInput = (startsAtInput ?? "").trim();
  const clampedCount = Math.min(10, Math.max(1, Number.isFinite(instanceCount) ? Math.floor(instanceCount) : 1));
  if (repeatMode === "none" || !safeInput) {
    return [safeInput];
  }

  const stepDays = repeatMode === "four-weekly" ? 28 : repeatMode === "biweekly" ? 14 : 7;

  return Array.from({ length: clampedCount }, (_, index) =>
    addDaysToDateTimeInput(safeInput, index * stepDays),
  );
}

function formatMembershipCount(value: number) {
  return value > 0 ? value : "-";
}

function formatMembershipBoolean(value: boolean) {
  return value ? "✓" : "-";
}

function formatMembershipQuestionsPerPool(plan: (typeof normalUserCategoryDefinitions)[NormalUserCategory]) {
  if (!plan.test.addQuestion || plan.test.maxQuestionPools <= 0 || plan.test.maxQuestionsPerPool === null) {
    return "-";
  }

  return plan.test.maxQuestionsPerPool;
}

function formatCountShare(count: number, total: number) {
  if (total <= 0) {
    return "0%";
  }

  return `${Math.round((count / total) * 100)}%`;
}

type QuestionApiResponse = {
  questions: WorkspaceQuestion[];
};

type QuestionImportResponse = {
  importedCount: number;
  newPoolId: string | null;
};

type WorkspaceQuestion = PersistentQuestion & {
  canManage: boolean;
  isShared: boolean;
};

type QuestionMutationPayload =
  | {
      draft: {
        correctOptionIndex: number;
        options: string[];
        prompt: string;
      };
      mode: "create";
      newPoolName?: string;
      poolIds: string[];
    }
  | {
      drafts: Array<{
        correctOptionIndex: number;
        options: string[];
        prompt: string;
      }>;
      mode: "import";
      newPoolName?: string;
      poolIds: string[];
    };

type PoolsResponse = {
  pools: WorkspaceQuestionPool[];
  creationCapability: {
    canCreate: boolean;
    limit: number | null;
    ownedCount: number;
    reason: string | null;
  };
};

type WorkspaceQuestionPool = QuestionPool & {
  canManage: boolean;
  isShared: boolean;
};

type ParticipantsResponse = {
  groupJoinRequests: GroupJoinRequest[];
  joinedGroupMemberships?: GroupMembershipRecord[];
  ownedGroupMemberships?: GroupMembershipRecord[];
  participantGroups: ParticipantGroup[];
  participants: ParticipantProfile[];
};

type GroupSearchResponse = {
  groupJoinRequests: GroupJoinRequest[];
  participantGroups: ParticipantGroup[];
};

type UserDashboardResponse = {
  availableGames: AvailableGameSummary[];
  availablePolls: ScheduledPoll[];
  availableTests: Array<{
    branding?: WorkspaceBranding | null;
    assessmentKind?: "standard" | "instant";
    countdownStartedAt?: string | null;
    startedAt?: string | null;
    creatorDisplayName?: string | null;
    creatorIdentifier?: string | null;
    hasJoined?: boolean;
    joinedCount?: number;
    sharedCount?: number;
    isCreator?: boolean;
    durationMinutes: number;
    groupNames: string[];
    hasAttempt: boolean;
    id: string;
    isLocked?: boolean;
    isSelfTest: boolean;
    participantGroupIds: string[];
    participantResult?: TestLeaderboardEntry;
    participantResultCount?: number;
    poolId: string;
    poolName: string;
    questionCount: number;
    questions: ObjectiveQuestion[];
    startsAt: string;
    status: ScheduledTest["status"];
    title: string;
    topPerformer?: {
      correctCount: number;
      elapsedMs: number;
      participantName: string;
    };
  }>;
  groupJoinRequests: GroupJoinRequest[];
  history: TestHistoryEntry[];
  identifier: string;
  overallGamePoints: number;
};

type AvailableGameSummary = {
  creatorDisplayName?: string | null;
  acceptedCount: number;
  completedAt: string | null;
  countdownDeadline: string | null;
  createdAt: string;
  creatorIdentifier: string;
  creatorRole: "participant" | "spectator" | null;
  displayStatus: "Completed" | "In Progress" | "Missed" | "Upcoming";
  groupName: string;
  id: string;
  isAccepted: boolean;
  isCreator: boolean;
  isMissed: boolean;
  leaderboard: GameLeaderboardEntry[];
  participantCount: number;
  participantGroupId: string;
  participants: Array<{
    accepted: boolean;
    submitted?: boolean;
    identifier: string;
    label: string;
  }>;
  poolId: string;
  poolName: string;
  questionDurationMs: number;
  questionDeadline: string | null;
  startedAt: string | null;
  status: "completed" | "countdown" | "ongoing" | "upcoming";
  title: string;
  updatedAt: string;
};

type ScheduledTestsResponse = {
  scheduledTests: ScheduledTest[];
};

type HistoryResponse = {
  history: TestHistoryEntry[];
  leaderboards: TestLeaderboard[];
  summary: {
    attempts: number;
    groups: number;
    participants: number;
    pools: number;
    questions: number;
    scheduledTests: number;
  };
};

type PollsResponse = {
  pollQuestions: PersistentPollQuestion[];
  scheduledPolls: ScheduledPoll[];
};

type BrandingResponse = {
  branding: WorkspaceBranding | null;
};

type ApportionAppointment = {
  sourceInvitationId?: string;
  hasUnreadMessages?: boolean;
  canManage?: boolean;
  canMessage?: boolean;
  serviceId?: string;
  serviceName?: string;
  assignedStaffIdentifier?: string | null;
  canceledAt: string | null;
  canceledByIdentifier: string | null;
  bookedQueuePosition: number;
  createdAt: string;
  currentStatus: "cancelled" | "delayed" | "done" | "missed" | "pending" | "present-in-person" | "pushed-back" | "rejected";
  history: Array<{
    action: "address-opt-out" | "booked" | "cancelled" | "delayed" | "slot-restored" | "done" | "missed" | "present-in-person" | "pushed-back" | "rejected" | "rescheduled";
    actorIdentifier: string;
    at: string;
    fromStartsAt: string | null;
    note: string | null;
    toStartsAt: string | null;
  }>;
  id: string;
  justAddToList: boolean;
  locationAddress: string;
  locationId: string;
  locationName: string;
  messages: Array<{ id: string; authorIdentifier: string; createdAt: string; body: string }>;
  notes: string | null;
  originalStartsAt?: string;
  queueConvertedAt?: string;
  queueExpiresAt?: string;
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

type ApportionDashboardResponse = {
  invitations?: ApportionInvitation[];
  appointmentOperatingHoursById?: Record<string, ApportionOwnerOperatingHours>;
  appointmentShareCode: string | null;
  appointments: ApportionAppointment[];
  availableBusinesses?: ApportionBusinessLookup[];
  nextInPersonAppointment?: ApportionAppointment | null;
  ownerAppointments: ApportionAppointment[];
  ownerOperatingHoursByIdentifier?: Record<string, {
    appointmentsPerSlot: number | null;
    justAddToList: boolean;
    locations?: Record<string, {
      workingHours: string;
      workingHoursSecondWindow: string;
    }>;
    slotDurationMinutes: number | null;
    workingHours: string;
    workingHoursSecondWindow: string;
  }>;
  requesterAppointments: ApportionAppointment[];
  updatedAppointment?: ApportionAppointment;
};

type ApportionBusinessLookup = {
  address: string;
  advanceBookingWeeks: number;
  appointmentNotesPrompt: string;
  appointmentShareCode: string;
  appointmentsPerSlot: number | null;
  justAddToList: boolean;
  locations: Array<{
    address: string;
    id: string;
    name: string;
    workingDays: string;
    workingHours: string;
    workingHoursSecondWindow: string;
  }>;
  name: string;
  ownerIdentifier: string;
  recurringBookingLimit: number | null;
  recurringBookingsEnabled: boolean;
  slotDurationMinutes: number | null;
  workingDays: string;
  workingHours: string;
  workingHoursSecondWindow: string;
};

type ApportionBusinessAvailabilityResponse = {
  business: {
    advanceBookingWeeks: number;
    appointmentNotesPrompt: string;
    appointmentsPerSlot: number;
    justAddToList: boolean;
    name: string;
    ownerIdentifier: string;
    recurringBookingLimit: number | null;
    recurringBookingsEnabled: boolean;
    slotDurationMinutes: number | null;
    workingDays: string;
    workingHours: string;
    workingHoursSecondWindow: string;
  };
  slotCounts: Array<{ count: number; locationId: string; startsAt: string }>;
};

type ApportionOwnerOperatingHours = {
  appointmentsPerSlot: number | null;
  justAddToList: boolean;
  locations?: Record<string, {
    workingHours: string;
    workingHoursSecondWindow: string;
  }>;
  slotDurationMinutes: number | null;
  workingHours: string;
  workingHoursSecondWindow: string;
};

type ApportionDraftCard = {
  appointmentShareCode: string;
  businessTitleQuery: string;
  id: string;
  locationId: string;
  notes: string;
  ownerPhoneQuery: string;
  recurrenceMode: "none" | "weekly";
  recurringEndDateKey: string;
  recurringWeekdayKeys: string[];
  slotDateKey: string;
  slotTimeInput: string;
};

type BookingBehaviorMode = "none" | "queue" | "recurring" | "standard";

type TestQuestionReportSummary = {
  createdAt: string;
  id: string;
  questionId: string;
  reason: string;
  reporterIdentifier: string;
  reporterLabel: string | null;
  resolvedAt: string | null;
  status: "open" | "resolved";
  testId: string;
};

type AdminTestReviewResponse = {
  canEditQuestions: boolean;
  review: Array<{
    correctOptionIndex: number;
    correctOptionIndexes?: number[];
    optionSelectionCounts: number[];
    options: string[];
    prompt: string;
    questionId: string;
    questionType?: "objective" | "ordering";
    reports: TestQuestionReportSummary[];
    totalResponses: number;
  }>;
  reviewWindowClosesAt: string;
  submittedCount: number;
  testId: string;
  testTitle: string;
};

type UserTestReviewResponse = {
  canReport: boolean;
  review: Array<{
    correctOptionIndex: number;
    options: string[];
    prompt: string;
    questionId: string;
    reportCount: number;
    reportedByCurrentUser: boolean;
    selectedOptionIndex?: number;
  }>;
  reviewWindowClosesAt: string;
  submittedAt: string | null;
  testId: string;
  testTitle: string;
};

type AttemptResponse = {
  attempt: {
    result: TestResult;
  };
  resultReleaseAt: string | null;
  resultReleased: boolean;
};

type UserCategoryUpgradeRequest = {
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
  status: "accepted" | "pending" | "rejected";
};

type UserCategoryPlan = {
  category: NormalUserCategory;
  definition: {
    group: {
      create: boolean;
      join: boolean;
      manage: boolean;
    };
    home: boolean;
    label: string;
    poll: {
      addQuestion: boolean;
      schedule: boolean;
      shareOpenToAll: boolean;
      shareWithGroups: boolean;
    };
    test: {
      addQuestion: boolean;
      maxQuestionPools: number;
      maxQuestionsPerPool: number | null;
      maxScheduledTestsPerMonth: number;
      maxSelfTestsPerMonth: number;
    };
  };
  isCurrent: boolean;
  label: string;
};

type UserCategorySnapshotResponse = {
  activeAssignment: {
    expiresAt: string | null;
    id: string;
  } | null;
  availableCategories: UserCategoryPlan[];
  currentCategory: NormalUserCategory;
  currentCategoryLabel: string;
  requests: UserCategoryUpgradeRequest[];
  scheduledTestLimit?: number;
  usagePeriod?: { endsAt: string; startsAt: string };
};

type SuperAdminCategoryManagementResponse = {
  managedUsers: Array<{
    currentCategory: NormalUserCategory;
    currentCategoryLabel: string;
    daysRemaining?: number | null;
    displayName: string | null;
    expiresAt: string | null;
    identifier: string;
    joinedAt?: string | null;
    pendingRequest: UserCategoryUpgradeRequest | null;
    userSub: string | null;
  }>;
  requests: UserCategoryUpgradeRequest[];
};

type UpgradePrompt = {
  featureLabel: string;
  message: string;
  showProButton?: boolean;
  showProMaxButton?: boolean;
  targetCategory: NormalUserCategory | null;
};

function createEmptyBranding(): WorkspaceBranding {
  return {
    address: "",
    advanceBookingWeeks: null,
    appointmentShareCode: null,
    appointmentNotesPrompt: DEFAULT_APPOINTMENT_NOTES_PROMPT,
    appointmentsPerSlot: null,
    breakHours: "",
    imageDataUrl: null,
    instituteName: "",
    justAddToList: false,
    profileImageDataUrl: null,
    promotionalImageDataUrls: [],
    recurringBookingLimit: null,
    recurringBookingsEnabled: false,
    showRemainingBookings: false,
    slotDurationMinutes: null,
    workingHoursSecondWindow: "",
    workingDays: "",
    workingHours: "",
  };
}

function getBookingBehaviorMode(branding: WorkspaceBranding | null): BookingBehaviorMode {
  if (branding?.justAddToList === true) {
    return "queue";
  }

  if (branding?.recurringBookingsEnabled === true) {
    return "standard";
  }

  return branding?.showRemainingBookings === true ? "standard" : "none";
}

function normalizeBrandingInput(branding: WorkspaceBranding | null): WorkspaceBranding | null {
  const instituteName = branding?.instituteName?.trim() ?? "";
  const address = branding?.address?.trim() ?? "";
  const imageDataUrl = branding?.imageDataUrl?.trim() ?? null;
  const profileImageDataUrl = branding?.profileImageDataUrl?.trim() ?? null;
  const promotionalImageDataUrls = (branding?.promotionalImageDataUrls ?? [])
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, MAX_PROMOTIONAL_IMAGES);
  const advanceBookingWeeks = [1, 2, 3, 4].includes(branding?.advanceBookingWeeks ?? 0)
    ? branding?.advanceBookingWeeks ?? null
    : null;
  const appointmentShareCode = branding?.appointmentShareCode?.trim() || null;
  const appointmentNotesPrompt = branding?.appointmentNotesPrompt?.trim() || DEFAULT_APPOINTMENT_NOTES_PROMPT;
  const appointmentDateOverrides = branding?.appointmentDateOverrides ?? { closedDateKeys: [], openedDateKeys: [] };
  const appointmentDateHoursOverrides = branding?.appointmentDateHoursOverrides ?? [];
  const appointmentWeeklyHoursOverrides = branding?.appointmentWeeklyHoursOverrides ?? [];
  const appointmentLocations = (branding?.appointmentLocations ?? []).map((location, index) => ({
    address: location.address?.trim() ?? "",
    dailyHours: resolveApportionDailySchedule(location),
    id: location.id?.trim() || `location-${index + 1}`,
    ...(location.locationLink?.trim() ? { locationLink: location.locationLink.trim() } : {}),
    name: location.name?.trim() || `Location ${index + 1}`,
    workingDays: location.workingDays?.trim() ?? "",
    workingHours: location.workingHours?.trim() ?? "",
    workingHoursSecondWindow: location.workingHoursSecondWindow?.trim() ?? "",
  }));
  const breakHours = branding?.breakHours?.trim() ?? "";
  const justAddToList = branding?.justAddToList === true;
  const recurringBookingsEnabled = branding?.recurringBookingsEnabled === true;
  const recurringBookingLimit = recurringBookingsEnabled
    && Number.isInteger(branding?.recurringBookingLimit)
    && (branding?.recurringBookingLimit ?? 0) >= 1
    && (branding?.recurringBookingLimit ?? 0) <= 12
    ? branding?.recurringBookingLimit ?? 6
    : recurringBookingsEnabled
      ? 6
      : null;
  const workingDays = branding?.workingDays?.trim() ?? "";
  const workingHours = branding?.workingHours?.trim() ?? "";
  const workingHoursSecondWindow = branding?.workingHoursSecondWindow?.trim() ?? "";
  const showRemainingBookings = branding?.showRemainingBookings === true;
  const appointmentsPerSlot = Number.isFinite(branding?.appointmentsPerSlot) && branding?.appointmentsPerSlot && branding.appointmentsPerSlot > 0
    ? Math.floor(branding.appointmentsPerSlot)
    : null;
  const slotDurationMinutes = [5, 10, 15, 30, 45, 60, 120, 180, 240, 1440].includes(branding?.slotDurationMinutes ?? 0)
    ? branding?.slotDurationMinutes ?? null
    : null;

  if (!instituteName && !address && !imageDataUrl && !profileImageDataUrl && !promotionalImageDataUrls.length && !breakHours && !workingDays && !workingHours && !workingHoursSecondWindow && advanceBookingWeeks === null && appointmentsPerSlot === null && slotDurationMinutes === null && !justAddToList && !recurringBookingsEnabled) {
    return null;
  }

  return {
    address,
    advanceBookingWeeks,
    appointmentDateHoursOverrides,
    appointmentDateOverrides,
    appointmentLocations,
    appointmentShareCode,
    appointmentNotesPrompt,
    appointmentWeeklyHoursOverrides,
    appointmentsPerSlot,
    breakHours,
    imageDataUrl,
    instituteName,
    justAddToList,
    profileImageDataUrl,
    promotionalImageDataUrls,
    recurringBookingLimit,
    recurringBookingsEnabled,
    showRemainingBookings,
    slotDurationMinutes,
    workingHoursSecondWindow,
    workingDays,
    workingHours,
  };
}

function normalizeApportionIdentifier(value: string | null | undefined) {
  return value?.trim().toLowerCase().replace(/[\s()-]/g, "") ?? "";
}

function normalizeOwnerOperatingHoursByIdentifier(
  value: Record<string, ApportionOwnerOperatingHours> | undefined,
) {
  if (!value) {
    return {} as Record<string, ApportionOwnerOperatingHours>;
  }

  return Object.fromEntries(
    Object.entries(value)
      .map(([ownerIdentifier, ownerHours]) => {
        const normalizedOwnerIdentifier = normalizeApportionIdentifier(ownerIdentifier);

        if (!normalizedOwnerIdentifier) {
          return null;
        }

        return [normalizedOwnerIdentifier, ownerHours] as const;
      })
      .filter((entry): entry is readonly [string, ApportionOwnerOperatingHours] => Boolean(entry)),
  );
}

function formatOwnerOperatingHours(ownerHours: ApportionOwnerOperatingHours | null) {
  if (!ownerHours) {
    return "Not specified";
  }

  const workingHours = [ownerHours.workingHours.trim(), ownerHours.workingHoursSecondWindow.trim()]
    .filter(Boolean)
    .join(" and ");

  return workingHours || "Not specified";
}

function toIstDateInputValue(value: string) {
  const istDateTime = toIstDateTimeInputValue(value);
  return istDateTime ? istDateTime.slice(0, 10) : "";
}

function createUtcIsoFromIstDateAndMinutes(dateInput: string, minutesOfDay: number) {
  const [year, month, day] = dateInput.split("-").map((part) => Number.parseInt(part, 10));

  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }

  const utcMs = Date.UTC(
    year,
    month - 1,
    day,
    Math.floor(minutesOfDay / 60),
    minutesOfDay % 60,
    0,
    0,
  ) - (IST_OFFSET_MINUTES * 60 * 1000);
  const date = new Date(utcMs);

  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function getRescheduleSlotStepMinutes(slotDurationMinutes: number) {
  return slotDurationMinutes;
}

function parseRescheduleTimeRange(value: string) {
  const [startValue, endValue] = value.split(/\s*-\s*/);
  const startMinutes = parseBusinessTime(startValue ?? "");
  const endMinutes = parseBusinessTime(endValue ?? "");

  if (startMinutes === null || endMinutes === null) {
    return null;
  }

  return {
    durationMinutes: startMinutes === endMinutes
      ? 24 * 60
      : (endMinutes - startMinutes + (24 * 60)) % (24 * 60),
    startMinutes,
  };
}

function buildRescheduleSlotOptions(input: {
  dateInput: string;
  ownerHours: ApportionOwnerOperatingHours;
}) {
  const slotDurationMinutes = input.ownerHours.slotDurationMinutes ?? 30;
  const slotStepMinutes = getRescheduleSlotStepMinutes(slotDurationMinutes);
  const ranges = [input.ownerHours.workingHours, input.ownerHours.workingHoursSecondWindow]
    .filter((value) => value.trim().length > 0)
    .map((value) => parseRescheduleTimeRange(value))
    .filter((range): range is { durationMinutes: number; startMinutes: number } => Boolean(range));
  const effectiveRanges = ranges.length
    ? ranges
    : [{ durationMinutes: 8 * 60, startMinutes: 10 * 60 }];

  return effectiveRanges.flatMap((range) => {
    const totalSlots = Math.max(0, Math.floor((range.durationMinutes - slotDurationMinutes) / slotStepMinutes) + 1);

    return Array.from({ length: totalSlots }, (_, index) => {
      const slotMinutes = range.startMinutes + (index * slotStepMinutes);
      const startsAtIso = createUtcIsoFromIstDateAndMinutes(input.dateInput, slotMinutes);

      if (!startsAtIso || new Date(startsAtIso).getTime() <= Date.now()) {
        return null;
      }

      return {
        label: `${formatBusinessTime(slotMinutes % (24 * 60))}${slotMinutes >= 24 * 60 ? " (+1 day)" : ""}`,
        value: toIstDateTimeInputValue(startsAtIso),
      };
    }).filter((slot): slot is { label: string; value: string } => Boolean(slot));
  });
}

function createApportionDraftCard(): ApportionDraftCard {
  const draftId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `apportion-draft-${Date.now()}-${Math.round(Math.random() * 100000)}`;

  return {
    appointmentShareCode: "",
    businessTitleQuery: "",
    id: draftId,
    locationId: "",
    notes: "",
    ownerPhoneQuery: "",
    recurrenceMode: "none",
    recurringEndDateKey: toIstDateInputValue(new Date().toISOString()),
    recurringWeekdayKeys: [],
    slotDateKey: toIstDateInputValue(new Date().toISOString()),
    slotTimeInput: "",
  };
}

function getBusinessWeekdayKeyForDateKey(value: string) {
  const date = new Date(`${value}T00:00:00Z`);

  if (Number.isNaN(date.getTime())) {
    return "Sun";
  }

  return BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[date.getUTCDay()] ?? "Sun";
}

function createDateKeyFromDate(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getDraftBookingDateOptions(input: {
  advanceBookingWeeks: number;
  workingDayKeys: string[];
}) {
  const options: Array<{ dateKey: string; disabled: boolean; label: string }> = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const maxDate = new Date(today.getFullYear(), today.getMonth() + 6, today.getDate());

  for (let offset = 0; ; offset += 1) {
    const date = new Date(today);
    date.setDate(today.getDate() + offset);

    if (date > maxDate) {
      break;
    }

    const dateKey = createDateKeyFromDate(date);
    const weekdayKey = BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[date.getDay()] ?? "Sun";
    const isWorkingDay = input.workingDayKeys.includes(weekdayKey);

    options.push({
      dateKey,
      disabled: !isWorkingDay,
      label: `${date.toLocaleDateString(undefined, { day: "numeric", month: "short", weekday: "short", year: "numeric" })}${isWorkingDay ? "" : " (Unavailable)"}`,
    });
  }

  return options;
}

function getFirstAvailableDraftDateKey(input: {
  advanceBookingWeeks: number;
  fallbackDateKey: string;
  workingDayKeys: string[];
}) {
  const options = getDraftBookingDateOptions({
    advanceBookingWeeks: input.advanceBookingWeeks,
    workingDayKeys: input.workingDayKeys,
  });
  const existingOption = options.find((option) => option.dateKey === input.fallbackDateKey && !option.disabled);

  if (existingOption) {
    return existingOption.dateKey;
  }

  return options.find((option) => !option.disabled)?.dateKey ?? input.fallbackDateKey;
}

function isActiveApportionStatus(status: ApportionAppointment["currentStatus"]) {
  return status === "pending" || status === "present-in-person" || status === "pushed-back" || status === "delayed";
}

function getApportionStatusLabel(status: ApportionAppointment["currentStatus"]) {
  switch (status) {
    case "delayed":
      return "Delayed";
    case "present-in-person":
      return "Move in";
    case "done":
      return "Done";
    case "pushed-back":
      return "Pending";
    case "rejected":
      return "Absent";
    case "missed":
      return "Missed";
    case "cancelled":
      return "Cancelled";
    default:
      return "Pending";
  }
}

function getRequesterQueueStatusLabel(input: {
  currentStatus: ApportionAppointment["currentStatus"];
  queuePosition: number | null;
  serviceDateKey: string;
  startsAt: string;
  queueExpiresAt?: string;
}) {
  if (!isActiveApportionStatus(input.currentStatus)) {
    return {
      helperText: null,
      label: getApportionStatusLabel(input.currentStatus),
    };
  }

  const now = new Date();
  const startsAt = new Date(input.startsAt);
  const serviceDateKey = input.serviceDateKey || (Number.isNaN(startsAt.getTime()) ? "" : getIstDateKey(startsAt));

  const queueOpen = input.queueExpiresAt ? now.getTime() < new Date(input.queueExpiresAt).getTime() && serviceDateKey <= getIstDateKey(now) : serviceDateKey === getIstDateKey(now);
  if (!queueOpen || Number.isNaN(startsAt.getTime()) || startsAt.getTime() > now.getTime()) {
    return {
      helperText: null,
      label: "Scheduled",
    };
  }

  if (input.queuePosition === 1) {
    return {
      helperText: null,
      label: "Move in",
    };
  }

  if (input.queuePosition === 2) {
    return {
      helperText: null,
      label: "You are the next",
    };
  }

  if (input.queuePosition !== null && input.queuePosition >= 3 && input.queuePosition <= 5) {
    return {
      helperText: null,
      label: "Be present in person",
    };
  }

  return {
    helperText: null,
    label: "Upcoming",
  };
}

async function fileToDataUrl(file: File) {
  if (!file.type.startsWith("image/") || file.size > MAX_PROMOTIONAL_IMAGE_BYTES) {
    throw new Error("Choose a valid image up to 2 MB.");
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
        return;
      }

      reject(new Error("Unable to read the selected image."));
    };

    reader.onerror = () => reject(new Error("Unable to read the selected image."));
    reader.readAsDataURL(file);
  });
}

async function compressQuestionImageFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choose a valid image file.");
  }
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Unable to read the selected image.")));
    reader.onerror = () => reject(new Error("Unable to read the selected image."));
    reader.readAsDataURL(file);
  });

  if (typeof document === "undefined") {
    return rawDataUrl;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDimension = 720;
        let width = img.naturalWidth || img.width || maxDimension;
        let height = img.naturalHeight || img.height || maxDimension;
        if (width > maxDimension || height > maxDimension) {
          const scale = Math.min(maxDimension / width, maxDimension / height);
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let compressed = canvas.toDataURL("image/webp", 0.65);
        if (!compressed.startsWith("data:image/webp")) {
          compressed = canvas.toDataURL("image/jpeg", 0.65);
        }
        resolve(compressed.length < rawDataUrl.length ? compressed : rawDataUrl);
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

type AdminWorkspaceSection =
  | "analytics-coming-soon"
  | "apportion"
  | "author"
  | "create-groups"
  | "history"
  | "join-groups"
  | "manage-groups"
  | "poll-questions"
  | "poll-schedule"
  | "participants"
  | "pools"
  | "question-bank"
  | "reports-coming-soon"
  | "schedule";

type AdminTestListFilter = "admin" | "both" | "participant";

type AdminResultsMode = "polls" | "tests";

type UnifiedAdminTestListItem = {
  durationMinutes: number;
  hasAdminScope: boolean;
  hasParticipantScope: boolean;
  id: string;
  participantHistoryEntry?: TestHistoryEntry;
  participantTest?: UserDashboardResponse["availableTests"][number];
  poolId: string;
  questionCount: number;
  scheduledTest?: ScheduledTest;
  startsAt: string;
  status: ScheduledTest["status"];
  title: string;
};

type UnifiedAdminPollListItem = {
  hasAdminScope: boolean;
  hasParticipantScope: boolean;
  id: string;
  participantPoll?: ScheduledPoll;
  scheduledPoll?: ScheduledPoll;
  startsAt: string;
  status: ScheduledPoll["status"];
  title: string;
};

type UnifiedAdminPollSeriesItem = UnifiedAdminPollListItem & {
  cycles: UnifiedAdminPollListItem[];
  overallStartsAt: string;
  pendingCycleCount: number;
};

type ShuffledQuestion = {
  displayOptions: string[];
  originalOptionIndexes: number[];
  question: ObjectiveQuestion;
};

type EditableQuestionDraft = {
  correctOptionIndex: number;
  correctOptionIndexes?: number[];
  imageDataUrl?: string | null;
  options: string[];
  prompt: string;
  questionType?: "objective" | "ordering";
};

type BulkQuestionPhoto = {
  dataUrl: string;
  id: string;
  name: string;
};

type EditableGroupDraft = {
  generateInviteLink: boolean;
  inviteJoinMode: "approval-required" | "automatic";
  name: string;
  participantIds: string[];
  shareCode: string | null;
};

type EditablePollScheduleDraft = PollQuestionDraft;

function createEmptyPollScheduleDraft(): EditablePollScheduleDraft {
  return {
    options: ["", ""],
    prompt: "",
    topic: "",
  };
}

const adminTestStatusPriority: Record<ScheduledTest["status"], number> = {
  live: 0,
  scheduled: 1,
  completed: 2,
};

type ParticipantSearchPickerProps = {
  emptyMessage: string;
  inputId: string;
  participants: ParticipantProfile[];
  searchPlaceholder: string;
  selectedIds: string[];
  selectionLabel: string;
  showFullPhoneNumbers?: boolean;
  onChange: (participantIds: string[]) => void;
};

async function readJson<T>(response: Response): Promise<T> {
  return readJsonResponse<T>(response);
}

function getTestReleaseTimestamp(
  test: ScheduledTest | UserDashboardResponse["availableTests"][number],
) {
  if ("updatedAt" in test) {
    return new Date(test.updatedAt).getTime();
  }

  return new Date(getScheduledTestEndTime(test)).getTime();
}

function isLimitPopupMessage(message: string) {
  return message.startsWith("You have utilized all allowable limits of ");
}

function handleWorkspaceActionError(
  error: unknown,
  fallbackMessage: string,
  setFeedback: (message: string | null) => void,
) {
  const message = error instanceof Error ? error.message : fallbackMessage;

  if (typeof window !== "undefined" && isLimitPopupMessage(message)) {
    window.alert(message);
    setFeedback(null);
    return;
  }

  setFeedback(message);
}

function getSectionUpgradePrompt(
  section: AdminWorkspaceSection,
  currentCategory: NormalUserCategory,
): UpgradePrompt | null {
  const currentDefinition = normalUserCategoryDefinitions[currentCategory];

  if (section === "schedule" && currentDefinition.test.maxScheduledTestsPerMonth <= 0) {
    return {
      featureLabel: "Scheduled tests",
      message: "Upgrade to Pro or Pro max",
      showProButton: true,
      showProMaxButton: true,
      targetCategory: "trapit-pro",
    };
  }

  return null;
}

function normalizeParticipantIdentifier(value: string) {
  return value.trim().toLowerCase();
}

function getParticipantIdentifierCandidates(value: string) {
  const normalized = normalizeParticipantIdentifier(value);
  const compact = normalized.replace(/[\s()-]/g, "");
  const digitsOnly = compact.replace(/\D/g, "");
  const candidates = new Set<string>([normalized, compact]);

  if (digitsOnly) {
    candidates.add(digitsOnly);

    if (digitsOnly.length > 10) {
      candidates.add(digitsOnly.slice(-10));
    }
  }

  return candidates;
}

function participantIdentifiersMatch(left: string, right: string) {
  const leftCandidates = getParticipantIdentifierCandidates(left);

  return Array.from(getParticipantIdentifierCandidates(right)).some((candidate) =>
    leftCandidates.has(candidate),
  );
}

function getManagedUserOptionLabel(user: {
  displayName: string | null;
  identifier: string;
}, showFullPhoneNumbers = false) {
  const identifier = formatPhoneNumberForDisplay(user.identifier, { showFullPhoneNumber: showFullPhoneNumbers });

  return user.displayName ? `${user.displayName} - ${identifier}` : identifier;
}

function formatParticipantName(
  identifier: string,
  participants: ParticipantProfile[],
  showFullPhoneNumbers = false,
) {
  const participant = participants.find(
    (entry) => participantIdentifiersMatch(entry.identifier, identifier),
  );

  const maskedIdentifier = formatPhoneNumberForDisplay(identifier, { showFullPhoneNumber: showFullPhoneNumbers });

  if (!participant) {
    return maskedIdentifier;
  }

  const participantIdentifier = formatPhoneNumberForDisplay(participant.identifier, { showFullPhoneNumber: showFullPhoneNumbers });

  return participant.label && participant.label !== participant.identifier
    ? `${participant.label} (${participantIdentifier})`
    : participant.label || participantIdentifier;
}

function normalizeDuplicateQuestionValue(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function createQuestionDuplicateSignature(question: Pick<PersistentQuestion, "options" | "prompt">) {
  return [
    normalizeDuplicateQuestionValue(question.prompt),
    ...question.options.map((option) => normalizeDuplicateQuestionValue(option)),
  ].join("||");
}

function formatQuestionForBulkEdit(question: Pick<PersistentQuestion, "correctOptionIndex" | "correctOptionIndexes" | "options" | "prompt" | "questionType">) {
  const lines = [`Question: ${question.prompt}`];

  question.options.forEach((option, index) => {
    const optionLabel = String.fromCharCode(65 + index);
    lines.push(`Option ${optionLabel}: ${option}`);
  });

  const answerLabel = getCorrectOptionIndexes(question)
    .filter((index) => question.options[index])
    .map((index) => String.fromCharCode(65 + index))
    .join(", ");

  lines.push(`Answer: ${answerLabel}`);

  return lines.join("\n");
}

async function copyTextToClipboard(text: string) {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  if (typeof document === "undefined") {
    throw new Error("Clipboard access is not available in this browser.");
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "true");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);

  const didCopy = document.execCommand("copy");

  document.body.removeChild(textarea);

  if (!didCopy) {
    throw new Error("Unable to copy the question list.");
  }
}

function formatResultParticipantName(
  identifier: string,
  participantName: string | undefined,
  participants: ParticipantProfile[],
  showFullPhoneNumbers = false,
) {
  const fallbackName = formatParticipantName(identifier, participants, showFullPhoneNumbers);

  return participantName?.trim()
    ? `${participantName.trim()} (${fallbackName})`
    : fallbackName;
}

function matchesParticipantSearch(participant: ParticipantProfile, query: string) {
  const normalizedQuery = normalizeParticipantIdentifier(query);

  if (!normalizedQuery) {
    return true;
  }

  const queryDigits = normalizedQuery.replace(/\D/g, "");

  if (queryDigits && queryDigits.length < 10) {
    return false;
  }

  return Array.from(getParticipantIdentifierCandidates(participant.identifier)).some((candidate) =>
    candidate === normalizedQuery,
  );
}

function getParticipantSecondaryText(participant: ParticipantProfile, showFullPhoneNumbers = false) {
  const label = participant.label.trim();
  const identifier = participant.identifier.trim();

  return label && label !== identifier
    ? formatPhoneNumberForDisplay(identifier, { showFullPhoneNumber: showFullPhoneNumbers })
    : null;
}

function ParticipantSearchPicker({
  emptyMessage,
  inputId,
  participants,
  searchPlaceholder,
  selectedIds,
  selectionLabel,
  showFullPhoneNumbers,
  onChange,
}: ParticipantSearchPickerProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const hasSearchQuery = searchQuery.trim().length > 0;
  const selectedParticipants = selectedIds
    .map((participantId) => participants.find((participant) => participant.id === participantId))
    .filter((participant): participant is ParticipantProfile => Boolean(participant));
  const filteredParticipants = hasSearchQuery
    ? participants
        .filter((participant) => !selectedIds.includes(participant.id))
        .filter((participant) => matchesParticipantSearch(participant, searchQuery))
        .slice(0, 8)
    : [];

  function addParticipant(participantId: string) {
    onChange([...selectedIds, participantId]);
    setSearchQuery("");
  }

  function removeParticipant(participantId: string) {
    onChange(selectedIds.filter((currentId) => currentId !== participantId));
  }

  return (
    <div className="field">
      <label htmlFor={inputId}>{selectionLabel}</label>
      <input
        id={inputId}
        placeholder={searchPlaceholder}
        value={searchQuery}
        onChange={(event) => setSearchQuery(event.target.value)}
      />

      {participants.length ? (
        filteredParticipants.length ? (
          <div className="search-dropdown-list">
            {filteredParticipants.map((participant) => (
              <button
                className="search-dropdown-item"
                key={`${inputId}-${participant.id}`}
                type="button"
                onClick={() => addParticipant(participant.id)}
              >
                <span>{participant.label}</span>
                {getParticipantSecondaryText(participant, showFullPhoneNumbers) ? (
                  <span className="muted-text">{getParticipantSecondaryText(participant, showFullPhoneNumbers)}</span>
                ) : null}
              </button>
            ))}
          </div>
        ) : hasSearchQuery ? (
          searchQuery.trim().replace(/\D/g, "").length >= 10 ? (
            <p className="muted-text">No participant was found for that exact phone number.</p>
          ) : null
        ) : null
      ) : (
        <p className="muted-text">Add participants first, then include them in a group.</p>
      )}

      {selectedParticipants.length ? (
        <div className="selected-token-list">
          {selectedParticipants.map((participant) => (
            <button
              className="selected-token"
              key={`${inputId}-selected-${participant.id}`}
              type="button"
              onClick={() => removeParticipant(participant.id)}
            >
              <span>{participant.label}</span>
              {getParticipantSecondaryText(participant, showFullPhoneNumbers) ? (
                <span className="muted-text">{getParticipantSecondaryText(participant, showFullPhoneNumbers)}</span>
              ) : null}
              <span className="muted-text">Remove</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="muted-text">{emptyMessage}</p>
      )}
    </div>
  );
}

type AdminQuestionWorkspaceProps = {
  currentActorRole: "admin" | "user";
  currentAdminIdentifier: string | null;
  currentUserCategory: NormalUserCategory | null;
  initialAppointmentId?: string;
  initialApportionAction?: "appointments" | "business" | "search" | null;
  initialJoinTarget?: JoinTarget | null;
  initialOpenSection?: AdminWorkspaceSection;
  initialResultsMode?: AdminResultsMode;
  isSuperAdmin: boolean;
  previousSignInAt: string | null;
};

export function AdminQuestionWorkspace({
  currentActorRole,
  currentAdminIdentifier,
  currentUserCategory,
  initialAppointmentId,
  initialApportionAction,
  initialJoinTarget,
  initialOpenSection,
  initialResultsMode,
  isSuperAdmin,
  previousSignInAt,
}: AdminQuestionWorkspaceProps) {
  const pathname = usePathname();
  const [joinTarget, setJoinTarget] = useState<JoinTarget | null>(initialJoinTarget ?? null);
  const [isSearchTestOpen, setIsSearchTestOpen] = useState(false);
  const [isMyAppointmentsOpen, setIsMyAppointmentsOpen] = useState(initialApportionAction === "appointments");
  const [categoryAssignmentCategory, setCategoryAssignmentCategory] = useState<NormalUserCategory>(currentUserCategory ?? "trapit-normal");
  const [categoryAssignmentDurationMonths, setCategoryAssignmentDurationMonths] = useState<3 | 12>(3);
  const [categoryAssignmentIdentifier, setCategoryAssignmentIdentifier] = useState("");
  const [categoryFeedback, setCategoryFeedback] = useState<string | null>(null);
  const [categoryManagement, setCategoryManagement] = useState<SuperAdminCategoryManagementResponse | null>(null);
  const [categoryManagementFeedback, setCategoryManagementFeedback] = useState<string | null>(null);
  const [isManageUpgradesPanelOpen, setIsManageUpgradesPanelOpen] = useState(false);
  const [isUnregisteredUsersOpen, setIsUnregisteredUsersOpen] = useState(false);
  const [isWhatsAppInboxOpen, setIsWhatsAppInboxOpen] = useState(false);
  const [whatsAppInboxPhone, setWhatsAppInboxPhone] = useState<string | null>(null);
  const [whatsAppUnreadByPhone, setWhatsAppUnreadByPhone] = useState<Array<{ phone: string; unreadCount: number }>>([]);
  const refreshWhatsAppUnread = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/whatsapp-inbox", { cache: "no-store" });
      if (!response.ok) return;
      const payload = (await response.json()) as { threads?: Array<{ phone: string; unreadCount: number }> };
      setWhatsAppUnreadByPhone((payload.threads ?? []).filter((thread) => thread.unreadCount > 0));
    } catch {
      // The unread indicator simply keeps its last value until the next poll.
    }
  }, []);
  useEffect(() => {
    if (!isSuperAdmin) return;
    void refreshWhatsAppUnread();
    const timer = window.setInterval(() => void refreshWhatsAppUnread(), 30_000);
    return () => window.clearInterval(timer);
  }, [isSuperAdmin, refreshWhatsAppUnread]);
  const [categorySearchQuery, setCategorySearchQuery] = useState("");
  const [categorySnapshot, setCategorySnapshot] = useState<UserCategorySnapshotResponse | null>(null);
  const [isUpgradePanelOpen, setIsUpgradePanelOpen] = useState(false);
  const [upgradePrompt, setUpgradePrompt] = useState<UpgradePrompt | null>(null);
  const [editingGroupDraft, setEditingGroupDraft] = useState<EditableGroupDraft | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingQuestionDraft, setEditingQuestionDraft] = useState<EditableQuestionDraft | null>(null);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [isEditingQuestionPool, setIsEditingQuestionPool] = useState(false);
  const [poolQuestionDrafts, setPoolQuestionDrafts] = useState<Record<string, EditableQuestionDraft>>({});
  const [bulkQuestionPhotos, setBulkQuestionPhotos] = useState<BulkQuestionPhoto[]>([]);
  const [isUploadingBulkPhotos, setIsUploadingBulkPhotos] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [groupFeedback, setGroupFeedback] = useState<string | null>(null);
  const [groupGenerateInviteLink, setGroupGenerateInviteLink] = useState(false);
  const [groupInviteJoinMode, setGroupInviteJoinMode] = useState<"approval-required" | "automatic">("approval-required");
  const [groupJoinRequests, setGroupJoinRequests] = useState<GroupJoinRequest[]>([]);
  const [joinedGroupMemberships, setJoinedGroupMemberships] = useState<GroupMembershipRecord[]>([]);
  const [ownedGroupMemberships, setOwnedGroupMemberships] = useState<GroupMembershipRecord[]>([]);
  const [groupNameDrafts, setGroupNameDrafts] = useState<Record<string, string>>({});
  const [groupMemberSearchByGroupId, setGroupMemberSearchByGroupId] = useState<Record<string, string>>({});
  const [groupQrCodes, setGroupQrCodes] = useState<Record<string, string>>({});
  const [groupAttendanceOffsetByRecordId, setGroupAttendanceOffsetByRecordId] = useState<Record<string, number>>({});
  const [groupPaymentOffsetByRecordId, setGroupPaymentOffsetByRecordId] = useState<Record<string, number>>({});
  const [groupIntroAdminPhoneByRecordId, setGroupIntroAdminPhoneByRecordId] = useState<Record<string, string>>({});
  const [isPaymentsModalOpen, setIsPaymentsModalOpen] = useState(false);
  const [payoutAccount, setPayoutAccount] = useState<{
    linkedAccountId: string;
    status: "created" | "onboarding" | "verified";
    updatedAt: string;
  } | null>(null);
  const [isOnboardingPayout, setIsOnboardingPayout] = useState(false);
  const [payoutFeedback, setPayoutFeedback] = useState<string | null>(null);
  const [groupPaymentPromptGroup, setGroupPaymentPromptGroup] = useState<{
    amountDraft: string;
    commitmentDraft: string;
    currentEnabled: boolean;
    groupId: string;
    groupName: string;
  } | null>(null);
  const [groupPaymentPromptFeedback, setGroupPaymentPromptFeedback] = useState<string | null>(null);
  const [groupPayCommitPrompt, setGroupPayCommitPrompt] = useState<{
    accepted: boolean;
    amountInr: number;
    groupName: string;
    monthKey: string;
    record: GroupMembershipRecord;
    text: string;
  } | null>(null);
  const [groupPaymentDetail, setGroupPaymentDetail] = useState<{
    groupName: string;
    memberLabel: string;
    monthLabel: string;
    payment: GroupMonthlyPaymentRecord;
  } | null>(null);
  const [isProcessingGroupPaymentKey, setIsProcessingGroupPaymentKey] = useState<string | null>(null);
  const [isContactUsOpen, setIsContactUsOpen] = useState(false);
  const [isNotificationsModalOpen, setIsNotificationsModalOpen] = useState(false);
  const [whatsappNotificationsEnabled, setWhatsappNotificationsEnabled] = useState(true);
  const [isSavingWhatsappPreference, setIsSavingWhatsappPreference] = useState(false);
  const [isWhatsAppScheduleConfirmOpen, setIsWhatsAppScheduleConfirmOpen] = useState(false);
  const [isProcessingRazorpayUpgrade, setIsProcessingRazorpayUpgrade] = useState(false);
  const [superAdminUpgradePendingRow, setSuperAdminUpgradePendingRow] = useState<{
    identifier: string;
    targetCategory: NormalUserCategory;
    userSub: string | null;
  } | null>(null);
  const [isCreateGroupPanelOpen, setIsCreateGroupPanelOpen] = useState(false);
  const [groupSearchFeedback, setGroupSearchFeedback] = useState<string | null>(null);
  const [groupSearchPhoneNumber, setGroupSearchPhoneNumber] = useState("");
  const [groupSearchResults, setGroupSearchResults] = useState<ParticipantGroup[]>([]);
  const [groupName, setGroupName] = useState("");
  const [history, setHistory] = useState<TestHistoryEntry[]>([]);
  const [availableApportionBusinesses, setAvailableApportionBusinesses] = useState<ApportionBusinessLookup[]>([]);
  const [apportionAvailabilityLoadingShareCode, setApportionAvailabilityLoadingShareCode] = useState<string | null>(null);
  const [apportionSlotCountsByShareCode, setApportionSlotCountsByShareCode] = useState<Record<string, Record<string, number>>>({});
  const [apportionDraftCards, setApportionDraftCards] = useState<ApportionDraftCard[]>([]);
  const [ownerApportionAppointments, setOwnerApportionAppointments] = useState<ApportionAppointment[]>([]);
  const [apportionInvitations, setApportionInvitations] = useState<ApportionInvitation[]>([]);
  const [ownerOperatingHoursByIdentifier, setOwnerOperatingHoursByIdentifier] = useState<Record<string, ApportionOwnerOperatingHours>>({});
  const [appointmentOperatingHoursById, setAppointmentOperatingHoursById] = useState<Record<string, ApportionOwnerOperatingHours>>({});
  const [brandingFeedback, setBrandingFeedback] = useState<string | null>(null);
  const [brandingAddress, setBrandingAddress] = useState("");
  const [brandingLocationLink, setBrandingLocationLink] = useState("");
  const [brandingImageDataUrl, setBrandingImageDataUrl] = useState<string | null>(null);
  const [brandingInstituteName, setBrandingInstituteName] = useState("");
  const [brandingProfileImageDataUrl, setBrandingProfileImageDataUrl] = useState<string | null>(null);
  const [brandingPromotionalImageDataUrls, setBrandingPromotionalImageDataUrls] = useState<string[]>([]);
  const [isApportionAddAppointmentOpen, setIsApportionAddAppointmentOpen] = useState(false);
  const [isApportionBusinessPanelOpen, setIsApportionBusinessPanelOpen] = useState(false);
  const [isBrandingDragActive, setIsBrandingDragActive] = useState(false);
  const [businessAdvanceBookingWeeks, setBusinessAdvanceBookingWeeks] = useState("4");
  const [businessAppointmentQrCode, setBusinessAppointmentQrCode] = useState<string | null>(null);
  const [personalAddressLimit, setPersonalAddressLimit] = useState(2);
  const [businessQrError, setBusinessQrError] = useState<string | null>(null);
  const [businessAppointmentShareCode, setBusinessAppointmentShareCode] = useState<string | null>(null);
  const [businessAppointmentsPerSlot, setBusinessAppointmentsPerSlot] = useState("1");
  const [businessAppointmentNotesPrompt, setBusinessAppointmentNotesPrompt] = useState(DEFAULT_APPOINTMENT_NOTES_PROMPT);
  const [businessBookingBehaviorMode, setBusinessBookingBehaviorMode] = useState<BookingBehaviorMode>("queue");
  const [businessRecurringBookingLimit, setBusinessRecurringBookingLimit] = useState("6");
  const [businessSlotDurationMinutes, setBusinessSlotDurationMinutes] = useState("10");
  const [businessLocationName, setBusinessLocationName] = useState("Location 1");
  const [businessWorkingDays, setBusinessWorkingDays] = useState("");
  const [businessWorkingHours, setBusinessWorkingHours] = useState("");
  const [businessWorkingHoursSecondWindow, setBusinessWorkingHoursSecondWindow] = useState("");
  const [businessDailyHours, setBusinessDailyHours] = useState<AppointmentDailyHours[]>(resolveApportionDailySchedule({}));
  const [personalConsultationLocationIds, setPersonalConsultationLocationIds] = useState<string[]>([]);
  const [businessCustomizedWeekdays, setBusinessCustomizedWeekdays] = useState<number[]>([]);
  const [businessDateOverrides, setBusinessDateOverrides] = useState({ closedDateKeys: [] as string[], openedDateKeys: [] as string[] });
  const [businessDateHoursOverrides, setBusinessDateHoursOverrides] = useState<AppointmentDateHoursOverride[]>([]);
  const [businessWeeklyHoursOverrides, setBusinessWeeklyHoursOverrides] = useState<AppointmentWeeklyHoursOverride[]>([]);
  const [businessSecondLocation, setBusinessSecondLocation] = useState({
    address: "",
    locationLink: "",
    enabled: false,
    name: "Location 2",
    dailyHours: resolveApportionDailySchedule({}),
    customizedWeekdays: [] as number[],
    workingDays: "",
    workingHours: "",
    workingHoursSecondWindow: "",
  });
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<BulkImportPreview | null>(null);
  const [importText, setImportText] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [isApportionUpdating, setIsApportionUpdating] = useState(false);
  const [isOverflowMenuOpen, setIsOverflowMenuOpen] = useState(false);
  const [isTestAddQuestionOpen, setIsTestAddQuestionOpen] = useState(false);
  const [isPollAddQuestionOpen, setIsPollAddQuestionOpen] = useState(false);
  const [isPollImporting, setIsPollImporting] = useState(false);
  const [isPollOcrImportOpen, setIsPollOcrImportOpen] = useState(true);
  const [isSearchingGroups, setIsSearchingGroups] = useState(false);
  const [isSendingGroupRequest, setIsSendingGroupRequest] = useState<string | null>(null);
  const [leaderboards, setLeaderboards] = useState<TestLeaderboard[]>([]);
  const [openSection, setOpenSection] = useState<AdminWorkspaceSection | null>(initialOpenSection ?? "history");
  const [outgoingGroupJoinRequests, setOutgoingGroupJoinRequests] = useState<GroupJoinRequest[]>([]);
  const [participantPolls, setParticipantPolls] = useState<ScheduledPoll[]>([]);
  const [availableGames, setAvailableGames] = useState<AvailableGameSummary[]>([]);
  const [activeParticipantName, setActiveParticipantName] = useState("");
  const [activeParticipantTestId, setActiveParticipantTestId] = useState<string | null>(null);
  const [currentParticipantQuestionIndex, setCurrentParticipantQuestionIndex] = useState(0);
  const [participantTestHistory, setParticipantTestHistory] = useState<TestHistoryEntry[]>([]);
  const [participantTests, setParticipantTests] = useState<UserDashboardResponse["availableTests"]>([]);
  const [requesterApportionAppointments, setRequesterApportionAppointments] = useState<ApportionAppointment[]>([]);
  const [participantAnswers, setParticipantAnswers] = useState<Record<string, number | undefined>>({});
  const [participantNamesByTest, setParticipantNamesByTest] = useState<Record<string, string>>({});
  const [participantRemainingMs, setParticipantRemainingMs] = useState<number | null>(null);
  const [participantResult, setParticipantResult] = useState<TestResult | null>(null);
  const [participantReviewByTestId, setParticipantReviewByTestId] = useState<Record<string, UserTestReviewResponse>>({});
  const [participantReviewLoadingByTestId, setParticipantReviewLoadingByTestId] = useState<Record<string, boolean>>({});
  const [participantStartedAt, setParticipantStartedAt] = useState<string | null>(null);
  const [participantGroups, setParticipantGroups] = useState<ParticipantGroup[]>([]);
  const [participants, setParticipants] = useState<ParticipantProfile[]>([]);
  const [rescheduleAppointmentId, setRescheduleAppointmentId] = useState<string | null>(null);
  const [rescheduleDateInput, setRescheduleDateInput] = useState("");
  const [rescheduleDateTimeInput, setRescheduleDateTimeInput] = useState("");
  const [pollFeedback, setPollFeedback] = useState<string | null>(null);
  const [pollImportFeedback, setPollImportFeedback] = useState<string | null>(null);
  const [pollImportPreview, setPollImportPreview] = useState<PollBulkImportPreview | null>(null);
  const [pollImportText, setPollImportText] = useState("");
  const [pollQrCodes, setPollQrCodes] = useState<Record<string, string>>({});
  const [pollQuestions, setPollQuestions] = useState<PersistentPollQuestion[]>([]);
  const [editingPollQuestionDraft, setEditingPollQuestionDraft] = useState<PollQuestionDraft | null>(null);
  const [editingPollQuestionId, setEditingPollQuestionId] = useState<string | null>(null);
  const [selectedPollQuestionIds, setSelectedPollQuestionIds] = useState<string[]>([]);
  const [editingScheduledPollId, setEditingScheduledPollId] = useState<string | null>(null);
  const [pollScheduleAnonymous, setPollScheduleAnonymous] = useState(false);
  const [pollScheduleGenerateQrCode, setPollScheduleGenerateQrCode] = useState(false);
  const [pollScheduleGroupIds, setPollScheduleGroupIds] = useState<string[]>([]);
  const [pollScheduleOpenRequiresRegistration, setPollScheduleOpenRequiresRegistration] = useState(false);
  const [pollScheduleParticipantType, setPollScheduleParticipantType] = useState<PollParticipantType>("registered");
  const [pollScheduleTypedDrafts, setPollScheduleTypedDrafts] = useState<EditablePollScheduleDraft[]>([]);
  const [pollScheduleQuestionIds, setPollScheduleQuestionIds] = useState<string[]>([]);
  const [pollScheduleRepeat, setPollScheduleRepeat] = useState(false);
  const [pollScheduleCadence, setPollScheduleCadence] = useState<PollRecurrenceFrequency>("weekly");
  const [pollScheduleAccessMode, setPollScheduleAccessMode] = useState<"yes" | "no" | "open">("yes");
  const [pollScheduleTitle, setPollScheduleTitle] = useState("");
  const [scheduledPolls, setScheduledPolls] = useState<ScheduledPoll[]>([]);
  const [testQrCodes, setTestQrCodes] = useState<Record<string, string>>({});
  const [poolFeedback, setPoolFeedback] = useState<string | null>(null);
  const [poolName, setPoolName] = useState("");
  const [poolRenameName, setPoolRenameName] = useState("");
  const [isPoolNameEditing, setIsPoolNameEditing] = useState(false);
  const poolRenameInputRef = useRef<HTMLInputElement | null>(null);
  const lastLocalMutationMsRef = useRef(0);
  const [poolShareSearch, setPoolShareSearch] = useState("");
  const [pools, setPools] = useState<WorkspaceQuestionPool[]>([]);
  const [poolCreationCapability, setPoolCreationCapability] = useState<PoolsResponse["creationCapability"] | null>(null);
  const [authorPoolId, setAuthorPoolId] = useState("");
  const [isOcrImportOpen, setIsOcrImportOpen] = useState(false);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [selectedQuestionBankPoolId, setSelectedQuestionBankPoolId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<WorkspaceQuestion[]>([]);
  const [reviewByTestId, setReviewByTestId] = useState<Record<string, AdminTestReviewResponse>>({});
  const [reviewEditDraftsByKey, setReviewEditDraftsByKey] = useState<Record<string, EditableQuestionDraft>>({});
  const [reviewLoadingByTestId, setReviewLoadingByTestId] = useState<Record<string, boolean>>({});
  const [resultsMode, setResultsMode] = useState<AdminResultsMode>(initialResultsMode ?? "tests");
  const [expandedOpenPollResultIds, setExpandedOpenPollResultIds] = useState<string[]>([]);
  const [collapsedTestResultIds, setCollapsedTestResultIds] = useState<string[]>([]);
  const [copiedLinkKey, setCopiedLinkKey] = useState<string | null>(null);
  const [editingScheduledTestId, setEditingScheduledTestId] = useState<string | null>(null);
  const [scheduleDurationMinutes, setScheduleDurationMinutes] = useState("30");
  const [scheduleFeedback, setScheduleFeedback] = useState<string | null>(null);
  const [isGameMode, setIsGameMode] = useState(false);
  const [assessmentKind, setAssessmentKind] = useState<"standard" | "instant">("standard");
  const [scheduleRepeats, setScheduleRepeats] = useState(false);
  const [overallGamePoints, setOverallGamePoints] = useState(0);
  const [scheduleParticipantGroupIds, setScheduleParticipantGroupIds] = useState<string[]>([]);
  const [scheduleParticipantIds, setScheduleParticipantIds] = useState<string[]>([]);
  const [schedulePoolId, setSchedulePoolId] = useState("");
  const [scheduleQuestionCount, setScheduleQuestionCount] = useState("20");
  const [scheduleRepeatMode, setScheduleRepeatMode] = useState<TestRepeatMode>("none");
  const [scheduleRepeatInstanceCount, setScheduleRepeatInstanceCount] = useState("1");
  const [scheduleStartsAtInput, setScheduleStartsAtInput] = useState(createDefaultScheduleTime());
  const [scheduleTitle, setScheduleTitle] = useState("");
  const [scheduledTests, setScheduledTests] = useState<ScheduledTest[]>([]);
  const [selectedGroupParticipantIds, setSelectedGroupParticipantIds] = useState<string[]>([]);
  const [summary, setSummary] = useState<HistoryResponse["summary"]>({
    attempts: 0,
    groups: 0,
    participants: 0,
    pools: 0,
    questions: 0,
    scheduledTests: 0,
  });
  const [testListFilter, setTestListFilter] = useState<AdminTestListFilter>("both");
  const [toolbarMenuView, setToolbarMenuView] = useState<"menu" | "user-details">("menu");
  const [visibleParticipantReviewTestIds, setVisibleParticipantReviewTestIds] = useState<string[]>([]);
  const [visibleReviewTestIds, setVisibleReviewTestIds] = useState<string[]>([]);
  const [workspaceBranding, setWorkspaceBranding] = useState<WorkspaceBranding | null>(null);
  const [businessPanelRevision, setBusinessPanelRevision] = useState(0);
  const [ownerDelegated, setOwnerDelegated] = useState(false);
  const [adminDelegated, setAdminDelegated] = useState(false);
  const [isSavingBusiness, setIsSavingBusiness] = useState(false);
  const [isBrandingDraftDirty, setIsBrandingDraftDirty] = useState(false);
  const businessSavePendingRef = useRef(false);
  const workspaceRefreshQueue = useRef(createRefreshQueue());
  const apportionUpdatePendingRef = useRef(false);
  const participantAnswersRef = useRef<Record<string, number | undefined>>({});
  const participantIsSubmittingRef = useRef(false);
  const brandingFileInputRef = useRef<HTMLInputElement | null>(null);
  const brandingProfileFileInputRef = useRef<HTMLInputElement | null>(null);
  const isBrandingDraftDirtyRef = useRef(false);
  const copiedLinkTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toolbarMenuRef = useRef<HTMLDivElement | null>(null);

  function syncBrandingDraft(branding: WorkspaceBranding | null) {
    const firstLocation = branding?.appointmentLocations?.[0];
    const secondLocation = branding?.appointmentLocations?.[1];
    const firstDailyHours = resolveApportionDailySchedule(firstLocation ?? {
      workingDays: branding?.workingDays ?? "",
      workingHours: branding?.workingHours ?? "",
      workingHoursSecondWindow: branding?.workingHoursSecondWindow ?? "",
    });
    const secondDailyHours = resolveApportionDailySchedule(secondLocation ?? {});
    setBrandingAddress(firstLocation?.address ?? branding?.address ?? "");
    setBrandingLocationLink(firstLocation?.locationLink ?? "");
    setBrandingInstituteName(branding?.instituteName ?? "");
    setBrandingImageDataUrl(branding?.imageDataUrl ?? null);
    setBrandingProfileImageDataUrl(branding?.profileImageDataUrl ?? null);
    setBrandingPromotionalImageDataUrls(branding?.promotionalImageDataUrls ?? []);
    setBusinessAdvanceBookingWeeks("4");
    setBusinessAppointmentsPerSlot(String(Math.min(6, Math.max(1, branding?.appointmentsPerSlot ?? 1))));
    setBusinessAppointmentNotesPrompt(branding?.appointmentNotesPrompt ?? DEFAULT_APPOINTMENT_NOTES_PROMPT);
    setBusinessBookingBehaviorMode(branding ? getBookingBehaviorMode(branding) : "queue");
    setBusinessRecurringBookingLimit(String(branding?.recurringBookingLimit ?? 6));
    setBusinessSlotDurationMinutes(String(branding?.slotDurationMinutes ?? 10));
    setBusinessLocationName(firstLocation?.name ?? "Location 1");
    setBusinessWorkingDays(firstLocation?.workingDays ?? branding?.workingDays ?? "");
    setBusinessWorkingHours(firstLocation?.workingHours ?? branding?.workingHours ?? "");
    setBusinessWorkingHoursSecondWindow(firstLocation?.workingHoursSecondWindow ?? branding?.workingHoursSecondWindow ?? "");
    setBusinessDailyHours(firstDailyHours);
    setBusinessCustomizedWeekdays(getCustomizedScheduleWeekdays(firstDailyHours, firstLocation?.workingDays ?? branding?.workingDays ?? ""));
    setBusinessDateOverrides(branding?.appointmentDateOverrides ?? { closedDateKeys: [], openedDateKeys: [] });
    setBusinessDateHoursOverrides(branding?.appointmentDateHoursOverrides ?? []);
    setBusinessWeeklyHoursOverrides(branding?.appointmentWeeklyHoursOverrides ?? []);
    setBusinessSecondLocation({
      address: secondLocation?.address ?? "",
      locationLink: secondLocation?.locationLink ?? "",
      enabled: Boolean(secondLocation),
      dailyHours: secondDailyHours,
      customizedWeekdays: getCustomizedScheduleWeekdays(secondDailyHours, secondLocation?.workingDays ?? ""),
      name: secondLocation?.name ?? "Location 2",
      workingDays: secondLocation?.workingDays ?? "",
      workingHours: secondLocation?.workingHours ?? "",
      workingHoursSecondWindow: secondLocation?.workingHoursSecondWindow ?? "",
    });
  }

  function markBrandingDraftDirty() {
    isBrandingDraftDirtyRef.current = true;
    setIsBrandingDraftDirty(true);
  }

  function loadWorkspace(options?: { silent?: boolean }) {
    return workspaceRefreshQueue.current(() => loadWorkspaceData(options));
  }

  async function loadWorkspaceData(options?: { silent?: boolean }) {
    if (!options?.silent) {
      setIsLoading(true);
    }

    try {
      const brandingAndApportionPromise = Promise.allSettled([
        fetch("/api/admin/branding").then(readJson<BrandingResponse>),
        fetch("/api/user/apportion").then(readJson<ApportionDashboardResponse>),
      ]);
      const userDashboardBatchPromise = Promise.all([
        fetch("/api/user/dashboard").then(readJson<UserDashboardResponse>),
        currentActorRole === "user"
          ? fetch("/api/admin/participants").then(readJson<ParticipantsResponse>)
          : Promise.resolve<ParticipantsResponse | null>(null),
        !isSuperAdmin
          ? fetch("/api/user/category").then(readJson<UserCategorySnapshotResponse>).catch(() => null)
          : Promise.resolve<UserCategorySnapshotResponse | null>(null),
        isSuperAdmin
          ? fetch("/api/admin/user-categories").then(readJson<SuperAdminCategoryManagementResponse>)
          : Promise.resolve<SuperAdminCategoryManagementResponse | null>(null),
      ]);
      const roleBatchPromise = currentActorRole === "user"
        ? Promise.all([
            fetch("/api/admin/questions").then(readJson<QuestionApiResponse>),
            fetch("/api/admin/pools").then(readJson<PoolsResponse>),
            fetch("/api/admin/tests").then(readJson<ScheduledTestsResponse>),
            fetch("/api/admin/polls").then(readJson<PollsResponse>).catch(() => ({ pollQuestions: [] as PersistentPollQuestion[], scheduledPolls: [] as ScheduledPoll[] })),
          ])
        : Promise.all([
            fetch("/api/admin/questions").then(readJson<QuestionApiResponse>),
            fetch("/api/admin/pools").then(readJson<PoolsResponse>),
            fetch("/api/admin/participants").then(readJson<ParticipantsResponse>),
            fetch("/api/admin/tests").then(readJson<ScheduledTestsResponse>),
            fetch("/api/admin/history").then(readJson<HistoryResponse>),
            fetch("/api/admin/polls").then(readJson<PollsResponse>),
          ]);

      const [brandingResult, apportionResult] = await brandingAndApportionPromise;

      if (brandingResult.status === "fulfilled") {
        setWorkspaceBranding(brandingResult.value.branding);
        if (!isBrandingDraftDirtyRef.current) {
          syncBrandingDraft(brandingResult.value.branding);
        }
      }
      if (apportionResult.status === "fulfilled") {
        const apportionPayload = apportionResult.value;
        const fallbackCode = brandingResult.status === "fulfilled" ? brandingResult.value.branding?.appointmentShareCode ?? null : null;
        setBusinessAppointmentShareCode(apportionPayload.appointmentShareCode ?? fallbackCode);
        setAvailableApportionBusinesses(apportionPayload.availableBusinesses ?? []);
        setOwnerApportionAppointments(apportionPayload.ownerAppointments);
        setApportionInvitations(apportionPayload.invitations ?? []);
        setAppointmentOperatingHoursById(apportionPayload.appointmentOperatingHoursById ?? {});
        setOwnerOperatingHoursByIdentifier(
          normalizeOwnerOperatingHoursByIdentifier(apportionPayload.ownerOperatingHoursByIdentifier),
        );
        setRequesterApportionAppointments(apportionPayload.requesterAppointments);
      } else if (brandingResult.status === "fulfilled") {
        setBusinessAppointmentShareCode(brandingResult.value.branding?.appointmentShareCode ?? null);
      }

      if (!options?.silent) {
        setIsLoading(false);
      }

      const [userDashboardPayload, userParticipantsPayload, categorySnapshotPayload, categoryManagementPayload] =
        await userDashboardBatchPromise;

      setOutgoingGroupJoinRequests(userDashboardPayload.groupJoinRequests);
      setAvailableGames(userDashboardPayload.availableGames);
      setParticipantPolls(userDashboardPayload.availablePolls);
      setParticipantTests(userDashboardPayload.availableTests);
      setParticipantTestHistory(userDashboardPayload.history);
      setOverallGamePoints(userDashboardPayload.overallGamePoints);
      setCategorySnapshot(categorySnapshotPayload);
      setCategoryManagement(categoryManagementPayload);

      if (currentActorRole === "user") {
        const [questionsPayload, poolsPayload, testsPayload, pollsPayload] =
          await (roleBatchPromise as Promise<[QuestionApiResponse, PoolsResponse, ScheduledTestsResponse, PollsResponse]>);

        setQuestions(questionsPayload.questions);
        setPools(poolsPayload.pools);
        setScheduledTests(testsPayload.scheduledTests);
        setPollQuestions(pollsPayload.pollQuestions);
        setScheduledPolls(pollsPayload.scheduledPolls);
        setPoolCreationCapability(poolsPayload.creationCapability);
        setParticipants(userParticipantsPayload?.participants ?? []);
        setParticipantGroups(userParticipantsPayload?.participantGroups ?? []);
        setGroupJoinRequests(userParticipantsPayload?.groupJoinRequests ?? []);
        setJoinedGroupMemberships(userParticipantsPayload?.joinedGroupMemberships ?? []);
        setOwnedGroupMemberships(userParticipantsPayload?.ownedGroupMemberships ?? []);
        setSelectedQuestionBankPoolId((currentPoolId) =>
          currentPoolId && poolsPayload.pools.some((pool) => pool.id === currentPoolId)
            ? currentPoolId
            : null,
        );
        return;
      }

      const [questionsPayload, poolsPayload, participantsPayload, testsPayload, historyPayload, pollsPayload] =
        await (roleBatchPromise as Promise<[QuestionApiResponse, PoolsResponse, ParticipantsResponse, ScheduledTestsResponse, HistoryResponse, PollsResponse]>);

      setQuestions(questionsPayload.questions);
      setPools(poolsPayload.pools);
      setPoolCreationCapability(poolsPayload.creationCapability);
      setParticipants(participantsPayload.participants);
      setParticipantGroups(participantsPayload.participantGroups);
      setGroupJoinRequests(participantsPayload.groupJoinRequests);
      setJoinedGroupMemberships(participantsPayload.joinedGroupMemberships ?? []);
      setOwnedGroupMemberships(participantsPayload.ownedGroupMemberships ?? []);
      setPollQuestions(pollsPayload.pollQuestions);
      setScheduledPolls(pollsPayload.scheduledPolls);
      setScheduledTests(testsPayload.scheduledTests);
      setHistory(historyPayload.history);
      setLeaderboards(historyPayload.leaderboards);
      setSummary(historyPayload.summary);

      setSelectedQuestionBankPoolId((currentPoolId) =>
        currentPoolId && poolsPayload.pools.some((pool) => pool.id === currentPoolId)
          ? currentPoolId
          : null,
      );

    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to load the admin workspace.");
    } finally {
      if (!options?.silent) {
        setIsLoading(false);
      }
    }
  }

  useEffect(() => {
    if (initialApportionAction === "search") setIsApportionAddAppointmentOpen(true);
    if (initialApportionAction === "business") setIsApportionBusinessPanelOpen(true);
    // Run once for the deep link that opened the dashboard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function handleRefreshRequest() {
      void loadWorkspace({ silent: true });
    }

    window.addEventListener(WORKSPACE_REFRESH_EVENT, handleRefreshRequest);
    return () => window.removeEventListener(WORKSPACE_REFRESH_EVENT, handleRefreshRequest);
  }, []);

  useEffect(() => {
    void loadWorkspace();
    void (async () => {
      try {
        const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
        const callbackMode = params?.get("payoutOnboarding");
        const callbackAccountId = params?.get("accountId")?.trim() ?? "";
        if (callbackMode === "callback" && callbackAccountId) {
          const completed = await readJson<{
            payoutAccount: { linkedAccountId: string; status: "created" | "onboarding" | "verified"; updatedAt: string } | null;
          }>(
            await fetch("/api/user/payments", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "complete-onboarding",
                linkedAccountId: callbackAccountId,
              }),
            }),
          );
          setPayoutAccount(completed.payoutAccount);
          setPayoutFeedback("Bank account verified and linked via Razorpay.");
          setIsPaymentsModalOpen(true);
          if (typeof window !== "undefined") {
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete("payoutOnboarding");
            cleanUrl.searchParams.delete("accountId");
            window.history.replaceState({}, "", cleanUrl.toString());
          }
          return;
        }
        const payload = await readJson<{
          payoutAccount: { linkedAccountId: string; status: "created" | "onboarding" | "verified"; updatedAt: string } | null;
        }>(await fetch("/api/user/payments"));
        setPayoutAccount(payload.payoutAccount);
      } catch {
        // Ignore payout status fetch error on initial load
      }
    })();
  }, []);

  useEffect(() => {
    if (activeParticipantTestId) {
      return;
    }

    let intervalId: number | null = null;
    let sseDebounceTimer: number | null = null;
    const source = new EventSource("/api/internal/events");

    source.onmessage = (event) => {
      const payload = JSON.parse(event.data) as { initial?: boolean };
      if (payload.initial) return;
      if (Date.now() - lastLocalMutationMsRef.current < 2000) return;
      if (sseDebounceTimer !== null) {
        window.clearTimeout(sseDebounceTimer);
      }
      sseDebounceTimer = window.setTimeout(() => {
        sseDebounceTimer = null;
        void loadWorkspace({ silent: true });
      }, 300);
    };

    source.onerror = () => {
      source.close();

      if (intervalId === null) {
        intervalId = window.setInterval(() => {
          void loadWorkspace({ silent: true });
        }, 15000);
      }
    };

    return () => {
      source.close();
      if (sseDebounceTimer !== null) {
        window.clearTimeout(sseDebounceTimer);
      }

      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
    };
  }, [activeParticipantTestId]);

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!toolbarMenuRef.current?.contains(event.target as Node)) {
        setIsOverflowMenuOpen(false);
        setToolbarMenuView("menu");
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") {
        return;
      }

      setIsApportionAddAppointmentOpen(false);
      setIsApportionBusinessPanelOpen(false);
      if (openSection === "schedule" || openSection === "poll-schedule") {
        setOpenSection("history");
      }
    }

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [openSection]);

  useEffect(() => {
    return () => {
      if (copiedLinkTimeoutRef.current) {
        clearTimeout(copiedLinkTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadWhatsappPreference() {
      try {
        const response = await fetch("/api/user/apportion?whatsappPreference=1");
        if (!response.ok) return;
        const payload = (await response.json()) as { whatsappEnabled?: boolean };
        if (active && typeof payload.whatsappEnabled === "boolean") {
          setWhatsappNotificationsEnabled(payload.whatsappEnabled);
        }
      } catch {
        // Ignore preference load failures
      }
    }
    void loadWhatsappPreference();
    function handlePreferenceChanged(event: Event) {
      const detail = (event as CustomEvent<{ whatsappEnabled?: boolean }>).detail;
      if (typeof detail?.whatsappEnabled === "boolean") {
        setWhatsappNotificationsEnabled(detail.whatsappEnabled);
      }
    }
    window.addEventListener("trapit:whatsapp-preference-changed", handlePreferenceChanged);
    return () => {
      active = false;
      window.removeEventListener("trapit:whatsapp-preference-changed", handlePreferenceChanged);
    };
  }, []);

  async function handleUpdateWhatsappNotificationsPreference(nextEnabled: boolean) {
    setWhatsappNotificationsEnabled(nextEnabled);
    setIsSavingWhatsappPreference(true);
    try {
      const response = await fetch("/api/user/apportion", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set-whatsapp-preference", whatsappEnabled: nextEnabled }),
      });
      if (response.ok) {
        const payload = (await response.json()) as { whatsappEnabled?: boolean };
        if (typeof payload.whatsappEnabled === "boolean") {
          setWhatsappNotificationsEnabled(payload.whatsappEnabled);
        }
        window.dispatchEvent(new CustomEvent("trapit:whatsapp-preference-changed", { detail: { whatsappEnabled: nextEnabled } }));
      }
    } catch {
      // Keep local selection
    } finally {
      setIsSavingWhatsappPreference(false);
    }
  }

  useEffect(() => {
    if (!authorPoolId) {
      setIsOcrImportOpen(false);
    }
  }, [authorPoolId]);

  useEffect(() => {
    let isMounted = true;
    const pollsWithQrCodes = scheduledPolls.filter((poll) => poll.shareCode);

    if (!pollsWithQrCodes.length) {
      setPollQrCodes({});
      return () => {
        isMounted = false;
      };
    }

    void Promise.all(
      pollsWithQrCodes.map(async (poll) => [
        poll.id,
        await QRCode.toDataURL(getPollAccessUrl(poll.shareCode ?? ""), { margin: 1, width: 180 }),
      ] as const),
    ).then((entries) => {
      if (!isMounted) {
        return;
      }

      setPollQrCodes(Object.fromEntries(entries));
    });

    return () => {
      isMounted = false;
    };
  }, [scheduledPolls]);

  useEffect(() => {
    let isMounted = true;
    const testsWithQrCodes = scheduledTests.filter((test) => test.shareCode);

    if (!testsWithQrCodes.length) {
      setTestQrCodes({});
      return () => {
        isMounted = false;
      };
    }

    void Promise.all(
      testsWithQrCodes.map(async (test) => [
        test.id,
        await QRCode.toDataURL(getTestAccessUrl(test.shareCode ?? ""), { margin: 1, width: 180 }),
      ] as const),
    ).then((entries) => {
      if (!isMounted) {
        return;
      }

      setTestQrCodes(Object.fromEntries(entries));
    });

    return () => {
      isMounted = false;
    };
  }, [scheduledTests]);

  useEffect(() => {
    let isMounted = true;
    const shareCode = businessAppointmentShareCode ?? workspaceBranding?.appointmentShareCode ?? "";

    if (!shareCode) {
      setBusinessAppointmentQrCode(null);
      setBusinessQrError(null);
      return () => {
        isMounted = false;
      };
    }

    setBusinessAppointmentQrCode(null);
    setBusinessQrError(null);
    void createBusinessBookingQrCode(getApportionAccessUrl(shareCode))
      .then((qrCode: string) => {
        if (isMounted) setBusinessAppointmentQrCode(qrCode);
      })
      .catch((error: unknown) => {
        if (isMounted) {
          setBusinessAppointmentQrCode(null);
          setBusinessQrError(error instanceof Error ? error.message : "Unable to generate the business QR code.");
        }
      });

    return () => {
      isMounted = false;
    };
  }, [businessAppointmentShareCode, workspaceBranding?.appointmentShareCode]);

  useEffect(() => {
    const activeParticipantTest = participantTests.find((test) => test.id === activeParticipantTestId) ?? null;

    if (!activeParticipantTest || !participantStartedAt) {
      setParticipantRemainingMs(null);
      return;
    }

    const deadlineMs =
      new Date(activeParticipantTest.startsAt).getTime() + activeParticipantTest.durationMinutes * 60 * 1000;

    const tick = () => {
      const nextRemainingMs = Math.max(0, deadlineMs - Date.now());
      setParticipantRemainingMs(nextRemainingMs);

      if (nextRemainingMs === 0 && !participantIsSubmittingRef.current) {
        void submitParticipantTest({ dueToTimer: true });
      }
    };

    tick();
    const intervalId = window.setInterval(tick, 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [activeParticipantTestId, participantStartedAt, participantTests]);

  function getPollAccessUrl(shareCode: string) {
    if (!shareCode.trim()) {
      return "";
    }

    if (typeof window === "undefined") {
      return `/poll/${shareCode}`;
    }

    return `${window.location.origin}/poll/${shareCode}`;
  }

  function getRegisteredPollPath(pollId: string) {
    if (!pollId.trim()) {
      return "";
    }

    return `/user/poll/${encodeURIComponent(pollId)}`;
  }

  function getTestAccessUrl(shareCode: string) {
    if (!shareCode.trim()) {
      return "";
    }

    if (typeof window === "undefined") {
      return `/test/${shareCode}`;
    }

    return `${window.location.origin}/test/${shareCode}`;
  }

  useEffect(() => {
    let isMounted = true;
    const resolveEffectiveGroupShareCode = (group: ParticipantGroup) => {
      if (currentAdminIdentifier && group.ownerIdentifier && participantIdentifiersMatch(group.ownerIdentifier, currentAdminIdentifier)) {
        return group.shareCode ?? "";
      }
      if (currentAdminIdentifier && group.adminShareCodesByIdentifier) {
        const adminEntry = Object.entries(group.adminShareCodesByIdentifier).find(([adminId]) =>
          participantIdentifiersMatch(adminId, currentAdminIdentifier),
        );
        if (adminEntry?.[1]) {
          return adminEntry[1];
        }
      }
      return group.shareCode ?? "";
    };
    const groupsWithShareCodes = participantGroups.filter((group) => resolveEffectiveGroupShareCode(group));

    if (!groupsWithShareCodes.length) {
      setGroupQrCodes({});
      return () => {
        isMounted = false;
      };
    }

    void Promise.all(
      groupsWithShareCodes.map(async (group) => [
        group.id,
        await QRCode.toDataURL(getGroupAccessUrl(resolveEffectiveGroupShareCode(group), group.name), { margin: 1, width: 512 }),
      ] as const),
    ).then((entries) => {
      if (!isMounted) {
        return;
      }

      setGroupQrCodes(Object.fromEntries(entries));
    });

    return () => {
      isMounted = false;
    };
  }, [participantGroups, currentAdminIdentifier]);

  function getGroupAccessUrl(shareCode: string, groupNameValue?: string | null) {
    if (!shareCode.trim()) {
      return "";
    }

    const path = buildGroupInvitePath(shareCode, groupNameValue);

    if (typeof window === "undefined") {
      return path;
    }

    return `${window.location.origin}${path}`;
  }

  function getApportionAccessUrl(shareCode: string, businessName?: string | null) {
    if (!shareCode.trim()) {
      return "";
    }

    const path = buildApportionBookingPath(shareCode, undefined, businessName ?? brandingInstituteName);

    if (typeof window === "undefined") {
      return path;
    }

    return `${window.location.origin}${path}`;
  }

  async function handleCopyLink(linkKey: string, url: string) {
    try {
      await copyTextToClipboard(url);
      setCopiedLinkKey(linkKey);
      setFeedback("Link copied to clipboard.");

      if (copiedLinkTimeoutRef.current) {
        clearTimeout(copiedLinkTimeoutRef.current);
      }

      copiedLinkTimeoutRef.current = setTimeout(() => {
        setCopiedLinkKey((currentKey) => (currentKey === linkKey ? null : currentKey));
      }, 2000);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to copy the link.");
    }
  }

  async function handleCancelApportionAppointment(appointmentId: string, reason?: string) {
    if (apportionUpdatePendingRef.current) return "Another appointment update is in progress. Please retry.";
    if (!reason?.trim()) return "A cancellation reason is required.";

    apportionUpdatePendingRef.current = true;
    setIsApportionUpdating(true);
    setFeedback(null);

    try {
      const payload = await readJson<ApportionDashboardResponse>(
        await fetch("/api/user/apportion", {
          body: JSON.stringify({ appointmentId, reason }),
          headers: { "Content-Type": "application/json" },
          method: "DELETE",
        }),
      );

      setBusinessAppointmentShareCode(payload.appointmentShareCode ?? businessAppointmentShareCode);
      setAvailableApportionBusinesses(payload.availableBusinesses ?? availableApportionBusinesses);
      setOwnerApportionAppointments(payload.ownerAppointments);
      setAppointmentOperatingHoursById(payload.appointmentOperatingHoursById ?? {});
      setOwnerOperatingHoursByIdentifier(
        normalizeOwnerOperatingHoursByIdentifier(payload.ownerOperatingHoursByIdentifier),
      );
      setRequesterApportionAppointments(payload.requesterAppointments);
      if (rescheduleAppointmentId === appointmentId) {
        setRescheduleAppointmentId(null);
        setRescheduleDateInput("");
        setRescheduleDateTimeInput("");
      }
      setFeedback("Appointment cancelled.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to cancel appointment.";
      setFeedback(message);
      return message;
    } finally {
      apportionUpdatePendingRef.current = false;
      setIsApportionUpdating(false);
    }
  }

  async function handleApportionAction(
    appointmentId: string,
    action: "done" | "present-in-person" | "push-back" | "reject" | "reschedule",
    options?: { nextServiceDateKey?: string; nextStartsAt?: string; requiresConfirmation?: boolean },
  ) {
    if (apportionUpdatePendingRef.current) return;
    if (options?.requiresConfirmation && !window.confirm(action === "reject"
      ? "Mark this appointment absent? Queue bookings move back four places; standard bookings move to the end of the service-day queue."
      : "Proceed with this appointment update?")) {
      return;
    }

    apportionUpdatePendingRef.current = true;
    setIsApportionUpdating(true);
    setFeedback(null);

    try {
      const payload = await readJson<ApportionDashboardResponse>(
        await fetch("/api/user/apportion", {
          body: JSON.stringify({
            action,
            appointmentId,
            nextServiceDateKey: options?.nextServiceDateKey,
            nextStartsAt: options?.nextStartsAt,
          }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }),
      );

      setBusinessAppointmentShareCode(payload.appointmentShareCode ?? businessAppointmentShareCode);
      setAvailableApportionBusinesses(payload.availableBusinesses ?? availableApportionBusinesses);
      setOwnerApportionAppointments(payload.ownerAppointments);
      setAppointmentOperatingHoursById(payload.appointmentOperatingHoursById ?? {});
      setOwnerOperatingHoursByIdentifier(
        normalizeOwnerOperatingHoursByIdentifier(payload.ownerOperatingHoursByIdentifier),
      );
      setRequesterApportionAppointments(payload.requesterAppointments);
      if (action === "reschedule") {
        setRescheduleAppointmentId(null);
        setRescheduleDateInput("");
        setRescheduleDateTimeInput("");
      }
      setFeedback(payload.nextInPersonAppointment
        ? `${action === "done" ? "Appointment completed." : "Appointment updated."} Next user in queue: ${payload.nextInPersonAppointment.requesterName}.`
        : action === "reschedule"
          ? "Appointment rescheduled."
          : "Appointment updated.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to update appointment.";
      setFeedback(message);
      return message;
    } finally {
      apportionUpdatePendingRef.current = false;
      setIsApportionUpdating(false);
    }
  }

  function updateApportionDraftCard(draftId: string, updater: (draft: ApportionDraftCard) => ApportionDraftCard) {
    setApportionDraftCards((currentDrafts) => currentDrafts.map((draft) => (draft.id === draftId ? updater(draft) : draft)));
  }

  function removeApportionDraftCard(draftId: string) {
    setApportionDraftCards((currentDrafts) => {
      const nextDrafts = currentDrafts.filter((draft) => draft.id !== draftId);

      if (!nextDrafts.length) {
        setIsApportionAddAppointmentOpen(false);
      }

      return nextDrafts;
    });
  }

  function addApportionDraftCard() {
    setIsApportionAddAppointmentOpen(true);
  }

  function closeApportionSearch() {
    setIsApportionAddAppointmentOpen(false);
  }

  async function refreshApportionBusinessAvailability(business: ApportionBusinessLookup) {
    setApportionAvailabilityLoadingShareCode(business.appointmentShareCode);

    try {
      const payload = await readJson<ApportionBusinessAvailabilityResponse>(
        await fetch(`/api/apportion/${encodeURIComponent(business.appointmentShareCode)}`),
      );

      setAvailableApportionBusinesses((currentBusinesses) => currentBusinesses.map((currentBusiness) => (
        currentBusiness.appointmentShareCode === business.appointmentShareCode
          ? {
              ...currentBusiness,
              advanceBookingWeeks: payload.business.advanceBookingWeeks,
              appointmentNotesPrompt: payload.business.appointmentNotesPrompt,
              appointmentsPerSlot: payload.business.appointmentsPerSlot,
              justAddToList: payload.business.justAddToList,
              name: payload.business.name,
              ownerIdentifier: payload.business.ownerIdentifier,
              recurringBookingLimit: payload.business.recurringBookingLimit,
              recurringBookingsEnabled: payload.business.recurringBookingsEnabled,
              slotDurationMinutes: payload.business.slotDurationMinutes,
              workingDays: payload.business.workingDays,
              workingHours: payload.business.workingHours,
              workingHoursSecondWindow: payload.business.workingHoursSecondWindow,
            }
          : currentBusiness
      )));
      setApportionSlotCountsByShareCode((currentCounts) => ({
        ...currentCounts,
        [business.appointmentShareCode]: Object.fromEntries(payload.slotCounts.map((entry) => [`${entry.locationId}::${entry.startsAt}`, entry.count])),
      }));
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to refresh business availability.");
    } finally {
      setApportionAvailabilityLoadingShareCode((currentShareCode) => (
        currentShareCode === business.appointmentShareCode ? null : currentShareCode
      ));
    }
  }

  function handleApportionDraftBusinessSelection(draftId: string, business: ApportionBusinessLookup) {
    updateApportionDraftCard(draftId, (draft) => {
      const workingDayKeys = parseBusinessDays(business.workingDays);
      const slotDateKey = getFirstAvailableDraftDateKey({
        advanceBookingWeeks: business.advanceBookingWeeks,
        fallbackDateKey: draft.slotDateKey,
        workingDayKeys,
      });

      return {
      ...draft,
      appointmentShareCode: business.appointmentShareCode,
      businessTitleQuery: business.name,
      locationId: "",
      ownerPhoneQuery: formatPhoneNumberForDisplay(business.ownerIdentifier, { showFullPhoneNumber: true }),
      recurrenceMode: "none",
      recurringEndDateKey: slotDateKey,
      recurringWeekdayKeys: business.recurringBookingsEnabled
        ? [getBusinessWeekdayKeyForDateKey(slotDateKey)]
        : [],
      slotDateKey,
      slotTimeInput: "",
      };
    });
    void refreshApportionBusinessAvailability(business);
  }

  async function submitApportionDraftCard(draft: ApportionDraftCard) {
    const selectedBusiness = availableApportionBusinesses.find((business) => business.appointmentShareCode === draft.appointmentShareCode)
      ?? availableApportionBusinesses.find((business) => business.name === draft.businessTitleQuery)
      ?? availableApportionBusinesses.find((business) => formatPhoneNumberForDisplay(business.ownerIdentifier, { showFullPhoneNumber: true }) === draft.ownerPhoneQuery);

    if (!selectedBusiness) {
      setFeedback("Choose a valid business before booking the appointment.");
      return;
    }

    if (!draft.slotDateKey.trim()) {
      setFeedback("Choose an appointment date.");
      return;
    }

    const selectedLocation = selectedBusiness.locations.find((location) => location.id === draft.locationId);

    if (!selectedLocation) {
      setFeedback("Choose a business location before booking.");
      return;
    }

    const isValidBusinessDate = getDraftBookingDateOptions({
      advanceBookingWeeks: selectedBusiness.advanceBookingWeeks,
      workingDayKeys: parseBusinessDays(selectedLocation.workingDays),
    }).some((option) => option.dateKey === draft.slotDateKey && !option.disabled);

    if (!isValidBusinessDate) {
      setFeedback("Choose a working day for the selected business.");
      return;
    }

    if (draft.recurrenceMode === "weekly") {
      if (!selectedBusiness.recurringBookingsEnabled) {
        setFeedback("Recurring bookings are not enabled for this business.");
        return;
      }

      if (!draft.recurringWeekdayKeys.length) {
        setFeedback("Choose at least one recurring weekday.");
        return;
      }

      if (!draft.recurringEndDateKey.trim()) {
        setFeedback("Choose a recurring end date.");
        return;
      }
    }

    const nextStartsAt = selectedBusiness.justAddToList
      ? undefined
      : parseIstDateTimeInputToIso(draft.slotTimeInput);

    if (!selectedBusiness.justAddToList && !nextStartsAt) {
      setFeedback("Choose a valid appointment time.");
      return;
    }

    setFeedback(null);

    try {
      await readJson<{ appointment: { id: string } }>(
        await fetch(`/api/apportion/${encodeURIComponent(selectedBusiness.appointmentShareCode)}`, {
          body: JSON.stringify({
            locationId: selectedLocation.id,
            notes: draft.notes,
            recurrence: draft.recurrenceMode === "weekly"
              && selectedBusiness.recurringBookingsEnabled
              ? {
                  endDateKey: draft.recurringEndDateKey,
                  mode: "weekly",
                  weekdayKeys: draft.recurringWeekdayKeys,
                }
              : null,
            slotDateKey: draft.slotDateKey,
            startsAt: nextStartsAt,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }),
      );

      removeApportionDraftCard(draft.id);
      setIsApportionAddAppointmentOpen(false);
      await loadWorkspace({ silent: true });
      setFeedback("Appointment booked from the dashboard.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to add the appointment.");
    }
  }

  function beginRescheduleApportionAppointment(appointment: ApportionAppointment) {
    setRescheduleAppointmentId(appointment.id);
    setRescheduleDateInput(toIstDateInputValue(appointment.startsAt));
    setRescheduleDateTimeInput(toIstDateTimeInputValue(appointment.startsAt));
    setFeedback(null);
  }

  function cancelRescheduleApportionAppointment() {
    setRescheduleAppointmentId(null);
    setRescheduleDateInput("");
    setRescheduleDateTimeInput("");
  }

  async function submitRescheduleApportionAppointment(appointment: ApportionAppointment) {
    if (!rescheduleDateTimeInput.trim()) {
      setFeedback("Choose a new appointment date and time.");
      return;
    }

    const nextIsoValue = parseIstDateTimeInputToIso(rescheduleDateTimeInput);

    if (!nextIsoValue || new Date(nextIsoValue).getTime() <= Date.now()) {
      setFeedback("Enter a valid future appointment date and time.");
      return;
    }

    await handleApportionAction(appointment.id, "reschedule", {
      nextServiceDateKey: rescheduleDateInput,
      nextStartsAt: nextIsoValue,
    });
  }

  function applyPollAccessMode(mode: "yes" | "no" | "open") {
    setPollScheduleAccessMode(mode);
    setPollScheduleParticipantType(mode === "open" ? "open" : "registered");
    // Yes: anonymous responses from group members. No: named responses. Open: guests may answer after entering a name.
    setPollScheduleAnonymous(mode !== "no");
    setPollScheduleGenerateQrCode(mode === "open");
    setPollScheduleOpenRequiresRegistration(false);

    if (mode === "open") {
      setPollScheduleRepeat(false);
    }
  }

  function resetPollScheduleForm() {
    setEditingScheduledPollId(null);
    setPollScheduleAnonymous(true);
    setPollScheduleGenerateQrCode(false);
    setPollScheduleGroupIds([]);
    setPollScheduleOpenRequiresRegistration(false);
    setPollScheduleParticipantType("registered");
    setPollScheduleAccessMode("yes");
    setPollScheduleRepeat(false);
    setPollScheduleCadence("weekly");
    setPollScheduleTypedDrafts([]);
    setPollScheduleQuestionIds([]);
    setPollScheduleTitle("");
  }

  function resetScheduledTestForm() {
    setEditingScheduledTestId(null);
    setSchedulePoolId("");
    setScheduleDurationMinutes("30");
    setIsGameMode(false);
    setAssessmentKind("standard");
    setScheduleRepeats(false);
    setScheduleParticipantGroupIds([]);
    setScheduleParticipantIds([]);
    setScheduleQuestionCount("20");
    setScheduleRepeatMode("none");
    setScheduleRepeatInstanceCount("1");
    setScheduleStartsAtInput(createDefaultScheduleTime());
    setScheduleTitle("");
  }

  function handleStartEditingPoll(poll: ScheduledPoll) {
    setEditingScheduledPollId(poll.id);
    setPollScheduleParticipantType(poll.participantType);
    setPollScheduleAccessMode(poll.participantType === "open" ? "open" : poll.anonymous ? "yes" : "no");
    setPollScheduleAnonymous(poll.participantType === "open" ? true : poll.anonymous);
    setPollScheduleGenerateQrCode(Boolean(poll.shareCode));
    setPollScheduleGroupIds([...poll.participantGroupIds]);
    setPollScheduleOpenRequiresRegistration(Boolean(poll.openPollRequiresRegistration));
    setPollScheduleRepeat(false);
    setPollScheduleTypedDrafts([]);
    setPollScheduleQuestionIds([...poll.questionIds]);
    setPollScheduleTitle(poll.title);
    setPollFeedback(null);
    setIsPollAddQuestionOpen(false);
    setOpenSection("poll-schedule");
  }

  async function handlePollLifecycleAction(pollId: string, mode: "start-poll" | "stop-poll") {
    try {
      const payload = await readJson<PollsResponse>(
        await fetch("/api/admin/polls", {
          body: JSON.stringify({ mode, pollId }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }),
      );

      setScheduledPolls(payload.scheduledPolls);
      setPollFeedback(mode === "start-poll" ? "Poll started." : "Poll stopped.");
      await loadWorkspace({ silent: true });
    } catch (error) {
      setPollFeedback(error instanceof Error ? error.message : "Unable to update the poll.");
    }
  }

  function handleStartEditingScheduledTest(test: ScheduledTest) {
    setIsGameMode(false);
    setAssessmentKind(test.assessmentKind ?? "standard");
    setScheduleRepeats(false);
    setEditingScheduledTestId(test.id);
    setSchedulePoolId(test.poolId);
    setScheduleQuestionCount(String(test.questionCount));
    setScheduleDurationMinutes(String(test.durationMinutes));
    setScheduleParticipantGroupIds([...test.participantGroupIds]);
    setScheduleParticipantIds([...test.participantIds]);
    setScheduleRepeatMode("none");
    setScheduleStartsAtInput(toDateTimeInputValue(test.startsAt));
    setScheduleTitle(test.title);
    setScheduleFeedback(null);
    setOpenSection("schedule");
  }

  function handleStartEditingSelfTest(test: ScheduledTest) {
    setIsGameMode(false);
    setAssessmentKind(test.assessmentKind ?? "standard");
    setScheduleRepeats(false);
    setEditingScheduledTestId(test.id);
    setSchedulePoolId(test.poolId);
    setScheduleQuestionCount(String(test.questionCount));
    setScheduleDurationMinutes(String(test.durationMinutes));
    setScheduleParticipantGroupIds([SELF_TEST_GROUP_OPTION_ID]);
    setScheduleParticipantIds([]);
    setScheduleRepeatMode("none");
    setScheduleStartsAtInput(toDateTimeInputValue(test.startsAt));
    setScheduleTitle(test.title);
    setScheduleFeedback(null);
    setOpenSection("schedule");
  }

  function updateEditableOption(index: number, value: string) {
    setEditingQuestionDraft((currentDraft) => {
      if (!currentDraft) {
        return currentDraft;
      }

      return {
        ...currentDraft,
        options: currentDraft.options.map((option, optionIndex) =>
          optionIndex === index ? value : option,
        ),
      };
    });
  }

  function handleEditableOptionCountChange(nextCount: number) {
    setEditingQuestionDraft((currentDraft) => {
      if (!currentDraft) {
        return currentDraft;
      }

      const nextOptions =
        nextCount > currentDraft.options.length
          ? [...currentDraft.options, ...createEmptyOptions(nextCount - currentDraft.options.length)]
          : currentDraft.options.slice(0, nextCount);

      return {
        ...currentDraft,
        correctOptionIndex: Math.min(currentDraft.correctOptionIndex, nextCount - 1),
        options: nextOptions,
      };
    });
  }

  function toggleArrayValue(currentValues: string[], value: string) {
    return currentValues.includes(value)
      ? currentValues.filter((currentValue) => currentValue !== value)
      : [...currentValues, value];
  }

  function toggleSection(section: AdminWorkspaceSection) {
    setOpenSection((currentSection) => {
      if (currentSection === section && section === "history") {
        return currentSection;
      }

      return currentSection === section ? null : section;
    });
  }

  const effectiveUserCategory: NormalUserCategory = categorySnapshot?.currentCategory ?? currentUserCategory ?? "trapit-normal";

  function openUpgradePanel(prompt?: UpgradePrompt | null) {
    const resolvedPrompt: UpgradePrompt = prompt ?? (
      effectiveUserCategory === "trapit-normal"
        ? {
            featureLabel: "Membership",
            message: "Upgrade to Pro or Pro max",
            showProButton: true,
            showProMaxButton: true,
            targetCategory: "trapit-pro",
          }
        : {
            featureLabel: "Membership",
            message: "Upgrade to Pro max",
            showProButton: false,
            showProMaxButton: true,
            targetCategory: "trapit-pro-max",
          }
    );
    setUpgradePrompt(resolvedPrompt);
    setCategoryFeedback(null);
    setIsUpgradePanelOpen(true);
  }

  function selectManagedUser(identifier: string) {
    const user = categoryManagement?.managedUsers.find((entry) => entry.identifier === identifier) ?? null;

    if (!user) {
      return;
    }

    setCategoryAssignmentIdentifier(user.identifier);
    setCategoryAssignmentCategory(user.currentCategory);
  }

  function closeManagementDrawers() {
    setIsApportionAddAppointmentOpen(false);
    setIsApportionBusinessPanelOpen(false);
    setIsUpgradePanelOpen(false);
    setIsManageUpgradesPanelOpen(false);
    setIsContactUsOpen(false);
  }

  function handleMenuSectionSelection(section: AdminWorkspaceSection) {
    closeManagementDrawers();
    setOpenSection(section);
  }

  function toggleReviewVisibility(testId: string) {
    setVisibleReviewTestIds((currentIds) =>
      currentIds.includes(testId)
        ? currentIds.filter((currentId) => currentId !== testId)
        : [...currentIds, testId],
    );
  }

  function getLatestOutgoingGroupRequest(groupId: string) {
    return outgoingGroupJoinRequests.find((request) => request.adminGroupId === groupId);
  }

  async function mutateWorkspace(work: () => Promise<void>) {
    setIsMutating(true);

    try {
      await work();
      await loadWorkspace();
    } finally {
      setIsMutating(false);
    }
  }

  async function handleLoadReview(testId: string) {
    if (reviewByTestId[testId]) {
      toggleReviewVisibility(testId);
      return;
    }

    setReviewLoadingByTestId((currentState) => ({
      ...currentState,
      [testId]: true,
    }));

    try {
      const payload = await readJson<AdminTestReviewResponse>(
        await fetch(`/api/admin/tests/${testId}/review`),
      );

      setReviewByTestId((currentReviews) => ({
        ...currentReviews,
        [testId]: payload,
      }));
      setVisibleReviewTestIds((currentIds) => [...new Set([...currentIds, testId])]);
      setFeedback(null);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to load the test review.");
    } finally {
      setReviewLoadingByTestId((currentState) => ({
        ...currentState,
        [testId]: false,
      }));
    }
  }

  function openAdminReview(testId: string) {
    if (reviewByTestId[testId]) {
      setVisibleReviewTestIds((currentIds) => [...new Set([...currentIds, testId])]);
      return;
    }

    void handleLoadReview(testId);
  }

  function getReviewEditKey(testId: string, questionId: string) {
    return `${testId}:${questionId}`;
  }

  function handleStartReviewQuestionEdit(testId: string, question: AdminTestReviewResponse["review"][number]) {
    setReviewEditDraftsByKey((currentDrafts) => ({
      ...currentDrafts,
      [getReviewEditKey(testId, question.questionId)]: {
        correctOptionIndex: question.correctOptionIndex,
        ...(question.correctOptionIndexes && question.correctOptionIndexes.length > 1 && question.questionType !== "ordering"
          ? { correctOptionIndexes: question.correctOptionIndexes }
          : {}),
        options: [...question.options],
        prompt: question.prompt,
        ...(question.questionType === "ordering" ? { questionType: "ordering" as const } : {}),
      },
    }));
  }

  function handleCancelReviewQuestionEdit(testId: string, questionId: string) {
    setReviewEditDraftsByKey((currentDrafts) => {
      const nextDrafts = { ...currentDrafts };
      delete nextDrafts[getReviewEditKey(testId, questionId)];
      return nextDrafts;
    });
  }

  function updateReviewEditDraft(testId: string, questionId: string, updater: (draft: EditableQuestionDraft) => EditableQuestionDraft) {
    setReviewEditDraftsByKey((currentDrafts) => {
      const key = getReviewEditKey(testId, questionId);
      const currentDraft = currentDrafts[key];

      if (!currentDraft) {
        return currentDrafts;
      }

      return {
        ...currentDrafts,
        [key]: updater(currentDraft),
      };
    });
  }

  async function handleSaveReviewQuestionEdit(testId: string, questionId: string) {
    const draft = reviewEditDraftsByKey[getReviewEditKey(testId, questionId)];

    if (!draft) {
      return;
    }

    try {
      const payload = await readJson<AdminTestReviewResponse>(
        await fetch(`/api/admin/tests/${testId}/review`, {
          body: JSON.stringify({
            correctOptionIndex: draft.correctOptionIndex,
            correctOptionIndexes: draft.correctOptionIndexes,
            mode: "update-question",
            options: draft.options,
            prompt: draft.prompt,
            questionId,
            questionType: draft.questionType,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setReviewByTestId((currentReviews) => ({
        ...currentReviews,
        [testId]: payload,
      }));
      handleCancelReviewQuestionEdit(testId, questionId);
      await loadWorkspace();
      setFeedback("Question updated and completed test results recalculated.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to update the review question.");
    }
  }

  function toggleParticipantReviewVisibility(testId: string) {
    setVisibleParticipantReviewTestIds((currentIds) =>
      currentIds.includes(testId)
        ? currentIds.filter((currentId) => currentId !== testId)
        : [...currentIds, testId],
    );
  }

  async function handleLoadParticipantReview(testId: string) {
    if (participantReviewByTestId[testId]) {
      toggleParticipantReviewVisibility(testId);
      return;
    }

    setParticipantReviewLoadingByTestId((currentState) => ({
      ...currentState,
      [testId]: true,
    }));

    try {
      const payload = await readJson<UserTestReviewResponse>(
        await fetch(`/api/user/tests/${testId}/review`),
      );

      setParticipantReviewByTestId((currentReviews) => ({
        ...currentReviews,
        [testId]: payload,
      }));
      setVisibleParticipantReviewTestIds((currentIds) => [...new Set([...currentIds, testId])]);
      setFeedback(null);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to load the test review.");
    } finally {
      setParticipantReviewLoadingByTestId((currentState) => ({
        ...currentState,
        [testId]: false,
      }));
    }
  }

  function openParticipantReview(testId: string) {
    if (participantReviewByTestId[testId]) {
      setVisibleParticipantReviewTestIds((currentIds) => [...new Set([...currentIds, testId])]);
      return;
    }

    void handleLoadParticipantReview(testId);
  }

  async function handleReportReviewQuestion(testId: string, questionId: string) {
    const reason = window.prompt("What is wrong with this question or correct answer?");

    if (reason === null) {
      return;
    }

    try {
      const payload = await readJson<UserTestReviewResponse>(
        await fetch(`/api/user/tests/${testId}/review`, {
          body: JSON.stringify({
            mode: "report-question",
            questionId,
            reason,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setParticipantReviewByTestId((currentReviews) => ({
        ...currentReviews,
        [testId]: payload,
      }));
      setFeedback("Question reported to the test creator.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to report the question.");
    }
  }

  function startParticipantTest(testId: string, options?: { participantName?: string }) {
    const participantName = options?.participantName?.trim() || participantNamesByTest[testId]?.trim() || "";

    if (!participantName) {
      setFeedback("Enter your name before starting the test.");
      return;
    }

    const runnerPath = `/user/test/${encodeURIComponent(testId)}?participantName=${encodeURIComponent(participantName)}`;

    window.open(runnerPath, "_blank", "noopener,noreferrer");
    setFeedback("Test opened in a new tab.");
  }

  function cancelActiveParticipantTest() {
    setActiveParticipantTestId(null);
    setActiveParticipantName("");
    setParticipantAnswers({});
    participantAnswersRef.current = {};
    setCurrentParticipantQuestionIndex(0);
    setParticipantStartedAt(null);
    setParticipantRemainingMs(null);
    setFeedback(null);
  }

  async function submitParticipantTest(options?: { dueToTimer?: boolean }) {
    const activeParticipantTest = participantTests.find((test) => test.id === activeParticipantTestId) ?? null;

    if (!activeParticipantTest || !participantStartedAt || participantIsSubmittingRef.current) {
      return;
    }

    setIsMutating(true);
    participantIsSubmittingRef.current = true;

    try {
      const payload = await readJson<AttemptResponse>(
        await fetch(`/api/user/tests/${activeParticipantTest.id}/attempt`, {
          body: JSON.stringify({
            answers: participantAnswersRef.current,
            completedAt: options?.dueToTimer
              ? new Date(
                  new Date(activeParticipantTest.startsAt).getTime() + activeParticipantTest.durationMinutes * 60 * 1000,
                ).toISOString()
              : new Date().toISOString(),
            participantName: activeParticipantName,
            startedAt: participantStartedAt,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setParticipantResult(payload.resultReleased ? payload.attempt.result : null);
      setActiveParticipantTestId(null);
      setCurrentParticipantQuestionIndex(0);
      setActiveParticipantName("");
      setParticipantStartedAt(null);
      setParticipantRemainingMs(null);
      setParticipantAnswers({});
      participantAnswersRef.current = {};
      setFeedback(
        payload.resultReleased
          ? options?.dueToTimer
            ? "Time is up. Your test was submitted automatically."
            : null
          : `Your test has been submitted. Results will be released after ${formatShortDateTime(payload.resultReleaseAt ?? activeParticipantTest.startsAt)}.`,
      );
      await loadWorkspace();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to submit this test.");
    } finally {
      setIsMutating(false);
      participantIsSubmittingRef.current = false;
    }
  }

  function handleSelectParticipantAnswer(questionId: string, originalOptionIndex: number) {
    const nextAnswers = {
      ...participantAnswersRef.current,
      [questionId]: originalOptionIndex,
    };

    participantAnswersRef.current = nextAnswers;
    setParticipantAnswers(nextAnswers);
    setFeedback(null);
  }

  function goToPreviousParticipantQuestion() {
    setCurrentParticipantQuestionIndex((currentIndex) => Math.max(currentIndex - 1, 0));
    setFeedback(null);
  }

  function goToNextParticipantQuestion() {
    const activeParticipantTest = participantTests.find((test) => test.id === activeParticipantTestId) ?? null;

    if (!activeParticipantTest) {
      return;
    }

    setCurrentParticipantQuestionIndex((currentIndex) => Math.min(currentIndex + 1, Math.max(activeParticipantTest.questions.length - 1, 0)));
    setFeedback(null);
  }

  function formatCountdown(value: number | null) {
    if (value === null) {
      return "--:--";
    }

    const totalSeconds = Math.max(0, Math.ceil(value / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  }

  function formatParticipantAnswerLabel(optionIndex: number | undefined, options: string[]) {
    if (typeof optionIndex !== "number" || optionIndex < 0 || optionIndex >= options.length) {
      return "Not answered";
    }

    return `Option ${optionIndex + 1}: ${options[optionIndex]}`;
  }

  async function handleSearchGroups() {
    if (!groupSearchPhoneNumber.trim()) {
      setGroupSearchFeedback("Enter the admin phone number to search for groups.");
      setGroupSearchResults([]);
      return;
    }

    setIsSearchingGroups(true);

    try {
      const payload = await readJson<GroupSearchResponse>(
        await fetch(`/api/user/groups?phone=${encodeURIComponent(groupSearchPhoneNumber.trim())}`),
      );

      setGroupSearchResults(payload.participantGroups);
      setOutgoingGroupJoinRequests(payload.groupJoinRequests);
      setGroupSearchFeedback(
        payload.participantGroups.length
          ? null
          : "No groups were found for that admin phone number.",
      );
    } catch (error) {
      setGroupSearchResults([]);
      setGroupSearchFeedback(
        error instanceof Error ? error.message : "Unable to search for admin groups.",
      );
    } finally {
      setIsSearchingGroups(false);
    }
  }

  async function handleRequestGroup(groupId: string) {
    setIsSendingGroupRequest(groupId);

    try {
      const payload = await readJson<{ groupJoinRequests: GroupJoinRequest[] }>(
        await fetch("/api/user/groups", {
          body: JSON.stringify({ adminGroupId: groupId }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setOutgoingGroupJoinRequests(payload.groupJoinRequests);
      setGroupSearchFeedback("Request sent to the admin for review.");
    } catch (error) {
      setGroupSearchFeedback(
        error instanceof Error ? error.message : "Unable to send the group request.",
      );
    } finally {
      setIsSendingGroupRequest(null);
    }
  }

  async function handleResolveOwnGroupInvite(requestId: string, decision: "accept" | "reject") {
    try {
      const payload = await readJson<{ groupJoinRequests: GroupJoinRequest[] }>(
        await fetch("/api/user/groups", {
          body: JSON.stringify({
            decision,
            mode: "resolve-request",
            requestId,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setOutgoingGroupJoinRequests(payload.groupJoinRequests);
      await loadWorkspace();
      setGroupSearchFeedback(
        decision === "accept"
          ? "Group invitation accepted. You now have access to the group."
          : "Group invitation rejected.",
      );
    } catch (error) {
      setGroupSearchFeedback(
        error instanceof Error ? error.message : "Unable to update the group invitation.",
      );
    }
  }

  function handleDeleteQuestion(questionId: string) {
    if (!window.confirm("Remove this question from the shared bank?")) {
      return;
    }

    void mutateWorkspace(async () => {
      await readJson<QuestionApiResponse>(
        await fetch("/api/admin/questions", {
          body: JSON.stringify({ questionIds: [questionId] }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "DELETE",
        }),
      );

      setSelectedQuestionIds((currentIds) =>
        currentIds.filter((currentId) => currentId !== questionId),
      );
      setFeedback("Question removed from the shared bank.");
    }).catch((error) => {
      setFeedback(error instanceof Error ? error.message : "Unable to remove the question.");
    });
  }

  function toggleQuestionSelection(questionId: string) {
    setSelectedQuestionIds((currentIds) => toggleArrayValue(currentIds, questionId));
  }

  function getActiveTopLevelSection(): "apportion" | "poll" | "reports" | "test" {
    if (openSection === "history") {
      return resultsMode === "polls" ? "poll" : "test";
    }

    if (openSection === "poll-questions" || openSection === "poll-schedule") {
      return "poll";
    }

    if (openSection === "reports-coming-soon") {
      return "reports";
    }

    if (openSection === "apportion") {
      return "apportion";
    }

    return "test";
  }

  function handleTopLevelSelection(section: "apportion" | "poll" | "reports" | "test") {
    closeManagementDrawers();

    if (section === "test") {
      setIsTestAddQuestionOpen(false);
      setResultsMode("tests");
      setOpenSection("history");
      return;
    }

    if (section === "poll") {
      setIsPollAddQuestionOpen(false);
      setResultsMode("polls");
      setOpenSection("history");
      return;
    }

    setOpenSection(section === "reports" ? "reports-coming-soon" : "apportion");
  }

  function renderMenuItem(label: string, section: AdminWorkspaceSection, className = "admin-menu-item") {
    const lockedPrompt =
      currentActorRole === "user" && currentUserCategory
        ? getSectionUpgradePrompt(section, currentUserCategory)
        : null;

    return (
      <button
        key={section}
        className={`${className}${openSection === section ? " is-active" : ""}`}
        type="button"
        onClick={() => {
          if (lockedPrompt) {
            openUpgradePanel(lockedPrompt);
            return;
          }

          handleMenuSectionSelection(section);
        }}
      >
        {label}
      </button>
    );
  }

  function renderOverflowSectionItem(label: string, section: AdminWorkspaceSection) {
    const lockedPrompt =
      currentActorRole === "user" && currentUserCategory
        ? getSectionUpgradePrompt(section, currentUserCategory)
        : null;

    return (
      <button
        className="workspace-overflow-action"
        key={section}
        type="button"
        onClick={() => {
          if (lockedPrompt) {
            openUpgradePanel(lockedPrompt);
          } else {
            handleMenuSectionSelection(section);
          }

          setIsOverflowMenuOpen(false);
        }}
      >
        {label}
      </button>
    );
  }

  function handleToggleSelectAllQuestions(questionIds: string[]) {
    if (!questionIds.length) {
      return;
    }

    const allSelected = questionIds.every((questionId) => selectedQuestionIds.includes(questionId));

    setSelectedQuestionIds((currentIds) =>
      allSelected
        ? currentIds.filter((questionId) => !questionIds.includes(questionId))
        : [...new Set([...currentIds, ...questionIds])],
    );
  }

  function handleDeleteSelectedQuestions(questionIds: string[]) {
    if (!questionIds.length) {
      setFeedback("Select at least one question to remove.");
      return;
    }

    const questionCount = questionIds.length;
    const confirmationMessage =
      questionCount === 1
        ? "Remove the selected question from the shared bank?"
        : `Remove ${questionCount} selected questions from the shared bank?`;

    if (!window.confirm(confirmationMessage)) {
      return;
    }

    void mutateWorkspace(async () => {
      await readJson<QuestionApiResponse>(
        await fetch("/api/admin/questions", {
          body: JSON.stringify({ questionIds }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "DELETE",
        }),
      );

      setSelectedQuestionIds((currentIds) =>
        currentIds.filter((questionId) => !questionIds.includes(questionId)),
      );
      setFeedback(
        questionCount === 1
          ? "Question removed from the shared bank."
          : `${questionCount} questions removed from the shared bank.`,
      );
    }).catch((error) => {
      setFeedback(
        error instanceof Error ? error.message : "Unable to remove the selected questions.",
      );
    });
  }

  function handleCopyQuestionsForBulkEdit(
    questionList: Array<Pick<PersistentQuestion, "correctOptionIndex" | "correctOptionIndexes" | "options" | "prompt" | "questionType">>,
  ) {
    if (!questionList.length) {
      setFeedback("No questions are available to copy.");
      return;
    }

    void (async () => {
      try {
        await copyTextToClipboard(questionList.map((question) => formatQuestionForBulkEdit(question)).join("\n\n"));
        setFeedback(
          `Copied ${questionList.length} question${questionList.length === 1 ? "" : "s"} for bulk edits.`,
        );
      } catch (error) {
        setFeedback(error instanceof Error ? error.message : "Unable to copy the questions.");
      }
    })();
  }

  function handleStartEditingQuestionPool() {
    const nextDrafts: Record<string, EditableQuestionDraft> = {};
    for (const question of filteredQuestionBankQuestions) {
      if (question.canManage) {
        nextDrafts[question.id] = {
          correctOptionIndex: question.correctOptionIndex,
          ...(question.correctOptionIndexes ? { correctOptionIndexes: [...question.correctOptionIndexes] } : {}),
          imageDataUrl: question.imageDataUrl ?? null,
          options: [...question.options],
          prompt: question.prompt,
          ...(question.questionType ? { questionType: question.questionType } : {}),
        };
      }
    }
    setPoolQuestionDrafts(nextDrafts);
    setIsEditingQuestionPool(true);
    setFeedback(null);
  }

  async function handleBulkPhotoSelect(files: FileList | null) {
    if (!files?.length) return;
    setIsUploadingBulkPhotos(true);
    try {
      const photos: BulkQuestionPhoto[] = [];
      for (const file of Array.from(files)) {
        photos.push({
          dataUrl: await compressQuestionImageFile(file),
          id: `${file.name}-${file.size}-${file.lastModified}`,
          name: file.name,
        });
      }
      setBulkQuestionPhotos((current) => [
        ...current,
        ...photos.filter((photo) => !current.some((existing) => existing.id === photo.id)),
      ]);
      setFeedback(`${photos.length} photo${photos.length === 1 ? "" : "s"} ready. Choose a photo from the dropdown on each question.`);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to process the selected photos.");
    } finally {
      setIsUploadingBulkPhotos(false);
    }
  }

  function handlePoolQuestionPhotoChoice(questionId: string, photoId: string) {
    const photo = bulkQuestionPhotos.find((entry) => entry.id === photoId);
    setPoolQuestionDrafts((currentDrafts) => {
      const currentDraft = currentDrafts[questionId];
      if (!currentDraft) return currentDrafts;
      return { ...currentDrafts, [questionId]: { ...currentDraft, imageDataUrl: photo?.dataUrl ?? null } };
    });
  }

  function updatePoolDraft(questionId: string, updater: (draft: EditableQuestionDraft) => EditableQuestionDraft) {
    setPoolQuestionDrafts((currentDrafts) => {
      const currentDraft = currentDrafts[questionId];
      return currentDraft ? { ...currentDrafts, [questionId]: updater(currentDraft) } : currentDrafts;
    });
  }

  async function handlePoolQuestionImageSelect(questionId: string, file: File | null) {
    if (!file) return;
    try {
      const compressedDataUrl = await compressQuestionImageFile(file);
      setPoolQuestionDrafts((currentDrafts) => {
        const currentDraft = currentDrafts[questionId];
        if (!currentDraft) return currentDrafts;
        return {
          ...currentDrafts,
          [questionId]: {
            ...currentDraft,
            imageDataUrl: compressedDataUrl,
          },
        };
      });
      setFeedback(null);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Unable to process question image.");
    }
  }

  function handleRemovePoolQuestionImage(questionId: string) {
    setPoolQuestionDrafts((currentDrafts) => {
      const currentDraft = currentDrafts[questionId];
      if (!currentDraft) return currentDrafts;
      return {
        ...currentDrafts,
        [questionId]: {
          ...currentDraft,
          imageDataUrl: null,
        },
      };
    });
  }

  function handleCancelEditingQuestionPool() {
    setIsEditingQuestionPool(false);
    setPoolQuestionDrafts({});
  }

  function handlePoolQuestionAddOption(questionId: string) {
    updatePoolDraft(questionId, (draft) =>
      draft.options.length >= MAX_OPTION_COUNT ? draft : { ...draft, options: [...draft.options, ""] },
    );
  }

  function handlePoolQuestionRemoveOption(questionId: string, optionIndex: number) {
    updatePoolDraft(questionId, (draft) => {
      if (draft.options.length <= MIN_OPTION_COUNT) return draft;
      const shift = (index: number) => (index > optionIndex ? index - 1 : index);
      const remainingCorrect = (draft.correctOptionIndexes ?? [draft.correctOptionIndex])
        .filter((index) => index !== optionIndex)
        .map(shift);
      const nextCorrect = remainingCorrect.length ? remainingCorrect : [0];

      return {
        ...draft,
        correctOptionIndex: nextCorrect[0],
        ...(nextCorrect.length > 1 ? { correctOptionIndexes: nextCorrect } : { correctOptionIndexes: undefined }),
        options: draft.options.filter((_, index) => index !== optionIndex),
      };
    });
  }

  function handlePoolQuestionMoveOption(questionId: string, optionIndex: number, direction: -1 | 1) {
    updatePoolDraft(questionId, (draft) => {
      const target = optionIndex + direction;
      if (target < 0 || target >= draft.options.length) return draft;
      const options = [...draft.options];
      [options[optionIndex], options[target]] = [options[target], options[optionIndex]];
      return { ...draft, options };
    });
  }

  function handlePoolQuestionTypeChange(questionId: string, questionType: "objective" | "ordering") {
    updatePoolDraft(questionId, (draft) => ({
      ...draft,
      correctOptionIndex: 0,
      correctOptionIndexes: undefined,
      questionType: questionType === "ordering" ? "ordering" : undefined,
    }));
  }

  function handlePoolQuestionToggleCorrect(questionId: string, optionIndex: number) {
    updatePoolDraft(questionId, (draft) => {
      const current = draft.correctOptionIndexes ?? [draft.correctOptionIndex];
      const next = current.includes(optionIndex)
        ? current.filter((index) => index !== optionIndex)
        : [...current, optionIndex].sort((left, right) => left - right);

      if (!next.length) return draft;

      return {
        ...draft,
        correctOptionIndex: next[0],
        correctOptionIndexes: next.length > 1 ? next : undefined,
      };
    });
  }

  function updatePoolQuestionOption(questionId: string, optionIndex: number, value: string) {
    setPoolQuestionDrafts((currentDrafts) => {
      const currentDraft = currentDrafts[questionId];
      if (!currentDraft) return currentDrafts;
      return {
        ...currentDrafts,
        [questionId]: {
          ...currentDraft,
          options: currentDraft.options.map((option, index) => (index === optionIndex ? value : option)),
        },
      };
    });
  }

  function handleSaveEditedQuestionPool() {
    const updates = Object.entries(poolQuestionDrafts).map(([questionId, draft]) => ({
      draft,
      questionId,
    }));

    if (!updates.length) {
      setIsEditingQuestionPool(false);
      return;
    }

    for (const item of updates) {
      const validationError = validateQuestionDraft(item.draft);
      if (validationError) {
        setFeedback(validationError);
        return;
      }
    }

    void mutateWorkspace(async () => {
      await readJson<QuestionApiResponse>(
        await fetch("/api/admin/questions", {
          body: JSON.stringify({ updates }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "PATCH",
        }),
      );

      setIsEditingQuestionPool(false);
      setPoolQuestionDrafts({});
      setFeedback("Question pool updated.");
    }).catch((error) => {
      setFeedback(error instanceof Error ? error.message : "Unable to update the question pool.");
    });
  }

  function handleToggleQuestionTag(questionId: string, nextTaggedState: boolean) {
    lastLocalMutationMsRef.current = Date.now();
    setQuestions((current) =>
      current.map((question) =>
        question.id === questionId ? { ...question, isTaggedIncorrect: nextTaggedState } : question,
      ),
    );
    setFeedback(nextTaggedState ? "Question tagged and excluded from tests." : "Question untagged.");

    void (async () => {
      try {
        const payload = await readJson<QuestionApiResponse>(
          await fetch(`/api/admin/questions/${questionId}`, {
            body: JSON.stringify({ isTaggedIncorrect: nextTaggedState }),
            headers: {
              "Content-Type": "application/json",
            },
            method: "PATCH",
          }),
        );
        if (payload.questions) {
          setQuestions(payload.questions);
        }
      } catch (error) {
        setQuestions((current) =>
          current.map((question) =>
            question.id === questionId ? { ...question, isTaggedIncorrect: !nextTaggedState } : question,
          ),
        );
        setFeedback(error instanceof Error ? error.message : "Unable to update question tag.");
      }
    })();
  }

  function handleStartEditingQuestion(question: PersistentQuestion) {
    setEditingQuestionId(question.id);
    setEditingQuestionDraft({
      correctOptionIndex: question.correctOptionIndex,
      options: [...question.options],
      prompt: question.prompt,
    });
    setFeedback(null);
  }

  function handleCancelEditingQuestion() {
    setEditingQuestionId(null);
    setEditingQuestionDraft(null);
  }

  function handleSaveEditedQuestion(questionId: string) {
    if (editingQuestionId !== questionId || !editingQuestionDraft) {
      return;
    }

    const validationError = validateQuestionDraft(editingQuestionDraft);

    if (validationError) {
      setFeedback(validationError);
      return;
    }

    void mutateWorkspace(async () => {
      await readJson<QuestionApiResponse>(
        await fetch(`/api/admin/questions/${questionId}`, {
          body: JSON.stringify({ draft: editingQuestionDraft }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "PATCH",
        }),
      );

      setEditingQuestionId(null);
      setEditingQuestionDraft(null);
      setFeedback("Question updated.");
    }).catch((error) => {
      setFeedback(error instanceof Error ? error.message : "Unable to update the question.");
    });
  }

  function handleTogglePoolShareIdentifier(identifier: string) {
    if (!selectedQuestionBankPool || !selectedQuestionBankPool.canManage) {
      return;
    }

    const nextSharedIdentifiers = selectedQuestionBankPool.sharedWithIdentifiers.includes(identifier)
      ? selectedQuestionBankPool.sharedWithIdentifiers.filter((currentIdentifier) => currentIdentifier !== identifier)
      : [...selectedQuestionBankPool.sharedWithIdentifiers, identifier];

    void mutateWorkspace(async () => {
      const payload = await readJson<PoolsResponse>(
        await fetch("/api/admin/pools", {
          body: JSON.stringify({
            poolId: selectedQuestionBankPool.id,
            sharedWithIdentifiers: nextSharedIdentifiers,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "PATCH",
        }),
      );

      setPools(payload.pools);
      setPoolCreationCapability(payload.creationCapability);
      setFeedback(
        nextSharedIdentifiers.includes(identifier)
          ? "Question pool shared successfully."
          : "Question pool sharing updated.",
      );
    }).catch((error) => {
      setFeedback(error instanceof Error ? error.message : "Unable to update question pool sharing.");
    });
  }

  function handleRenamePool() {
    if (!selectedQuestionBankPool?.canManage) {
      return;
    }
    if (!isPoolNameEditing) {
      setPoolRenameName(selectedQuestionBankPool.name);
      setIsPoolNameEditing(true);
      setPoolFeedback(null);
      window.setTimeout(() => {
        poolRenameInputRef.current?.focus();
        poolRenameInputRef.current?.select();
      }, 0);
      return;
    }
    if (!poolRenameName.trim()) {
      setPoolFeedback("Enter a pool name.");
      return;
    }
    if (poolRenameName.trim().length > 30 && poolRenameName.trim() !== selectedQuestionBankPool.name) {
      setPoolFeedback("Use a pool name of up to 30 characters.");
      return;
    }

    lastLocalMutationMsRef.current = Date.now();
    void (async () => {
      try {
        const payload = await readJson<PoolsResponse>(
          await fetch("/api/admin/pools", {
            body: JSON.stringify({ name: poolRenameName, poolId: selectedQuestionBankPool.id }),
            headers: { "Content-Type": "application/json" },
            method: "PATCH",
          }),
        );

        setPools(payload.pools);
        setPoolCreationCapability(payload.creationCapability);
        setIsPoolNameEditing(false);
        setPoolFeedback("Pool name updated.");
      } catch (error) {
        setPoolFeedback(error instanceof Error ? error.message : "Unable to rename the pool.");
      }
    })();
  }

  function handleDeletePool() {
    if (!selectedQuestionBankPool?.canManage
      || !window.confirm(`Delete “${selectedQuestionBankPool.name}”? Questions will be kept.`)) {
      return;
    }

    lastLocalMutationMsRef.current = Date.now();
    void mutateWorkspace(async () => {
      const payload = await readJson<PoolsResponse>(
        await fetch("/api/admin/pools", {
          body: JSON.stringify({ poolId: selectedQuestionBankPool.id }),
          headers: { "Content-Type": "application/json" },
          method: "DELETE",
        }),
      );

      setPools(payload.pools);
      setPoolCreationCapability(payload.creationCapability);
      setSelectedQuestionBankPoolId(null);
      setPoolRenameName("");
      setIsPoolNameEditing(false);
      setPoolFeedback("Pool deleted. Its questions were kept.");
    }).catch((error) => {
      setPoolFeedback(error instanceof Error ? error.message : "Unable to delete the pool.");
    });
  }

  function handlePreviewImport() {
    if (!importText.trim()) {
      setImportFeedback("Paste OCR text before previewing the import.");
      setImportPreview(null);
      return;
    }

    setIsImporting(true);
    setImportFeedback(null);

    void (async () => {
      try {
        const payload = await readJson<BulkImportPreview>(
          await fetch("/api/admin/questions/import/preview", {
            body: JSON.stringify({ text: importText }),
            headers: {
              "Content-Type": "application/json",
            },
            method: "POST",
          }),
        );

        setImportPreview(payload);

        if (!payload.totalCount) {
          setImportFeedback("No question blocks were detected. Separate each question with a blank line.");
          return;
        }

        setImportFeedback(
          `${payload.validCount} valid question${payload.validCount === 1 ? "" : "s"} ready and ${payload.invalidCount} need review.`,
        );
      } catch (error) {
        setImportFeedback(
          error instanceof Error ? error.message : "Unable to preview the OCR import.",
        );
      } finally {
        setIsImporting(false);
      }
    })();
  }

  function handleKeepValidBlocks() {
    if (!importPreview) {
      return;
    }

    const nextText = importPreview.candidates
      .filter((candidate) => candidate.valid)
      .map((candidate) => candidate.rawText.trim())
      .join("\n\n");

    setImportText(nextText);
    setImportPreview(null);
    setImportFeedback(
      nextText
        ? "Kept only valid blocks. Review the text and preview again if needed."
        : "No valid blocks were available to keep.",
    );
  }

  function handleCommitImport() {
    const resolvedAuthorPoolId = authorPoolId && authorPoolId !== "__create_new_pool__" ? authorPoolId : "";
    if (!resolvedAuthorPoolId && poolName.trim().length > 30) {
      setImportFeedback("Use a pool name of up to 30 characters.");
      return;
    }
    if (!resolvedAuthorPoolId && !poolName.trim()) {
      setImportFeedback("Select a pool or enter a new pool name before importing questions.");
      return;
    }

    if (!importPreview?.validCount) {
      setImportFeedback("Preview valid questions before importing.");
      return;
    }

    const drafts = importPreview.candidates
      .filter((candidate) => candidate.valid)
      .map((candidate) => candidate.draft);

    void mutateWorkspace(async () => {
      const payload = await readJson<QuestionImportResponse>(
        await fetch("/api/admin/questions", {
          body: JSON.stringify({
            drafts,
            mode: "import",
            newPoolName: resolvedAuthorPoolId ? undefined : poolName.trim(),
            poolIds: resolvedAuthorPoolId ? [resolvedAuthorPoolId] : [],
          } satisfies QuestionMutationPayload),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setImportFeedback(
        `Imported ${payload.importedCount} question${payload.importedCount === 1 ? "" : "s"} into the shared admin bank.`,
      );
      if (payload.newPoolId) {
        setAuthorPoolId(payload.newPoolId);
        setPoolName("");
      }
      setImportPreview(null);
      setImportText("");
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to import the previewed questions.", setImportFeedback);
    });
  }

  function handleClearAll() {
    void mutateWorkspace(async () => {
      await readJson<QuestionApiResponse>(
        await fetch("/api/admin/questions", {
          method: "DELETE",
        }),
      );

      setFeedback("Cleared the shared admin bank and related schedules.");
    }).catch((error) => {
      setFeedback(error instanceof Error ? error.message : "Unable to clear the question bank.");
    });
  }

  function handleCreateGroup() {
    if (!groupName.trim()) {
      setGroupFeedback("Group or class name is required.");
      return;
    }
    if (groupName.trim().length > 30) {
      setGroupFeedback("Use a group name of up to 30 characters.");
      return;
    }

    if (!selectedGroupParticipantIds.length && !groupGenerateInviteLink) {
      setGroupFeedback("Select at least one participant for the group or class.");
      return;
    }

    void mutateWorkspace(async () => {
      await readJson<ParticipantsResponse>(
        await fetch("/api/admin/participants", {
          body: JSON.stringify({
            generateInviteLink: groupGenerateInviteLink,
            inviteJoinMode: groupInviteJoinMode,
            mode: "create-group",
            name: groupName,
            participantIds: selectedGroupParticipantIds,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setGroupFeedback(
        groupGenerateInviteLink
          ? "Group created. Share the invite link with users so they can join based on this group setting."
          : "Group or class created. Selected users will receive addition requests.",
      );
      setGroupGenerateInviteLink(false);
      setGroupInviteJoinMode("approval-required");
      setGroupName("");
      setSelectedGroupParticipantIds([]);
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to create the group.", setGroupFeedback);
    });
  }

  async function handleBrandingFileSelection(file: File | null) {
    if (!file) {
      return;
    }

    try {
      const imageDataUrl = await fileToDataUrl(file);
      markBrandingDraftDirty();
      setBrandingImageDataUrl(imageDataUrl);
      setBrandingFeedback(null);
    } catch (error) {
      setBrandingFeedback(error instanceof Error ? error.message : "Unable to read the selected image.");
    }
  }

  async function handleBrandingProfileFileSelection(file: File | null) {
    if (!file) {
      return;
    }

    try {
      const imageDataUrl = await fileToDataUrl(file);
      markBrandingDraftDirty();
      setBrandingProfileImageDataUrl(imageDataUrl);
      setBrandingFeedback(null);
    } catch (error) {
      setBrandingFeedback(error instanceof Error ? error.message : "Unable to read the selected profile image.");
    }
  }

  async function handlePromotionalImageSelection(files: FileList | null) {
    if (!files?.length) {
      return;
    }

    const selectedFiles = Array.from(files);

    if (brandingPromotionalImageDataUrls.length + selectedFiles.length > MAX_PROMOTIONAL_IMAGES) {
      setBrandingFeedback("Upload no more than 4 promotional images.");
      return;
    }

    const invalidFile = selectedFiles.find((file) => !file.type.startsWith("image/") || file.size > MAX_PROMOTIONAL_IMAGE_BYTES);

    if (invalidFile) {
      setBrandingFeedback("Each promotional image must be an image up to 2 MB.");
      return;
    }

    try {
      const imageDataUrls = await Promise.all(selectedFiles.map((file) => fileToDataUrl(file)));
      markBrandingDraftDirty();
      setBrandingPromotionalImageDataUrls((current) => [...current, ...imageDataUrls]);
      setBrandingFeedback(null);
    } catch (error) {
      setBrandingFeedback(error instanceof Error ? error.message : "Unable to read the promotional images.");
    }
  }

  function handlePreviewPollImport() {
    if (!pollImportText.trim()) {
      setPollImportFeedback("Paste OCR text before previewing the poll import.");
      setPollImportPreview(null);
      return;
    }

    setIsPollImporting(true);
    setPollImportFeedback(null);

    void (async () => {
      try {
        const payload = await readJson<PollBulkImportPreview>(
          await fetch("/api/admin/polls/import/preview", {
            body: JSON.stringify({ text: pollImportText }),
            headers: {
              "Content-Type": "application/json",
            },
            method: "POST",
          }),
        );

        setPollImportPreview(payload);

        if (!payload.totalCount) {
          setPollImportFeedback("No poll question blocks were detected. Separate each question with a blank line.");
          return;
        }

        setPollImportFeedback(
          `${payload.validCount} valid poll question${payload.validCount === 1 ? "" : "s"} ready and ${payload.invalidCount} need review.`,
        );
      } catch (error) {
        setPollImportFeedback(error instanceof Error ? error.message : "Unable to preview the poll OCR import.");
      } finally {
        setIsPollImporting(false);
      }
    })();
  }

  function handleKeepValidPollBlocks() {
    if (!pollImportPreview) {
      return;
    }

    const nextText = pollImportPreview.candidates
      .filter((candidate) => candidate.valid)
      .map((candidate) => candidate.rawText.trim())
      .join("\n\n");

    setPollImportText(nextText);
    setPollImportPreview(null);
    setPollImportFeedback(
      nextText
        ? "Kept only valid poll blocks. Review the text and preview again if needed."
        : "No valid poll blocks were available to keep.",
    );
  }

  function handleDeletePollQuestion(questionId: string) {
    if (!window.confirm("Delete this saved poll question?")) {
      return;
    }

    void mutateWorkspace(async () => {
      await readJson<PollsResponse>(
        await fetch("/api/admin/polls", {
          body: JSON.stringify({
            mode: "delete-question",
            questionId,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setPollScheduleQuestionIds((currentIds) => currentIds.filter((savedId) => savedId !== questionId));
      setPollFeedback("Poll question deleted.");
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to delete the poll question.", setPollFeedback);
    });
  }

  function togglePollQuestionSelection(questionId: string) {
    setSelectedPollQuestionIds((currentIds) => toggleArrayValue(currentIds, questionId));
  }

  function handleToggleSelectAllPollQuestions() {
    if (!pollQuestions.length) {
      return;
    }

    const allSelected = pollQuestions.every((question) => selectedPollQuestionIds.includes(question.id));

    setSelectedPollQuestionIds((currentIds) =>
      allSelected
        ? currentIds.filter((questionId) => !pollQuestions.some((question) => question.id === questionId))
        : [...new Set([...currentIds, ...pollQuestions.map((question) => question.id)])],
    );
  }

  function handleDeleteSelectedPollQuestions() {
    if (!selectedPollQuestionIds.length) {
      setPollFeedback("Select at least one poll question to remove.");
      return;
    }

    const questionCount = selectedPollQuestionIds.length;
    const confirmationMessage =
      questionCount === 1
        ? "Delete the selected poll question?"
        : `Delete ${questionCount} selected poll questions?`;

    if (!window.confirm(confirmationMessage)) {
      return;
    }

    const questionIds = [...selectedPollQuestionIds];

    void mutateWorkspace(async () => {
      for (const questionId of questionIds) {
        await readJson<PollsResponse>(
          await fetch("/api/admin/polls", {
            body: JSON.stringify({
              mode: "delete-question",
              questionId,
            }),
            headers: {
              "Content-Type": "application/json",
            },
            method: "POST",
          }),
        );
      }

      setSelectedPollQuestionIds((currentIds) =>
        currentIds.filter((questionId) => !questionIds.includes(questionId)),
      );
      setPollScheduleQuestionIds((currentIds) =>
        currentIds.filter((questionId) => !questionIds.includes(questionId)),
      );
      setPollFeedback(
        questionCount === 1
          ? "Poll question deleted."
          : `${questionCount} poll questions deleted.`,
      );
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to delete the selected poll questions.", setPollFeedback);
    });
  }

  function handleStartEditingPollQuestion(question: PersistentPollQuestion) {
    setEditingPollQuestionId(question.id);
    setEditingPollQuestionDraft({
      options: [...question.options],
      prompt: question.prompt,
      topic: question.topic,
    });
    setPollFeedback(null);
  }

  function handleCancelEditingPollQuestion() {
    setEditingPollQuestionId(null);
    setEditingPollQuestionDraft(null);
  }

  function updateEditablePollOption(index: number, value: string) {
    setEditingPollQuestionDraft((currentDraft) => {
      if (!currentDraft) {
        return currentDraft;
      }

      return {
        ...currentDraft,
        options: currentDraft.options.map((option, optionIndex) =>
          optionIndex === index ? value : option,
        ),
      };
    });
  }

  function handleEditablePollOptionCountChange(nextCount: number) {
    setEditingPollQuestionDraft((currentDraft) => {
      if (!currentDraft) {
        return currentDraft;
      }

      const nextOptions =
        nextCount > currentDraft.options.length
          ? [...currentDraft.options, ...createEmptyOptions(nextCount - currentDraft.options.length)]
          : currentDraft.options.slice(0, nextCount);

      return {
        ...currentDraft,
        options: nextOptions,
      };
    });
  }

  function handleSaveEditedPollQuestion(questionId: string) {
    if (editingPollQuestionId !== questionId || !editingPollQuestionDraft) {
      return;
    }

    const validationError = validatePollQuestionDraft(editingPollQuestionDraft);

    if (validationError) {
      setPollFeedback(validationError);
      return;
    }

    void mutateWorkspace(async () => {
      await readJson<PollsResponse>(
        await fetch("/api/admin/polls", {
          body: JSON.stringify({
            draft: editingPollQuestionDraft,
            mode: "update-question",
            questionId,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setEditingPollQuestionId(null);
      setEditingPollQuestionDraft(null);
      setPollFeedback("Poll question updated.");
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to update the poll question.", setPollFeedback);
    });
  }

  function handleCommitPollImport() {
    if (!pollImportPreview?.validCount) {
      setPollImportFeedback("Preview valid poll questions before importing.");
      return;
    }

    const drafts = pollImportPreview.candidates
      .filter((candidate) => candidate.valid)
      .map((candidate) => candidate.draft);

    void mutateWorkspace(async () => {
      await readJson<PollsResponse>(
        await fetch("/api/admin/polls", {
          body: JSON.stringify({
            drafts,
            mode: "create-questions",
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setPollImportFeedback(`Imported ${drafts.length} poll question${drafts.length === 1 ? "" : "s"}.`);
      setPollImportPreview(null);
      setPollImportText("");
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to import the previewed poll questions.", setPollImportFeedback);
    });
  }

  async function handleSaveBranding() {
    if (businessSavePendingRef.current) return;
    if (ownerDelegated) {
      if (!workspaceBranding) {
        setBrandingFeedback("Load the saved business details before saving changes.");
        return;
      }
      if (!brandingInstituteName.trim() || !brandingAddress.trim()
        || (businessSecondLocation.enabled && !businessSecondLocation.address.trim())) {
        setBrandingFeedback("Complete the business name and addresses.");
        return;
      }
      await persistDelegatedBusinessDetails({
        ...workspaceBranding,
        instituteName: brandingInstituteName,
        address: brandingAddress,
        appointmentLocations: [
          ...(workspaceBranding.appointmentLocations ?? []).map((location, index) => ({
            ...location,
            address: index === 0 ? brandingAddress : businessSecondLocation.address,
            locationLink: index === 0 ? brandingLocationLink : businessSecondLocation.locationLink,
          })),
          ...(businessSecondLocation.enabled && workspaceBranding.appointmentLocations?.length === 1 ? [{
            ...workspaceBranding.appointmentLocations[0],
            id: workspaceBranding.appointmentLocations[0].id === "location-2" ? "location-1" : "location-2",
            name: businessSecondLocation.name,
            address: businessSecondLocation.address,
            locationLink: businessSecondLocation.locationLink,
          }] : []),
        ],
      });
      return;
    }
    const appointmentsPerSlot = businessAppointmentsPerSlot.trim() ? Number(businessAppointmentsPerSlot) : null;
    const advanceBookingWeeks = 4;
    const slotDurationMinutes = businessSlotDurationMinutes.trim() ? Number(businessSlotDurationMinutes) : null;

    if (appointmentsPerSlot !== null && (!Number.isInteger(appointmentsPerSlot) || appointmentsPerSlot < 1 || appointmentsPerSlot > 6)) {
      setBrandingFeedback("Appointments per slot must be between 1 and 6.");
      return;
    }

    if (!brandingInstituteName.trim()) {
      setBrandingFeedback("Enter a business name.");
      return;
    }

    if (slotDurationMinutes === null || ![5, 10, 15, 30, 45, 60, 120, 180, 240, 1440].includes(slotDurationMinutes)) {
      setBrandingFeedback("Choose a slot duration.");
      return;
    }

    if (!businessLocationName.trim() || !brandingAddress.trim() || !businessWorkingDays.trim() || !businessWorkingHours.trim()) {
      setBrandingFeedback("Complete the primary address, working days, and working hours.");
      return;
    }

    if (businessSecondLocation.enabled && (!businessSecondLocation.name.trim()
      || !businessSecondLocation.address.trim()
      || !businessSecondLocation.workingDays.trim()
      || !businessSecondLocation.workingHours.trim())) {
      setBrandingFeedback("Complete the additional address, working days, and working hours.");
      return;
    }

    const nextBranding = normalizeBrandingInput({
      address: brandingAddress,
      advanceBookingWeeks,
      appointmentDateHoursOverrides: workspaceBranding?.appointmentDateHoursOverrides ?? businessDateHoursOverrides,
      appointmentDateOverrides: workspaceBranding?.appointmentDateOverrides ?? businessDateOverrides,
      appointmentLocations: [
        {
          address: brandingAddress,
          dailyHours: businessDailyHours,
          id: workspaceBranding?.appointmentLocations?.[0]?.id ?? "location-1",
          locationLink: brandingLocationLink,
          name: businessLocationName,
          workingDays: businessWorkingDays,
          workingHours: businessWorkingHours,
          workingHoursSecondWindow: businessWorkingHoursSecondWindow,
        },
        ...(businessSecondLocation.enabled ? [{
          address: businessSecondLocation.address,
          dailyHours: businessSecondLocation.dailyHours,
          id: workspaceBranding?.appointmentLocations?.[1]?.id ?? (workspaceBranding?.appointmentLocations?.[0]?.id === "location-2" ? "location-1" : "location-2"),
          locationLink: businessSecondLocation.locationLink,
          name: businessSecondLocation.name,
          workingDays: businessSecondLocation.workingDays,
          workingHours: businessSecondLocation.workingHours,
          workingHoursSecondWindow: businessSecondLocation.workingHoursSecondWindow,
        }] : []),
      ],
      appointmentNotesPrompt: businessAppointmentNotesPrompt,
      appointmentShareCode: businessAppointmentShareCode ?? workspaceBranding?.appointmentShareCode ?? null,
      appointmentWeeklyHoursOverrides: workspaceBranding?.appointmentWeeklyHoursOverrides ?? businessWeeklyHoursOverrides,
      appointmentsPerSlot,
      breakHours: "",
      imageDataUrl: brandingImageDataUrl,
      instituteName: brandingInstituteName,
      justAddToList: businessBookingBehaviorMode === "queue",
      profileImageDataUrl: brandingProfileImageDataUrl,
      promotionalImageDataUrls: brandingPromotionalImageDataUrls,
      recurringBookingLimit: null,
      recurringBookingsEnabled: false,
      showRemainingBookings: businessBookingBehaviorMode === "standard",
      slotDurationMinutes,
      workingHoursSecondWindow: businessWorkingHoursSecondWindow,
      workingDays: businessWorkingDays,
      workingHours: businessWorkingHours,
    });

    businessSavePendingRef.current = true;
    setIsSavingBusiness(true);
    try {
      const payload = await readJson<BrandingResponse>(
        await fetch("/api/admin/branding", {
          body: JSON.stringify({
            branding: nextBranding,
            updateProviderSettings: Boolean(!ownerDelegated && workspaceBranding && (
              appointmentsPerSlot !== workspaceBranding.appointmentsPerSlot
              || slotDurationMinutes !== workspaceBranding.slotDurationMinutes
              || businessBookingBehaviorMode !== getBookingBehaviorMode(workspaceBranding)
            )),
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setWorkspaceBranding(payload.branding);
      setBusinessAppointmentShareCode(payload.branding?.appointmentShareCode ?? businessAppointmentShareCode);
      setBusinessPanelRevision((current) => current + 1);
      isBrandingDraftDirtyRef.current = false;
      setIsBrandingDraftDirty(false);
      syncBrandingDraft(payload.branding);
      setBrandingFeedback(payload.branding ? "Business details saved." : "Business details cleared.");
    } catch (error) {
      setBrandingFeedback(error instanceof Error ? error.message : "Unable to save business details.");
    } finally {
      businessSavePendingRef.current = false;
      setIsSavingBusiness(false);
    }
  }

  async function persistDelegatedBusinessDetails(branding: WorkspaceBranding) {
    if (businessSavePendingRef.current) return;
    businessSavePendingRef.current = true;
    setIsSavingBusiness(true);
    try {
      await readJson(await fetch("/api/user/apportion/business", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "business-branding", branding }),
      }));
      await refreshBusinessForm();
      setBrandingFeedback("Business details saved.");
    } catch (error) {
      setBrandingFeedback(error instanceof Error ? error.message : "Unable to save business details.");
    } finally {
      businessSavePendingRef.current = false;
      setIsSavingBusiness(false);
    }
  }

  async function refreshBusinessForm() {
    const payload = await readJson<BrandingResponse>(await fetch("/api/admin/branding"));
    setWorkspaceBranding(payload.branding);
    setBusinessAppointmentShareCode(payload.branding?.appointmentShareCode ?? null);
    syncBrandingDraft(payload.branding);
    isBrandingDraftDirtyRef.current = false;
    setIsBrandingDraftDirty(false);
    setBusinessPanelRevision((current) => current + 1);
  }

  async function handleRemoveBusinessAddress(locationId: string) {
    if (businessSavePendingRef.current || !window.confirm("Remove this address? Existing appointments and their history will be preserved. Future bookings at this address will be blocked. Removing the final address deactivates the business.")) return;
    businessSavePendingRef.current = true;
    setIsSavingBusiness(true);
    try {
      await readJson(await fetch("/api/user/apportion/business", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "remove-address", locationId }),
      }));
      await refreshBusinessForm();
      setBrandingFeedback("Address removed.");
    } catch (error) {
      setBrandingFeedback(error instanceof Error ? error.message : "Unable to remove address.");
    } finally {
      businessSavePendingRef.current = false;
      setIsSavingBusiness(false);
    }
  }

  function handleToggleBusinessDay(dayKey: string) {
    markBrandingDraftDirty();
    const selectedDays = parseBusinessDays(businessWorkingDays);
    const isActive = selectedDays.includes(dayKey);
    const weekday = BUSINESS_WEEKDAY_KEYS_BY_JS_DAY.indexOf(dayKey as typeof BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[number]);
    const nextSelectedDays = isActive
      ? selectedDays.filter((selectedDayKey) => selectedDayKey !== dayKey)
      : BUSINESS_WEEK_DAYS.filter((day) => selectedDays.includes(day.key) || day.key === dayKey).map((day) => day.key);

    setBusinessWorkingDays(formatBusinessDays(nextSelectedDays));
    const sourceWeekday = businessDailyHours.find((entry) => selectedDays.some((day) => BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[entry.weekday] === day)
      && (entry.workingHours || entry.workingHoursSecondWindow))?.weekday;
    const nextActiveWeekdays = nextSelectedDays.map((day) => BUSINESS_WEEKDAY_KEYS_BY_JS_DAY.indexOf(day as typeof BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[number]));
    const nextDailyHours = isActive
      ? clearDailyHoursWeekday(businessDailyHours, weekday)
      : businessDailyHours;
    if (isActive) {
      setBusinessCustomizedWeekdays((current) => current.includes(weekday) ? current : [...current, weekday]);
    }
    setBusinessDailyHours(nextDailyHours);
    const firstHours = nextDailyHours.find((entry) => nextSelectedDays.some((day) => BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[entry.weekday] === day)
      && (entry.workingHours || entry.workingHoursSecondWindow));
    setBusinessWorkingHours(firstHours?.workingHours ?? "");
    setBusinessWorkingHoursSecondWindow(firstHours?.workingHoursSecondWindow ?? "");
  }

  function handleToggleSecondLocationDay(dayKey: string) {
    markBrandingDraftDirty();
    setBusinessSecondLocation((current) => {
      const selectedDays = parseBusinessDays(current.workingDays);
      const isActive = selectedDays.includes(dayKey);
      const weekday = BUSINESS_WEEKDAY_KEYS_BY_JS_DAY.indexOf(dayKey as typeof BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[number]);
      const nextSelectedDays = isActive
        ? selectedDays.filter((selectedDayKey) => selectedDayKey !== dayKey)
        : BUSINESS_WEEK_DAYS.filter((day) => selectedDays.includes(day.key) || day.key === dayKey).map((day) => day.key);
      const sourceWeekday = current.dailyHours.find((entry) => selectedDays.some((day) => BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[entry.weekday] === day)
        && (entry.workingHours || entry.workingHoursSecondWindow))?.weekday;
      const nextActiveWeekdays = nextSelectedDays.map((day) => BUSINESS_WEEKDAY_KEYS_BY_JS_DAY.indexOf(day as typeof BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[number]));
      const dailyHours = isActive
        ? clearDailyHoursWeekday(current.dailyHours, weekday)
        : current.dailyHours;
      const customizedWeekdays = isActive && !current.customizedWeekdays.includes(weekday)
        ? [...current.customizedWeekdays, weekday]
        : current.customizedWeekdays;
      const firstHours = dailyHours.find((entry) => nextSelectedDays.some((day) => BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[entry.weekday] === day)
        && (entry.workingHours || entry.workingHoursSecondWindow));
      return {
        ...current,
        customizedWeekdays,
        dailyHours,
        workingDays: formatBusinessDays(nextSelectedDays),
        workingHours: firstHours?.workingHours ?? "",
        workingHoursSecondWindow: firstHours?.workingHoursSecondWindow ?? "",
      };
    });
  }

  function handlePrimaryDailyHoursChange(weekday: number, field: "workingHours" | "workingHoursSecondWindow", value: string) {
    markBrandingDraftDirty();
    const activeWeekdays = parseBusinessDays(businessWorkingDays).map((day) => BUSINESS_WEEKDAY_KEYS_BY_JS_DAY.indexOf(day as typeof BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[number]));
    const customizedWeekdays = businessCustomizedWeekdays.includes(weekday)
      ? businessCustomizedWeekdays
      : [...businessCustomizedWeekdays, weekday];
    const next = businessDailyHours.map((entry) => entry.weekday === weekday ? { ...entry, [field]: value } : entry);
    setBusinessCustomizedWeekdays(customizedWeekdays);
    setBusinessDailyHours(next);
    const summary = next.find((entry) => activeWeekdays.includes(entry.weekday) && (entry.workingHours || entry.workingHoursSecondWindow));
    setBusinessWorkingHours(summary?.workingHours ?? "");
    setBusinessWorkingHoursSecondWindow(summary?.workingHoursSecondWindow ?? "");
  }

  function handleSecondLocationDailyHoursChange(weekday: number, field: "workingHours" | "workingHoursSecondWindow", value: string) {
    markBrandingDraftDirty();
    setBusinessSecondLocation((current) => {
      const activeWeekdays = parseBusinessDays(current.workingDays).map((day) => BUSINESS_WEEKDAY_KEYS_BY_JS_DAY.indexOf(day as typeof BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[number]));
      const customizedWeekdays = current.customizedWeekdays.includes(weekday)
        ? current.customizedWeekdays
        : [...current.customizedWeekdays, weekday];
      const dailyHours = current.dailyHours.map((entry) => entry.weekday === weekday ? { ...entry, [field]: value } : entry);
      const summary = dailyHours.find((entry) => activeWeekdays.includes(entry.weekday) && (entry.workingHours || entry.workingHoursSecondWindow));
      return { ...current, customizedWeekdays, dailyHours, workingHours: summary?.workingHours ?? "", workingHoursSecondWindow: summary?.workingHoursSecondWindow ?? "" };
    });
  }

  function handleBrandingDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsBrandingDragActive(false);
    void handleBrandingFileSelection(event.dataTransfer.files?.[0] ?? null);
  }

  async function handleClearBranding() {
    if (businessSavePendingRef.current || !window.confirm("Deactivate this business and clear the form? Existing appointments and their history will be preserved. Future bookings and reschedules will be blocked until the business is configured again.")) return;
    businessSavePendingRef.current = true;
    setIsSavingBusiness(true);
    try {
      const payload = await readJson<BrandingResponse>(
        await fetch("/api/admin/branding", {
          body: JSON.stringify({ branding: null }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setWorkspaceBranding(payload.branding);
      setBusinessAppointmentShareCode(payload.branding?.appointmentShareCode ?? null);
      isBrandingDraftDirtyRef.current = false;
      setIsBrandingDraftDirty(false);
      syncBrandingDraft(payload.branding);
      setBrandingFeedback("Business details cleared.");
      setBusinessPanelRevision((current) => current + 1);
    } catch (error) {
      setBrandingFeedback(error instanceof Error ? error.message : "Unable to clear business details.");
    } finally {
      businessSavePendingRef.current = false;
      setIsSavingBusiness(false);
    }
  }

  function handleSchedulePoll() {
    const typedDrafts = pollScheduleTypedDrafts.filter((draft) =>
      draft.prompt.trim() || draft.topic.trim() || draft.options.some((option) => option.trim()),
    );

    if (!pollQuestions.length && !typedDrafts.length) {
      setPollFeedback("Add poll questions before scheduling a poll.");
      return;
    }

    if (!pollScheduleQuestionIds.length && !typedDrafts.length) {
      setPollFeedback("Select at least one poll question.");
      return;
    }

    for (const draft of typedDrafts) {
      const validationError = validatePollQuestionDraft(draft);

      if (validationError) {
        setPollFeedback(validationError);
        return;
      }
    }

    const recurrenceFrequency: PollRecurrenceFrequency | null = pollScheduleRepeat && !editingScheduledPollId ? pollScheduleCadence : null;

    if (!pollScheduleGroupIds.length) {
      setPollFeedback("Select at least one group for this poll.");
      return;
    }

    const title = pollScheduleTitle.trim();

    if (!title) {
      setPollFeedback("Poll topic is required.");
      return;
    }

    if (pollScheduleParticipantType === "open" && !isSuperAdmin) {
      if (!normalUserCategoryDefinitions[effectiveUserCategory].poll.shareOpenToAll) {
        openUpgradePanel({
          featureLabel: "Open polls",
          message: "Upgrade to Pro max",
          showProButton: false,
          showProMaxButton: true,
          targetCategory: "trapit-pro-max",
        });
        return;
      }
    }

    void mutateWorkspace(async () => {
      await readJson<PollsResponse>(
        await fetch("/api/admin/polls", {
          body: JSON.stringify({
            anonymous: pollScheduleAnonymous,
            branding: normalizeBrandingInput(workspaceBranding),
            generateQrCode: pollScheduleParticipantType === "open",
            mode: editingScheduledPollId ? "update-poll" : "schedule-poll",
            drafts: typedDrafts,
            openPollRequiresRegistration: pollScheduleOpenRequiresRegistration,
            participantGroupIds: pollScheduleGroupIds,
            participantType: pollScheduleParticipantType,
            pollId: editingScheduledPollId,
            questionIds: pollScheduleQuestionIds,
            recurrenceFrequency,
            title,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      markNotificationPromptOpportunity();
      setPollFeedback(editingScheduledPollId
        ? "Poll updated."
        : recurrenceFrequency ? "Repeating poll scheduled and started." : "Poll scheduled. Start it from the Polls page when you are ready.");
      resetPollScheduleForm();
      setOpenSection("history");
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to save the poll.", setPollFeedback);
    });
  }

  function handleAddTypedPollScheduleDraft() {
    setPollScheduleTypedDrafts((currentDrafts) => [...currentDrafts, createEmptyPollScheduleDraft()]);
  }

  function handleUpdateTypedPollScheduleDraft(
    draftIndex: number,
    updater: (draft: EditablePollScheduleDraft) => EditablePollScheduleDraft,
  ) {
    setPollScheduleTypedDrafts((currentDrafts) =>
      currentDrafts.map((draft, currentIndex) => (currentIndex === draftIndex ? updater(draft) : draft)),
    );
  }

  function handleRemoveTypedPollScheduleDraft(draftIndex: number) {
    setPollScheduleTypedDrafts((currentDrafts) =>
      currentDrafts.filter((_, currentIndex) => currentIndex !== draftIndex),
    );
  }

  function toggleOpenPollResultDetails(pollId: string) {
    setExpandedOpenPollResultIds((currentIds) => toggleArrayValue(currentIds, pollId));
  }

  function openPollResultDetails(pollId: string) {
    setExpandedOpenPollResultIds((currentIds) => [...new Set([...currentIds, pollId])]);
  }

  function toggleTestResultCollapse(testId: string) {
    setCollapsedTestResultIds((currentIds) => toggleArrayValue(currentIds, testId));
  }

  function openTestResultDetails(testId: string) {
    setCollapsedTestResultIds((currentIds) => [...new Set([...currentIds, testId])]);
  }

  function handleStartEditingGroup(group: ParticipantGroup) {
    setEditingGroupId(group.id);
    setEditingGroupDraft({
      generateInviteLink: Boolean(group.shareCode),
      inviteJoinMode: group.inviteJoinMode,
      name: group.name,
      participantIds: [...group.participantIds],
      shareCode: group.shareCode,
    });
    setGroupFeedback(null);
  }

  function handleCancelEditingGroup() {
    setEditingGroupId(null);
    setEditingGroupDraft(null);
  }

  function handleSaveGroup() {
    if (!editingGroupId || !editingGroupDraft) {
      return;
    }

    if (!editingGroupDraft.name.trim()) {
      setGroupFeedback("Group or class name is required.");
      return;
    }
    if (editingGroupDraft.name.trim().length > 30 && editingGroupDraft.name.trim() !== participantGroups.find((group) => group.id === editingGroupId)?.name) {
      setGroupFeedback("Use a group name of up to 30 characters.");
      return;
    }

    void mutateWorkspace(async () => {
      await readJson<ParticipantsResponse>(
        await fetch("/api/admin/participants", {
          body: JSON.stringify({
            generateInviteLink: editingGroupDraft.generateInviteLink,
            groupId: editingGroupId,
            inviteJoinMode: editingGroupDraft.inviteJoinMode,
            mode: "update-group",
            name: editingGroupDraft.name,
            participantIds: editingGroupDraft.participantIds,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setGroupFeedback(
        editingGroupDraft.generateInviteLink
          ? "Group updated. Share the invite link with users so they can join based on this group setting."
          : "Group updated. New users will receive addition requests.",
      );
      setEditingGroupId(null);
      setEditingGroupDraft(null);
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to update the group.", setGroupFeedback);
    });
  }

  function handleLeaveGroup(groupId: string, membershipId?: string) {
    if (!window.confirm("Leave this group?")) {
      return;
    }

    void mutateWorkspace(async () => {
      const payload = await readJson<ParticipantsResponse>(
        await fetch("/api/admin/participants", {
          body: JSON.stringify({
            groupId,
            membershipId,
            mode: "leave-group",
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setParticipants(payload.participants);
      setParticipantGroups(payload.participantGroups);
      setGroupJoinRequests(payload.groupJoinRequests);
      setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
      setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
      setGroupFeedback("You left the group.");
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to leave the group.", setGroupFeedback);
    });
  }

  function handleCreateEmptyGroup() {
    setGroupFeedback(null);
    void mutateWorkspace(async () => {
      const payload = await readJson<ParticipantsResponse>(
        await fetch("/api/admin/participants", {
          body: JSON.stringify({
            generateInviteLink: true,
            inviteJoinMode: "approval-required",
            mode: "create-group",
            name: "",
            participantIds: [],
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setParticipants(payload.participants);
      setParticipantGroups(payload.participantGroups);
      setGroupJoinRequests(payload.groupJoinRequests);
      setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
      setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to create the group.", setGroupFeedback);
    });
  }

  function handleRenameCreatedGroup(groupId: string, rawName: string) {
    const nextName = rawName.trim().slice(0, 30);
    const existingGroup = participantGroups.find((group) => group.id === groupId);
    if (!existingGroup || existingGroup.name === nextName) {
      return;
    }

    void mutateWorkspace(async () => {
      const payload = await readJson<ParticipantsResponse>(
        await fetch("/api/admin/participants", {
          body: JSON.stringify({
            generateInviteLink: true,
            groupId,
            inviteJoinMode: "approval-required",
            mode: "update-group",
            name: nextName,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setParticipants(payload.participants);
      setParticipantGroups(payload.participantGroups);
      setGroupJoinRequests(payload.groupJoinRequests);
      setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
      setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
      setGroupFeedback("Group name saved.");
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to save the group name.", setGroupFeedback);
    });
  }

  function handleAddMemberDirectToGroup(groupId: string, participant: ParticipantProfile) {
    setGroupFeedback(null);
    void mutateWorkspace(async () => {
      const payload = await readJson<ParticipantsResponse>(
        await fetch("/api/admin/participants", {
          body: JSON.stringify({
            groupId,
            mode: "add-group-member",
            targetIdentifier: participant.identifier,
            targetLabel: participant.label,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setParticipants(payload.participants);
      setParticipantGroups(payload.participantGroups);
      setGroupJoinRequests(payload.groupJoinRequests);
      setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
      setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
      setGroupMemberSearchByGroupId((current) => ({ ...current, [groupId]: "" }));
      setGroupFeedback(`Added ${participant.label} to the group.`);
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to add member to the group.", setGroupFeedback);
    });
  }

  function handleRemoveMemberFromGroup(groupId: string, memberIdentifier: string, membershipId?: string) {
    if (!window.confirm("Remove this member from the group?")) {
      return;
    }

    void mutateWorkspace(async () => {
      const payload = await readJson<ParticipantsResponse>(
        await fetch("/api/admin/participants", {
          body: JSON.stringify({
            groupId,
            memberIdentifier,
            membershipId,
            mode: "remove-group-member",
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setParticipants(payload.participants);
      setParticipantGroups(payload.participantGroups);
      setGroupJoinRequests(payload.groupJoinRequests);
      setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
      setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
      setGroupFeedback("Member removed from the group.");
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to remove member from the group.", setGroupFeedback);
    });
  }

  function handleToggleGroupMemberAdmin(groupId: string, memberIdentifier: string) {
    setGroupFeedback(null);
    lastLocalMutationMsRef.current = Date.now();
    setParticipantGroups((current) =>
      current.map((group) => {
        if (group.id !== groupId) return group;
        const admins = group.adminIdentifiers ?? [];
        const isCurrentlyAdmin = admins.some((adminId) => participantIdentifiersMatch(adminId, memberIdentifier));
        return {
          ...group,
          adminIdentifiers: isCurrentlyAdmin
            ? admins.filter((adminId) => !participantIdentifiersMatch(adminId, memberIdentifier))
            : [...admins, memberIdentifier],
        };
      }),
    );

    void (async () => {
      try {
        const payload = await readJson<ParticipantsResponse>(
          await fetch("/api/admin/participants", {
            body: JSON.stringify({
              groupId,
              memberIdentifier,
              mode: "toggle-group-admin",
            }),
            headers: {
              "Content-Type": "application/json",
            },
            method: "POST",
          }),
        );

        setParticipants(payload.participants);
        setParticipantGroups(payload.participantGroups);
        setGroupJoinRequests(payload.groupJoinRequests);
        setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
        setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
        setGroupFeedback("Group admin role updated.");
      } catch (error) {
        handleWorkspaceActionError(error, "Unable to update group admin role.", setGroupFeedback);
      }
    })();
  }

  function handleToggleGroupAttendanceTracking(groupId: string, nextEnabled: boolean) {
    setGroupFeedback(null);
    lastLocalMutationMsRef.current = Date.now();
    setParticipantGroups((current) =>
      current.map((group) =>
        group.id === groupId ? { ...group, attendanceTrackingEnabled: nextEnabled } : group,
      ),
    );

    void (async () => {
      try {
        const payload = await readJson<ParticipantsResponse>(
          await fetch("/api/admin/participants", {
            body: JSON.stringify({
              enabled: nextEnabled,
              groupId,
              mode: "toggle-group-attendance-tracking",
            }),
            headers: {
              "Content-Type": "application/json",
            },
            method: "POST",
          }),
        );

        setParticipants(payload.participants);
        setParticipantGroups(payload.participantGroups);
        setGroupJoinRequests(payload.groupJoinRequests);
        setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
        setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
      } catch (error) {
        setParticipantGroups((current) =>
          current.map((group) =>
            group.id === groupId ? { ...group, attendanceTrackingEnabled: !nextEnabled } : group,
          ),
        );
        handleWorkspaceActionError(error, "Unable to update attendance tracking.", setGroupFeedback);
      }
    })();
  }

  function handleCycleGroupMemberAttendance(groupId: string, record: GroupMembershipRecord, dateKey: string) {
    const currentStatus = record.attendanceByDateKey?.[dateKey] ?? null;
    const nextStatus: "present" | "absent" | null =
      currentStatus === "present" ? "absent" : currentStatus === "absent" ? null : "present";

    lastLocalMutationMsRef.current = Date.now();
    setOwnedGroupMemberships((current) => {
      const hasRecord = current.some((entry) => entry.id === record.id);
      if (!hasRecord) {
        const nextAttendance = { ...(record.attendanceByDateKey ?? {}) };
        if (nextStatus === null) {
          delete nextAttendance[dateKey];
        } else {
          nextAttendance[dateKey] = nextStatus;
        }
        return [...current, { ...record, attendanceByDateKey: nextAttendance }];
      }
      return current.map((entry) => {
        if (entry.id !== record.id) return entry;
        const nextAttendance = { ...(entry.attendanceByDateKey ?? {}) };
        if (nextStatus === null) {
          delete nextAttendance[dateKey];
        } else {
          nextAttendance[dateKey] = nextStatus;
        }
        return { ...entry, attendanceByDateKey: nextAttendance };
      });
    });

    void (async () => {
      try {
        const payload = await readJson<ParticipantsResponse>(
          await fetch("/api/admin/participants", {
            body: JSON.stringify({
              dateKey,
              groupId,
              memberIdentifier: record.userIdentifier,
              membershipId: record.id.startsWith("creator-") ? undefined : record.id,
              mode: "mark-group-attendance",
              status: nextStatus,
            }),
            headers: {
              "Content-Type": "application/json",
            },
            method: "POST",
          }),
        );

        setParticipants(payload.participants);
        setParticipantGroups(payload.participantGroups);
        setGroupJoinRequests(payload.groupJoinRequests);
        setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
        setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
      } catch (error) {
        handleWorkspaceActionError(error, "Unable to update attendance.", setGroupFeedback);
      }
    })();
  }

  function isCompletePhoneNumberSearch(value: string) {
    return value.replace(/\D/g, "").length >= 10;
  }

  function handleDeclareGroupIntroducingAdmin(groupId: string, membershipId: string, adminPhoneNumber: string) {
    if (!isCompletePhoneNumberSearch(adminPhoneNumber)) {
      setGroupFeedback("Enter the complete phone number to declare the introducing admin.");
      return;
    }

    setGroupFeedback(null);
    lastLocalMutationMsRef.current = Date.now();
    void (async () => {
      try {
        const payload = await readJson<ParticipantsResponse>(
          await fetch("/api/admin/participants", {
            body: JSON.stringify({
              adminPhoneNumber: adminPhoneNumber.trim(),
              groupId,
              membershipId,
              mode: "declare-group-admin",
            }),
            headers: {
              "Content-Type": "application/json",
            },
            method: "POST",
          }),
        );

        setParticipants(payload.participants);
        setParticipantGroups(payload.participantGroups);
        setGroupJoinRequests(payload.groupJoinRequests);
        setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
        setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
        setGroupIntroAdminPhoneByRecordId((current) => ({ ...current, [membershipId]: "" }));
        setGroupFeedback("Introducing admin updated.");
      } catch (error) {
        handleWorkspaceActionError(error, "Unable to update introducing admin.", setGroupFeedback);
      }
    })();
  }

  function buildGroupAttendanceCalendarWindow(offsetWeeks = 0, groupCreatedAt?: string | null) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const currentWeekSunday = new Date(today);
    currentWeekSunday.setDate(today.getDate() - today.getDay());
    currentWeekSunday.setHours(0, 0, 0, 0);

    const parsedCreatedAt = groupCreatedAt ? new Date(groupCreatedAt) : null;
    const earliestAllowedDate = parsedCreatedAt && !Number.isNaN(parsedCreatedAt.getTime())
      ? new Date(parsedCreatedAt.getFullYear(), parsedCreatedAt.getMonth(), 1)
      : new Date(today.getFullYear(), today.getMonth(), 1);
    earliestAllowedDate.setHours(0, 0, 0, 0);

    const earliestWeekSunday = new Date(earliestAllowedDate);
    earliestWeekSunday.setDate(earliestAllowedDate.getDate() - earliestAllowedDate.getDay());
    earliestWeekSunday.setHours(0, 0, 0, 0);

    const minOffsetWeeks = Math.min(
      0,
      Math.round((earliestWeekSunday.getTime() - currentWeekSunday.getTime()) / (7 * 24 * 60 * 60 * 1000)),
    );
    const clampedOffsetWeeks = Math.max(minOffsetWeeks, Math.min(0, offsetWeeks));

    const weekStartSunday = new Date(currentWeekSunday);
    weekStartSunday.setDate(currentWeekSunday.getDate() + clampedOffsetWeeks * 7);

    const weekdayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(weekStartSunday);
      date.setDate(weekStartSunday.getDate() + index);
      date.setHours(0, 0, 0, 0);
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const day = String(date.getDate()).padStart(2, "0");
      const dateKey = `${year}-${month}-${day}`;
      const weekdayLabel = weekdayLabels[date.getDay()] ?? "Sun";
      const dateLabel = date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
      const isFuture = date > today;
      const isBeforeCreationMonth = date < earliestAllowedDate;
      return {
        dateKey,
        dateLabel,
        isBeforeCreationMonth,
        isFuture,
        isOutOfBounds: isFuture || isBeforeCreationMonth,
        label: `${weekdayLabel} ${dateLabel}`,
        weekdayLabel,
      };
    }).filter((entry) => !entry.isOutOfBounds);

    return {
      canGoNext: clampedOffsetWeeks < 0,
      canGoPrevious: clampedOffsetWeeks > minOffsetWeeks,
      clampedOffsetWeeks,
      days,
    };
  }

  function buildGroupPaymentCalendarWindow(offsetMonths = 0, boundaryIso?: string | null) {
    const today = new Date();
    const currentMonthIndex = today.getFullYear() * 12 + today.getMonth();
    const parsedBoundary = boundaryIso ? new Date(boundaryIso) : null;
    const earliestMonthIndex =
      parsedBoundary && !Number.isNaN(parsedBoundary.getTime())
        ? parsedBoundary.getFullYear() * 12 + parsedBoundary.getMonth()
        : currentMonthIndex;

    const minStartMonthIndex = Math.min(earliestMonthIndex, currentMonthIndex);
    const defaultStartMonthIndex = Math.max(minStartMonthIndex, currentMonthIndex - 2);
    const maxStartMonthIndex = currentMonthIndex + 6;
    const minOffset = minStartMonthIndex - defaultStartMonthIndex;
    const maxOffset = maxStartMonthIndex - defaultStartMonthIndex;
    const clampedOffsetMonths = Math.max(minOffset, Math.min(maxOffset, offsetMonths));
    const startMonthIndex = defaultStartMonthIndex + clampedOffsetMonths;

    const months = Array.from({ length: 6 }, (_, index) => {
      const monthIndex = startMonthIndex + index;
      const year = Math.floor(monthIndex / 12);
      const month0 = ((monthIndex % 12) + 12) % 12;
      const monthKey = `${year}-${String(month0 + 1).padStart(2, "0")}`;
      const date = new Date(year, month0, 1);
      const monthLabel = date.toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
      return {
        isBeforeBoundary: monthIndex < minStartMonthIndex,
        monthKey,
        monthLabel,
      };
    });

    return {
      canGoNext: clampedOffsetMonths < maxOffset,
      canGoPrevious: clampedOffsetMonths > minOffset,
      clampedOffsetMonths,
      months,
    };
  }

  function getMemberLeaveCutoffKeys(record: GroupMembershipRecord): {
    leaveDateKey: string | null;
    leaveMonthKey: string | null;
  } {
    if (record.status !== "left" && record.status !== "removed") {
      return { leaveDateKey: null, leaveMonthKey: null };
    }
    const endedSource = record.endedAt ?? record.updatedAt;
    const parsed = endedSource ? new Date(endedSource) : null;
    if (!parsed || Number.isNaN(parsed.getTime())) {
      return { leaveDateKey: "0000-01-01", leaveMonthKey: "0000-01" };
    }
    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, "0");
    const day = String(parsed.getDate()).padStart(2, "0");
    return {
      leaveDateKey: `${year}-${month}-${day}`,
      leaveMonthKey: `${year}-${month}`,
    };
  }

  function getPendingMonthsUpToTarget(
    record: GroupMembershipRecord,
    groupCreatedAt: string | null | undefined,
    targetMonthKey: string,
  ): string[] {
    const match = targetMonthKey.match(/^(\d{4})-(\d{2})$/);
    if (!match) return [targetMonthKey];
    const targetYear = Number.parseInt(match[1], 10);
    const targetMonth0 = Number.parseInt(match[2], 10) - 1;
    const targetMonthIndex = targetYear * 12 + targetMonth0;

    const boundaryCandidates: number[] = [];
    for (const iso of [record.joinedAt, record.createdAt, groupCreatedAt]) {
      if (!iso) continue;
      const parsed = new Date(iso);
      if (!Number.isNaN(parsed.getTime())) {
        boundaryCandidates.push(parsed.getFullYear() * 12 + parsed.getMonth());
      }
    }
    const startMonthIndex = boundaryCandidates.length > 0
      ? Math.max(...boundaryCandidates)
      : targetMonthIndex;
    if (targetMonthIndex < startMonthIndex) return [];

    const pending: string[] = [];
    const payments = record.paymentsByMonthKey ?? {};
    for (let idx = startMonthIndex; idx <= targetMonthIndex; idx += 1) {
      const y = Math.floor(idx / 12);
      const m0 = ((idx % 12) + 12) % 12;
      const key = `${y}-${String(m0 + 1).padStart(2, "0")}`;
      if (!payments[key]) {
        pending.push(key);
      }
    }
    return pending;
  }

  function handleOpenGroupPaymentPrompt(group: ParticipantGroup) {
    const isAlreadyEnabled = Boolean(group.paymentTrackingEnabled && (group.monthlyPaymentAmountInr ?? 0) > 0);
    if (!isSuperAdmin && !isAlreadyEnabled) {
      const maxAllowed = effectiveUserCategory === "trapit-pro-max"
        ? 10
        : effectiveUserCategory === "trapit-pro"
          ? 4
          : 0;
      const currentEnabledCount = participantGroups.filter(
        (entry) =>
          entry.id !== group.id
          && entry.ownerIdentifier
          && currentAdminIdentifier
          && participantIdentifiersMatch(entry.ownerIdentifier, currentAdminIdentifier)
          && entry.paymentTrackingEnabled
          && (entry.monthlyPaymentAmountInr ?? 0) > 0,
      ).length;

      if (maxAllowed === 0 || currentEnabledCount >= maxAllowed) {
        openUpgradePanel({
          featureLabel: "Group Payments",
          message: effectiveUserCategory === "trapit-normal" ? "Upgrade to Pro or Pro max" : "Upgrade to Pro max",
          showProButton: effectiveUserCategory === "trapit-normal",
          showProMaxButton: effectiveUserCategory !== "trapit-pro-max",
          targetCategory: effectiveUserCategory === "trapit-normal" ? "trapit-pro" : "trapit-pro-max",
        });
        return;
      }
    }

    setGroupPaymentPromptFeedback(null);
    setGroupPaymentPromptGroup({
      amountDraft: String(group.monthlyPaymentAmountInr ?? 500),
      commitmentDraft: group.paymentCommitment ?? "",
      currentEnabled: Boolean(group.paymentTrackingEnabled),
      groupId: group.id,
      groupName: group.name,
    });
  }

  async function handleSaveGroupPaymentSettings(enable: boolean) {
    if (!groupPaymentPromptGroup) return;
    const parsedAmount = Math.round(Number(groupPaymentPromptGroup.amountDraft));
    if (enable && (!Number.isFinite(parsedAmount) || parsedAmount <= 0)) {
      setGroupPaymentPromptFeedback("Enter a valid monthly payment amount in INR.");
      return;
    }
    if (enable && !groupPaymentPromptGroup.commitmentDraft.trim()) {
      setGroupPaymentPromptFeedback("Explain why you are asking for payment before enabling it.");
      return;
    }
    if (enable && (!payoutAccount || payoutAccount.status !== "verified" || !payoutAccount.linkedAccountId)) {
      setGroupPaymentPromptFeedback(
        "Your bank details must be up to date, verified, and linked in Pay Account Settings before activating payments for this group.",
      );
      return;
    }

    setGroupPaymentPromptFeedback(null);
    lastLocalMutationMsRef.current = Date.now();
    try {
      const payload = await readJson<ParticipantsResponse>(
        await fetch("/api/admin/participants", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            enabled: enable,
            groupId: groupPaymentPromptGroup.groupId,
            mode: "toggle-group-payment-tracking",
            monthlyPaymentAmountInr: enable ? parsedAmount : null,
            paymentCommitment: enable ? groupPaymentPromptGroup.commitmentDraft.trim() : undefined,
          }),
        }),
      );
      setParticipants(payload.participants);
      setParticipantGroups(payload.participantGroups);
      setGroupJoinRequests(payload.groupJoinRequests);
      setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
      setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
      setGroupPaymentPromptGroup(null);
      setGroupFeedback(
        enable
          ? `Monthly group payment enabled (INR ${parsedAmount}/month).`
          : "Monthly group payment disabled.",
      );
    } catch (error) {
      setGroupPaymentPromptFeedback(
        error instanceof Error ? error.message : "Unable to update group payment settings.",
      );
    }
  }

  async function handleInitiatePayoutOnboarding() {
    if (isOnboardingPayout) return;
    setIsOnboardingPayout(true);
    setPayoutFeedback(null);
    try {
      const payload = await readJson<{
        linkedAccountId: string | null;
        onboardingUrl: string;
        payoutAccount: { linkedAccountId: string; status: "created" | "onboarding" | "verified"; updatedAt: string } | null;
      }>(
        await fetch("/api/user/payments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "initiate-onboarding" }),
        }),
      );
      if (payload.payoutAccount) {
        setPayoutAccount(payload.payoutAccount);
      }
      if (typeof window !== "undefined" && payload.onboardingUrl) {
        window.location.assign(payload.onboardingUrl);
      }
    } catch (error) {
      setPayoutFeedback(error instanceof Error ? error.message : "Unable to initiate Razorpay account onboarding.");
    } finally {
      setIsOnboardingPayout(false);
    }
  }
  const isScheduleSelfTestSelected = scheduleParticipantGroupIds.includes(SELF_TEST_GROUP_OPTION_ID);
  const selectedScheduleGroupIds = scheduleParticipantGroupIds.filter((groupId) => groupId !== SELF_TEST_GROUP_OPTION_ID);
  const ownedScheduleGroups = participantGroups.filter((group) => Boolean(currentAdminIdentifier && group.ownerIdentifier && participantIdentifiersMatch(group.ownerIdentifier, currentAdminIdentifier)));
  const managedCreatedGroups = participantGroups.filter((group) =>
    Boolean(
      currentAdminIdentifier
      && ((group.ownerIdentifier && participantIdentifiersMatch(group.ownerIdentifier, currentAdminIdentifier))
        || (group.adminIdentifiers ?? []).some((adminId) => participantIdentifiersMatch(adminId, currentAdminIdentifier))),
    ),
  );
  const editingScheduledTest = scheduledTests.find((test) => test.id === editingScheduledTestId);
  const scheduleGroupOptions = ownedScheduleGroups.filter((group) => group.participantIds.length > 0);
  const selectedScheduleMemberIds = new Set(participantGroups.filter((group) => selectedScheduleGroupIds.includes(group.id)).flatMap((group) => group.participantIds));
  const minimumScheduleMembers = isGameMode || assessmentKind === "instant" ? 4 : 1;
  const hasLegacyScheduleAudience = Boolean(editingScheduledTest && (editingScheduledTest.participantIds.length || selectedScheduleGroupIds.some((id) => !ownedScheduleGroups.some((group) => group.id === id))));
  const eligibleSchedulePools = pools.filter((pool) => pool.questionIds.length >= (isGameMode ? 20 : Number(scheduleQuestionCount)) || (editingScheduledTest && pool.id === schedulePoolId));
  const canSubmitSchedule = Boolean(scheduleTitle.trim()
    && (scheduleTitle.trim().length <= 30 || scheduleTitle.trim() === editingScheduledTest?.title)
    && schedulePoolId
    && (hasLegacyScheduleAudience || (selectedScheduleGroupIds.length > 0 && selectedScheduleMemberIds.size >= minimumScheduleMembers))
    && (isGameMode || (Number(scheduleDurationMinutes) > 0 && Number(scheduleQuestionCount) > 0
      && (assessmentKind === "instant" || Boolean(scheduleStartsAtInput)))));

  function handleScheduleTest() {
    if (!isSuperAdmin && !isScheduleSelfTestSelected) {
      if (effectiveUserCategory === "trapit-normal") {
        openUpgradePanel({
          featureLabel: "Scheduled tests",
          message: "Upgrade to Pro or Pro max",
          showProButton: true,
          showProMaxButton: true,
          targetCategory: "trapit-pro",
        });
        return;
      }
      const now = new Date();
      const periodStartTime = categorySnapshot?.usagePeriod ? new Date(categorySnapshot.usagePeriod.startsAt).getTime() : null;
      const periodEndTime = categorySnapshot?.usagePeriod ? new Date(categorySnapshot.usagePeriod.endsAt).getTime() : null;
      const scheduledTestsThisMonth = scheduledTests
        .filter((test) => test.id !== editingScheduledTestId)
        .filter((test) => {
          const createdAt = new Date(test.createdAt);
          if (periodStartTime !== null && periodEndTime !== null) {
            return createdAt.getTime() >= periodStartTime && createdAt.getTime() < periodEndTime;
          }
          return createdAt.getFullYear() === now.getFullYear() && createdAt.getMonth() === now.getMonth();
        }).length;
      const plannedCount = editingScheduledTestId || isGameMode || scheduleRepeatMode === "none"
        ? 1
        : Math.min(10, Math.max(1, Number.parseInt(scheduleRepeatInstanceCount, 10) || 1));
      const maxTests = categorySnapshot?.scheduledTestLimit ?? normalUserCategoryDefinitions[effectiveUserCategory].test.maxScheduledTestsPerMonth;
      if (scheduledTestsThisMonth + plannedCount > maxTests && effectiveUserCategory === "trapit-pro") {
        openUpgradePanel({
          featureLabel: "Scheduled tests",
          message: "Upgrade to Pro max",
          showProButton: false,
          showProMaxButton: true,
          targetCategory: "trapit-pro-max",
        });
        return;
      }
    }
    if (!scheduleTitle.trim() || (scheduleTitle.trim().length > 30 && scheduleTitle.trim() !== editingScheduledTest?.title)) {
      setScheduleFeedback("Enter a name of up to 30 characters.");
      return;
    }
    if (!hasLegacyScheduleAudience && (!selectedScheduleGroupIds.length || selectedScheduleGroupIds.some((id) => !ownedScheduleGroups.some((group) => group.id === id)) || selectedScheduleMemberIds.size < minimumScheduleMembers)) {
      setScheduleFeedback(`Select your groups with at least ${minimumScheduleMembers} unique member${minimumScheduleMembers === 1 ? "" : "s"}.`);
      return;
    }
    if (!schedulePoolId) {
      setScheduleFeedback("Select a question pool first.");
      return;
    }

    if (isGameMode) {
      if ((pools.find((pool) => pool.id === schedulePoolId)?.questionIds.length ?? 0) < 20) {
        setScheduleFeedback("Select a pool with at least 20 questions.");
        return;
      }
      if (!editingScheduledTestId && whatsappNotificationsEnabled) {
        setIsWhatsAppScheduleConfirmOpen(true);
        return;
      }
      executeScheduleTest(false);
      return;
    }

    const durationMinutes = Number(scheduleDurationMinutes);
    const questionCount = Number(scheduleQuestionCount);

    if (!Number.isFinite(durationMinutes) || durationMinutes < 1) {
      setScheduleFeedback("Duration must be at least 1 minute.");
      return;
    }

    if (!Number.isFinite(questionCount) || questionCount < 1) {
      setScheduleFeedback("Question count must be at least 1.");
      return;
    }
    if ((pools.find((pool) => pool.id === schedulePoolId)?.questionIds.length ?? 0) < questionCount) {
      setScheduleFeedback("Select a pool with enough questions.");
      return;
    }

    if (isScheduleSelfTestSelected && !currentAdminIdentifier) {
      setScheduleFeedback("Your account needs a participant identifier before you can create a self test.");
      return;
    }

    if (assessmentKind !== "instant" && (!scheduleStartsAtInput || Number.isNaN(new Date(scheduleStartsAtInput).getTime()))) {
      setScheduleFeedback("Choose a valid test date and time.");
      return;
    }

    if (!editingScheduledTestId && whatsappNotificationsEnabled) {
      setIsWhatsAppScheduleConfirmOpen(true);
      return;
    }

    executeScheduleTest(false);
  }

  function executeScheduleTest(sendWhatsAppNotification: boolean) {
    setIsWhatsAppScheduleConfirmOpen(false);
    if (isGameMode) {
      const waitingRoomTab = window.open("about:blank", "_blank");
      let gameCreated = false;
      if (waitingRoomTab) {
        waitingRoomTab.opener = null;
        waitingRoomTab.document.title = "Opening game waiting room...";
      }

      void mutateWorkspace(async () => {
        const payload = await readJson<{ game: AvailableGameSummary }>(
          await fetch("/api/admin/games", {
            body: JSON.stringify({
              participantGroupIds: selectedScheduleGroupIds,
              poolId: schedulePoolId,
              sendWhatsAppNotification,
              title: scheduleTitle.trim(),
            }),
            headers: { "Content-Type": "application/json" },
            method: "POST",
          }),
        );
        gameCreated = true;

        if (waitingRoomTab) {
          waitingRoomTab.location.replace(`/user/game/${encodeURIComponent(payload.game.id)}`);
        } else {
          setScheduleFeedback("Game created. Open it from the Upcoming table; the browser blocked the waiting-room tab.");
        }

        if (waitingRoomTab) {
          setScheduleFeedback("Game created. The waiting room opened in a new tab.");
        }
        resetScheduledTestForm();
      }).catch((error) => {
        if (!gameCreated) {
          waitingRoomTab?.close();
        }
        handleWorkspaceActionError(error, "Unable to create the game.", setScheduleFeedback);
      });
      return;
    }

    const durationMinutes = Number(scheduleDurationMinutes);
    const questionCount = Number(scheduleQuestionCount);
    const effectiveStartsAtInput = (scheduleStartsAtInput ?? "").trim() || createDefaultScheduleTime();
    const startsAt = assessmentKind === "instant" && !editingScheduledTestId ? new Date().toISOString() : new Date(effectiveStartsAtInput).toISOString();
    const parsedInstanceCount = Math.min(10, Math.max(1, Number.parseInt(scheduleRepeatInstanceCount, 10) || 1));
    const effectiveRepeatMode = editingScheduledTestId || parsedInstanceCount <= 1 ? "none" : scheduleRepeatMode;
    const scheduleStartInputs = getRecurringScheduleInputs(
      effectiveStartsAtInput,
      effectiveRepeatMode,
      parsedInstanceCount,
    );
    const recurrenceStartsAt = scheduleStartInputs.map((value) => {
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? startsAt : parsed.toISOString();
    });

    void mutateWorkspace(async () => {
      await readJson<ScheduledTestsResponse>(
        await fetch("/api/admin/tests", {
          body: JSON.stringify({
            assessmentKind: editingScheduledTest?.assessmentKind ?? assessmentKind,
            branding: normalizeBrandingInput(workspaceBranding),
            durationMinutes,
            generateInviteLink: editingScheduledTest ? Boolean(editingScheduledTest.shareCode) : false,
            instanceCount: editingScheduledTestId ? undefined : scheduleStartInputs.length,
            participantGroupIds: isScheduleSelfTestSelected ? [] : selectedScheduleGroupIds,
            participantIds: isScheduleSelfTestSelected && currentAdminIdentifier ? [currentAdminIdentifier] : scheduleParticipantIds,
            poolId: schedulePoolId,
            questionCount,
            recurrenceStartsAt: editingScheduledTestId ? undefined : recurrenceStartsAt,
            repeatMode: effectiveRepeatMode,
            sendWhatsAppNotification,
            startsAt,
            testId: editingScheduledTestId,
            title: (scheduleTitle ?? "").trim(),
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: editingScheduledTestId ? "PATCH" : "POST",
        }),
      );

      markNotificationPromptOpportunity();
      setScheduleFeedback(
        editingScheduledTestId
          ? "Test updated."
          : effectiveRepeatMode === "none" || scheduleStartInputs.length === 1
            ? "Test scheduled."
            : `${scheduleStartInputs.length} recurring tests scheduled.`,
      );
      resetScheduledTestForm();
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to save the test.", setScheduleFeedback);
    });
  }

  function handleAcceptGame(gameId: string) {
    const gameTab = window.open(`/user/game/${encodeURIComponent(gameId)}?accept=1`, "_blank", "noopener,noreferrer");
    setFeedback(gameTab ? "Game opened in a dedicated tab." : "Allow pop-ups to open the game waiting room.");
  }

  function handleStartGame(gameId: string) {
    void mutateWorkspace(async () => {
      await readJson(await fetch(`/api/user/games/${encodeURIComponent(gameId)}/start`, { method: "POST" }));
      window.open(`/user/game/${encodeURIComponent(gameId)}`, "_blank", "noopener,noreferrer");
    }).catch((error) => handleWorkspaceActionError(error, "Unable to start the game.", setFeedback));
  }

  const selectedPool = pools.find((pool) => pool.id === schedulePoolId) ?? null;
  const parsedScheduleInstanceCount = Math.min(10, Math.max(1, Number.parseInt(scheduleRepeatInstanceCount, 10) || 1));
  const schedulePreviewInputs = getRecurringScheduleInputs(
    scheduleStartsAtInput,
    editingScheduledTestId ? "none" : scheduleRepeatMode,
    parsedScheduleInstanceCount,
  );
  const selectedQuestionBankPool = pools.find((pool) => pool.id === selectedQuestionBankPoolId) ?? null;
  const participantHistoryByTestId = new Map(
    participantTestHistory.map((entry) => [entry.testId, entry]),
  );
  const sortedScheduledTests = [...scheduledTests].sort((leftTest, rightTest) => {
    const priorityDifference =
      adminTestStatusPriority[leftTest.status] - adminTestStatusPriority[rightTest.status];

    if (priorityDifference !== 0) {
      return priorityDifference;
    }

    return new Date(rightTest.startsAt).getTime() - new Date(leftTest.startsAt).getTime();
  });
  const filteredQuestionBankQuestions = useMemo(
    () =>
      selectedQuestionBankPoolId
        ? questions.filter((question) => question.poolIds.includes(selectedQuestionBankPoolId))
        : [],
    [questions, selectedQuestionBankPoolId],
  );
  const filteredQuestionBankQuestionIds = useMemo(
    () =>
      filteredQuestionBankQuestions
        .filter((question) => question.canManage)
        .map((question) => question.id),
    [filteredQuestionBankQuestions],
  );
  const selectedVisibleQuestionIds = useMemo(
    () =>
      filteredQuestionBankQuestionIds.filter((questionId) =>
        selectedQuestionIds.includes(questionId),
      ),
    [filteredQuestionBankQuestionIds, selectedQuestionIds],
  );
  const areAllVisibleQuestionsSelected =
    filteredQuestionBankQuestionIds.length > 0 &&
    filteredQuestionBankQuestionIds.every((questionId) => selectedQuestionIds.includes(questionId));
  const selectedVisiblePollQuestionIds = pollQuestions
    .map((question) => question.id)
    .filter((questionId) => selectedPollQuestionIds.includes(questionId));
  const areAllPollQuestionsSelected =
    pollQuestions.length > 0 && pollQuestions.every((question) => selectedPollQuestionIds.includes(question.id));
  const questionBankQuestionPositionById = useMemo(
    () =>
      new Map(
        filteredQuestionBankQuestions.map((question, index) => [question.id, index + 1]),
      ),
    [filteredQuestionBankQuestions],
  );
  const { duplicateQuestionGroups, removableDuplicateQuestionIds, duplicateQuestionGroupByQuestionId } = useMemo(() => {
    const groupsBySig = new Map<string, WorkspaceQuestion[]>();

    for (const question of filteredQuestionBankQuestions) {
      const signature = createQuestionDuplicateSignature(question);
      const existingQuestions = groupsBySig.get(signature);

      if (existingQuestions) {
        existingQuestions.push(question);
      } else {
        groupsBySig.set(signature, [question]);
      }
    }

    const groups = Array.from(groupsBySig.entries())
      .filter(([, duplicateQuestions]) => duplicateQuestions.length > 1)
      .map(([signature, duplicateQuestions]) => ({
        questions: duplicateQuestions,
        signature,
      }));
    const removableIds = Array.from(new Set(
      groups.flatMap((duplicateGroup) =>
        duplicateGroup.questions
          .slice(1)
          .filter((question) => question.canManage)
          .map((question) => question.id),
      ),
    ));
    const byQuestionId = new Map<
      string,
      {
        questions: WorkspaceQuestion[];
        signature: string;
      }
    >();

    for (const duplicateGroup of groups) {
      for (const question of duplicateGroup.questions) {
        byQuestionId.set(question.id, duplicateGroup);
      }
    }

    return {
      duplicateQuestionGroupByQuestionId: byQuestionId,
      duplicateQuestionGroups: groups,
      removableDuplicateQuestionIds: removableIds,
    };
  }, [filteredQuestionBankQuestions]);

  const filteredShareableParticipants = participants.filter((participant) => {
    if (currentAdminIdentifier && participantIdentifiersMatch(participant.identifier, currentAdminIdentifier)) {
      return false;
    }

    const query = poolShareSearch.trim();

    if (!query) {
      return false;
    }

    return matchesParticipantSearch(participant, query);
  });
  const mergedTestListMap = new Map<string, UnifiedAdminTestListItem>();

  for (const scheduledTest of sortedScheduledTests) {
    mergedTestListMap.set(scheduledTest.id, {
      durationMinutes: scheduledTest.durationMinutes,
      hasAdminScope: true,
      hasParticipantScope: false,
      id: scheduledTest.id,
      poolId: scheduledTest.poolId,
      questionCount: scheduledTest.questionCount,
      scheduledTest,
      startsAt: scheduledTest.startsAt,
      status: scheduledTest.status,
      title: scheduledTest.title,
    });
  }

  for (const participantTest of participantTests) {
    const existingItem = mergedTestListMap.get(participantTest.id);

    mergedTestListMap.set(participantTest.id, {
      durationMinutes: existingItem?.durationMinutes ?? participantTest.durationMinutes,
      hasAdminScope: existingItem?.hasAdminScope ?? false,
      hasParticipantScope: true,
      id: participantTest.id,
      participantHistoryEntry: participantHistoryByTestId.get(participantTest.id),
      participantTest,
      poolId: existingItem?.poolId ?? participantTest.poolId,
      questionCount: existingItem?.questionCount ?? participantTest.questionCount,
      scheduledTest: existingItem?.scheduledTest,
      startsAt: existingItem?.startsAt ?? participantTest.startsAt,
      status: existingItem?.status ?? participantTest.status,
      title: existingItem?.title ?? participantTest.title,
    });
  }

  const filteredMergedTests = Array.from(mergedTestListMap.values())
    .filter((test) => {
      if (testListFilter === "admin") {
        return test.hasAdminScope;
      }

      if (testListFilter === "participant") {
        return test.hasParticipantScope;
      }

      return true;
    })
    .sort((leftTest, rightTest) => {
      const priorityDifference =
        adminTestStatusPriority[leftTest.status] - adminTestStatusPriority[rightTest.status];

      if (priorityDifference !== 0) {
        return priorityDifference;
      }

      const rightTime = new Date(
        rightTest.status === "completed"
          ? rightTest.participantHistoryEntry?.completedAt ?? rightTest.startsAt
          : rightTest.startsAt,
      ).getTime();
      const leftTime = new Date(
        leftTest.status === "completed"
          ? leftTest.participantHistoryEntry?.completedAt ?? leftTest.startsAt
          : leftTest.startsAt,
      ).getTime();

      return rightTime - leftTime;
    });
  const activeParticipantTest = participantTests.find((test) => test.id === activeParticipantTestId) ?? null;
  const shuffledParticipantQuestions = activeParticipantTest
    ? createPresentedQuestions(
        activeParticipantTest.questions,
        `${activeParticipantTest.id}:${currentAdminIdentifier || "participant"}`,
      ).map(
        (presentedQuestion) =>
          ({
            displayOptions: presentedQuestion.displayOptions,
            originalOptionIndexes: presentedQuestion.originalOptionIndexes,
            question: presentedQuestion.question,
          }) satisfies ShuffledQuestion,
      )
    : [];
  const activeParticipantQuestion =
    activeParticipantTest && currentParticipantQuestionIndex < shuffledParticipantQuestions.length
      ? shuffledParticipantQuestions[currentParticipantQuestionIndex]
      : null;
  const groupMenuItems: Array<{ label: string; section: AdminWorkspaceSection }> = [
    { label: "Groups", section: "manage-groups" },
  ];
  const activeTopLevelSection = getActiveTopLevelSection();
  function getTopLevelNavigationItems(): Array<{
    count: number;
    label: string;
    section: "apportion" | "poll" | "reports" | "test";
  }> {
    return [
      {
        count: testToggleLiveCount + testToggleUpcomingCount,
        label: "Test",
        section: "test",
      },
      { count: 0, label: "R....", section: "reports" },
      { count: apportionNavigationCount, label: "Apportion", section: "apportion" },
      {
        count: pollToggleLiveCount + pollToggleUpcomingCount,
        label: "Poll",
        section: "poll",
      },
    ];
  }
  const isComingSoonSection = openSection === "reports-coming-soon" || openSection === "analytics-coming-soon";
  const sortedScheduledPolls = [...scheduledPolls].sort((leftPoll, rightPoll) => {
    const priorityDifference =
      adminTestStatusPriority[leftPoll.status] - adminTestStatusPriority[rightPoll.status];

    if (priorityDifference !== 0) {
      return priorityDifference;
    }

    return new Date(rightPoll.startsAt).getTime() - new Date(leftPoll.startsAt).getTime();
  });
  const mergedPollListMap = new Map<string, UnifiedAdminPollListItem>();

  for (const scheduledPoll of sortedScheduledPolls) {
    mergedPollListMap.set(scheduledPoll.id, {
      hasAdminScope: true,
      hasParticipantScope: false,
      id: scheduledPoll.id,
      scheduledPoll,
      startsAt: scheduledPoll.startsAt,
      status: scheduledPoll.status,
      title: scheduledPoll.title,
    });
  }

  for (const participantPoll of participantPolls) {
    const existingItem = mergedPollListMap.get(participantPoll.id);

    mergedPollListMap.set(participantPoll.id, {
      hasAdminScope: existingItem?.hasAdminScope ?? false,
      hasParticipantScope: true,
      id: participantPoll.id,
      participantPoll,
      scheduledPoll: existingItem?.scheduledPoll,
      startsAt: existingItem?.startsAt ?? participantPoll.startsAt,
      status: existingItem?.status ?? participantPoll.status,
      title: existingItem?.title ?? participantPoll.title,
    });
  }

  const filteredMergedPolls = Array.from(mergedPollListMap.values())
    .filter((poll) => {
      if (testListFilter === "admin") {
        return poll.hasAdminScope;
      }

      if (testListFilter === "participant") {
        return poll.hasParticipantScope;
      }

      return true;
    })
    .sort((leftPoll, rightPoll) => {
      const priorityDifference =
        adminTestStatusPriority[leftPoll.status] - adminTestStatusPriority[rightPoll.status];

      if (priorityDifference !== 0) {
        return priorityDifference;
      }

      return new Date(rightPoll.startsAt).getTime() - new Date(leftPoll.startsAt).getTime();
    });
  const groupedPollSeriesMap = new Map<string, UnifiedAdminPollListItem[]>();

  for (const poll of filteredMergedPolls) {
    const resolvedPoll = poll.scheduledPoll ?? poll.participantPoll;
    const seriesKey = resolvedPoll?.seriesId ?? poll.id;
    groupedPollSeriesMap.set(seriesKey, [...(groupedPollSeriesMap.get(seriesKey) ?? []), poll]);
  }

  const unifiedPollSeriesRows = Array.from(groupedPollSeriesMap.entries()).map<UnifiedAdminPollSeriesItem>(([seriesKey, cycles]) => {
    const sortedCycles = [...cycles].sort((left, right) =>
      new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime(),
    );
    const representative = sortedCycles.find((cycle) => cycle.status === "live")
      ?? sortedCycles.find((cycle) => cycle.status === "scheduled")
      ?? sortedCycles[sortedCycles.length - 1];

    return {
      ...representative,
      cycles: sortedCycles,
      hasAdminScope: sortedCycles.some((cycle) => cycle.hasAdminScope),
      hasParticipantScope: sortedCycles.some((cycle) => cycle.hasParticipantScope),
      id: seriesKey,
      overallStartsAt: sortedCycles[0]?.startsAt ?? representative.startsAt,
      pendingCycleCount: sortedCycles.filter((cycle) => cycle.status === "scheduled").length,
    };
  }).sort((left, right) => {
    const priorityDifference = adminTestStatusPriority[left.status] - adminTestStatusPriority[right.status];
    return priorityDifference || new Date(right.overallStartsAt).getTime() - new Date(left.overallStartsAt).getTime();
  });
  const testToggleLiveCount = filteredMergedTests.filter((test) => test.status === "live").length;
  const testToggleUpcomingCount = filteredMergedTests.filter((test) => test.status === "scheduled").length;
  const pollToggleLiveCount = filteredMergedPolls.filter((poll) => poll.status === "live").length;
  const pollToggleUpcomingCount = filteredMergedPolls.filter((poll) => poll.status === "scheduled").length;
  const upcomingMergedTests = filteredMergedTests.filter((test) => test.status !== "completed");
  const completedMergedTests = filteredMergedTests.filter((test) => test.status === "completed");
  const upcomingGames = availableGames.filter((game) => game.status !== "completed");
  const completedGames = availableGames.filter((game) => game.status === "completed");
  const visibleGames = availableGames.filter((game) => {
    if (testListFilter === "admin") {
      return game.isCreator;
    }

    if (testListFilter === "participant") {
      return !game.isCreator || game.creatorRole === "participant";
    }

    return true;
  });
  const assessmentLogRows: AssessmentLogRow[] = [
    ...filteredMergedTests.map((test) => {
      const scheduledTest = test.scheduledTest;
      const participantTest = test.participantTest;
      const participantResult = participantTest?.participantResult;
      const participantHistory = test.participantHistoryEntry;
      const leaderboard = scheduledTest ? leaderboards.find((entry) => entry.testId === scheduledTest.id) : undefined;
      const useParticipantScope = testListFilter === "participant"
        || (testListFilter === "both" && test.hasParticipantScope);
      const hasParticipantResult = useParticipantScope
        && test.status === "completed"
        && participantHistory?.status !== "missed"
        && Boolean(participantResult);
      const duration = `${test.durationMinutes} min`;
      const groupIds = scheduledTest?.participantGroupIds ?? participantTest?.participantGroupIds ?? [];
      const groups = participantTest?.groupNames?.length
        ? participantTest.groupNames.join(", ")
        : groupIds.length
          ? groupIds.map((groupId) => participantGroups.find((group) => group.id === groupId)?.name ?? "Unknown group").join(", ")
          : "None";
      const joinedCount = scheduledTest?.participantSessions?.length ?? participantTest?.joinedCount ?? 0;
      const ownSession = scheduledTest?.participantSessions?.find((session) => participantIdentifiersMatch(session.identifier, currentAdminIdentifier ?? ""));
      const hasJoined = Boolean(ownSession || participantTest?.hasJoined || participantTest?.hasAttempt || participantHistory?.status === "submitted");
      const submitted = Boolean(ownSession?.submittedAt || participantTest?.hasAttempt || participantHistory?.status === "submitted");
      const creatorIdentifier = scheduledTest?.creatorIdentifier ?? participantTest?.creatorIdentifier;
      const canParticipate = test.hasParticipantScope || Boolean(scheduledTest?.resolvedParticipantIdentifiers.some((id) => participantIdentifiersMatch(id, currentAdminIdentifier ?? "")));
      const isInstant = (scheduledTest?.assessmentKind ?? participantTest?.assessmentKind) === "instant";
      const instantStarted = Boolean(scheduledTest?.startedAt ?? participantTest?.startedAt ?? scheduledTest?.countdownStartedAt ?? participantTest?.countdownStartedAt);

      return {
        creatorName: scheduledTest?.creatorDisplayName ?? participantTest?.creatorDisplayName ?? "Creator",
        creatorIdentifier: creatorIdentifier ? formatPhoneNumberForDisplay(creatorIdentifier, { showFullPhoneNumber: true }) : undefined,
        participation: useParticipantScope
          ? <>{test.status === "completed" && !hasJoined ? "Absent" : hasParticipantResult && participantResult ? `Rank: ${participantResult.rank} / ${participantTest?.participantResultCount ?? 1}` : hasJoined ? "Joined" : "Not joined"}{hasParticipantResult && participantResult ? <span className="assessment-log-detail">Marks: {participantResult.marks}</span> : null}</>
          : `${joinedCount} joined / ${scheduledTest?.resolvedParticipantIdentifiers.length ?? participantTest?.sharedCount ?? 0} shared`,
        groups,
        id: `test-${test.id}`,
        isCompleted: test.status === "completed",
        isImmediateUncompleted: isInstant && test.status !== "completed",
        marksOrPoints: hasParticipantResult && participantResult
          ? `${participantResult.marks}`
          : "—",
        participantName: useParticipantScope
          ? participantHistory?.participantName?.trim() || currentAdminIdentifier || "—"
          : "—",
        questionPool: participantTest?.poolName ?? pools.find((pool) => pool.id === test.poolId)?.name ?? "Unknown pool",
        rank: hasParticipantResult && participantResult
          ? `${participantResult.rank} / ${participantTest?.participantResultCount ?? 1}`
          : !useParticipantScope && test.status === "completed"
            ? `${leaderboard?.submittedCount ?? 0} appeared`
            : "—",
        scheduled: formatShortDateTime(test.startsAt),
        sortTime: test.status === "completed"
          ? new Date(test.startsAt).getTime() + (test.durationMinutes * 60_000)
          : new Date(test.startsAt).getTime(),
        status: participantTest?.isLocked && !participantTest.isCreator
          ? <button className="button-secondary small-button" type="button" onClick={() => handleOpenLockedPayment(groupIds, test.startsAt)}>🔒 Locked</button>
          : test.status === "scheduled"
          ? isInstant
            ? <a className="button-secondary small-button" href={`/user/test/${encodeURIComponent(test.id)}`} rel="noreferrer" target="_blank">{instantStarted ? "Live" : "Accept"}</a>
            : useParticipantScope
            ? <span className="status-chip warning">Upcoming</span>
            : scheduledTest
              ? <button className="button-secondary small-button" type="button" onClick={() => scheduledTest.participantIds.length ? handleStartEditingSelfTest(scheduledTest) : handleStartEditingScheduledTest(scheduledTest)}>Upcoming</button>
              : <span className="status-chip warning">Upcoming</span>
          : test.status === "live"
            ? submitted
              ? <span className="status-chip success">Submitted</span>
              : isInstant && !instantStarted
                ? <a className="button-secondary small-button" href={`/user/test/${encodeURIComponent(test.id)}`} rel="noreferrer" target="_blank">Accept</a>
                : useParticipantScope || canParticipate || isInstant
                ? <a className="button-secondary small-button" href={`/user/test/${encodeURIComponent(test.id)}`} rel="noreferrer" target="_blank">Live</a>
                : <span className="status-chip success">Live</span>
            : <a className="button-secondary small-button" href={`/test-results/${encodeURIComponent(test.id)}`} rel="noreferrer" target="_blank">Results</a>,
        test: test.title,
        testType: isInstant ? ("Instant" as const) : null,
        time: hasParticipantResult && participantResult
          ? `${formatElapsedTime(participantResult.elapsedMs)} / ${duration}`
          : duration,
        onSelect: test.status === "scheduled" && !isInstant && scheduledTest
          ? () => scheduledTest.participantIds.length ? handleStartEditingSelfTest(scheduledTest) : handleStartEditingScheduledTest(scheduledTest)
          : undefined,
      };
    }),
    ...visibleGames.map((game) => {
      const participant = currentAdminIdentifier
        ? game.participants.find((entry) => participantIdentifiersMatch(entry.identifier, currentAdminIdentifier))
        : undefined;
      const ownResult = currentAdminIdentifier
        ? game.leaderboard.find((entry) => participantIdentifiersMatch(entry.participantIdentifier, currentAdminIdentifier))
        : undefined;
      const useParticipantScope = testListFilter === "participant"
        || (testListFilter === "both" && (!game.isCreator || game.creatorRole === "participant"));
      const duration = formatElapsedTime(20 * game.questionDurationMs);

      return {
        creatorName: game.creatorDisplayName ?? participants.find((entry) => participantIdentifiersMatch(entry.identifier, game.creatorIdentifier))?.label ?? "Creator",
        creatorIdentifier: formatPhoneNumberForDisplay(game.creatorIdentifier, { showFullPhoneNumber: true }),
        participation: useParticipantScope
          ? <>{game.status === "completed" && !participant?.accepted ? "Absent"
            : ownResult && game.status === "completed" ? `Rank: ${ownResult.rank} / ${game.leaderboard.length}` : participant?.accepted ? "Joined" : "Not joined"}{ownResult && game.status === "completed" ? <span className="assessment-log-detail">Points: {ownResult.points}</span> : null}</>
          : `${game.acceptedCount} joined / ${game.participantCount} shared`,
        groups: game.groupName,
        id: `game-${game.id}`,
        isCompleted: game.status === "completed",
        isImmediateUncompleted: game.status !== "completed",
        marksOrPoints: useParticipantScope && game.status === "completed" && ownResult ? `${ownResult.points}` : "—",
        participantName: useParticipantScope ? participant?.label?.trim() || currentAdminIdentifier || "—" : "—",
        questionPool: game.poolName,
        rank: useParticipantScope && game.status === "completed" && ownResult
          ? `${ownResult.rank} / ${game.leaderboard.length}`
          : !useParticipantScope && game.status === "completed"
            ? `${game.leaderboard.length} appeared`
            : "—",
        scheduled: formatShortDateTime(game.startedAt ?? game.createdAt),
        sortTime: game.status === "completed"
          ? new Date(game.completedAt ?? game.startedAt ?? game.createdAt).getTime()
          : new Date(game.startedAt ?? game.createdAt).getTime(),
        status: game.status === "upcoming"
          ? useParticipantScope
            ? participant?.accepted
              ? <a className="button-secondary small-button" href={`/user/game/${encodeURIComponent(game.id)}`} rel="noreferrer" target="_blank">Accept</a>
              : <button className="button-secondary small-button" type="button" onClick={() => handleAcceptGame(game.id)}>Accept</button>
            : <a className="button-secondary small-button" href={`/user/game/${encodeURIComponent(game.id)}`} rel="noreferrer" target="_blank">Accept</a>
          : game.status === "completed"
            ? <a className="button-secondary small-button" href={`/user/game/${encodeURIComponent(game.id)}`} rel="noreferrer" target="_blank">Results</a>
            : useParticipantScope && participant?.submitted
              ? <span className="status-chip success">Submitted</span>
              : <a className="button-secondary small-button" href={`/user/game/${encodeURIComponent(game.id)}`} rel="noreferrer" target="_blank">Live</a>,
        test: game.title,
        testType: "Rapid" as const,
        time: duration,
      };
    }),
  ];
  const upcomingMergedPolls = filteredMergedPolls.filter((poll) => poll.status !== "completed");
  const completedMergedPolls = filteredMergedPolls.filter((poll) => poll.status === "completed");
  const apportionNavigationCount = Array.from(
    new Map(
      [...ownerApportionAppointments, ...requesterApportionAppointments].map((appointment) => [appointment.id, appointment]),
    ).values(),
  ).filter((appointment) =>
    appointment.currentStatus === "pending"
    || appointment.currentStatus === "present-in-person"
    || appointment.currentStatus === "delayed"
    || appointment.currentStatus === "pushed-back",
  ).length;
  const brandingPreview = normalizeBrandingInput({
    address: brandingAddress,
    advanceBookingWeeks: 4,
    appointmentLocations: [
      {
        address: brandingAddress,
        dailyHours: businessDailyHours,
        id: "location-1",
        name: businessLocationName,
        workingDays: businessWorkingDays,
        workingHours: businessWorkingHours,
        workingHoursSecondWindow: businessWorkingHoursSecondWindow,
      },
      ...(businessSecondLocation.enabled ? [{
        address: businessSecondLocation.address,
        dailyHours: businessSecondLocation.dailyHours,
        id: "location-2",
        name: businessSecondLocation.name,
        workingDays: businessSecondLocation.workingDays,
        workingHours: businessSecondLocation.workingHours,
        workingHoursSecondWindow: businessSecondLocation.workingHoursSecondWindow,
      }] : []),
    ],
    appointmentNotesPrompt: businessAppointmentNotesPrompt,
    appointmentShareCode: businessAppointmentShareCode ?? workspaceBranding?.appointmentShareCode ?? null,
    appointmentsPerSlot: Number.parseInt(businessAppointmentsPerSlot, 10),
    breakHours: "",
    imageDataUrl: brandingImageDataUrl,
    instituteName: brandingInstituteName,
    justAddToList: businessBookingBehaviorMode === "queue",
    profileImageDataUrl: brandingProfileImageDataUrl,
    promotionalImageDataUrls: brandingPromotionalImageDataUrls,
    recurringBookingLimit: null,
    recurringBookingsEnabled: false,
    showRemainingBookings: businessBookingBehaviorMode === "standard",
    slotDurationMinutes: Number.parseInt(businessSlotDurationMinutes, 10),
    workingHoursSecondWindow: businessWorkingHoursSecondWindow,
    workingDays: businessWorkingDays,
    workingHours: businessWorkingHours,
  });
  const selectedBusinessDayKeys = parseBusinessDays(businessWorkingDays);
  const hasPersonalBusinessConfigured = Boolean(
    workspaceBranding?.instituteName?.trim()
    && workspaceBranding?.appointmentLocations?.some((location) => location.address.trim()),
  );
  const activeAppointmentShareCode = businessAppointmentShareCode ?? workspaceBranding?.appointmentShareCode ?? null;
  const businessAppointmentUrl = activeAppointmentShareCode
    ? getApportionAccessUrl(activeAppointmentShareCode)
    : "";
  const showHeaderBusinessActions = Boolean(businessAppointmentUrl && hasPersonalBusinessConfigured && !adminDelegated);
  const businessLinkActions = showHeaderBusinessActions ? (
        <div className="apportion-link-actions" aria-label="Business booking link actions">
          <button
            aria-label={copiedLinkKey === "business-panel" ? "Booking link copied" : "Copy booking link"}
            className="button-secondary small-button icon-button"
            title="Copy booking link"
            type="button"
            onClick={() => void handleCopyLink("business-panel", businessAppointmentUrl)}
          >
            {copiedLinkKey === "business-panel" ? <Check aria-hidden="true" className="apportion-action-icon" /> : <Copy aria-hidden="true" className="apportion-action-icon" />}
          </button>
          <a
            aria-label="Open booking page"
            className="button-secondary small-button icon-button"
            href={businessAppointmentUrl}
            rel="noreferrer"
            target="_blank"
            title="Open booking page"
          >
            <ExternalLink aria-hidden="true" className="apportion-action-icon" />
          </a>
          {businessAppointmentQrCode ? (
            <a
              aria-label="Download QR code"
              className="button-secondary small-button icon-button"
              download="trapit-apportion-qr.png"
              href={businessAppointmentQrCode}
              title="Download QR code"
            >
              <QrCode aria-hidden="true" className="apportion-action-icon" />
            </a>
          ) : <button aria-label="QR code unavailable" className="button-secondary small-button icon-button" disabled title={businessQrError || "Generating QR code..."} type="button"><QrCode aria-hidden="true" className="apportion-action-icon" /></button>}
        </div>
      ) : null;
  const businessDetailsPanel = (
    <div className="business-details-panel">
      <div className="business-details-form">
      <section className="business-form-section">
        <h3>{ownerDelegated ? "Name & Address" : "Address & Operating Hours"}</h3>
      <div className="field business-field-card">
        <label htmlFor="branding-institute-name">Business name</label>
        <input
          id="branding-institute-name"
          placeholder="Enter business name"
          value={brandingInstituteName}
          onChange={(event) => {
            markBrandingDraftDirty();
            setBrandingInstituteName(event.target.value);
          }}
        />
      </div>
      <div className="field business-field-card">
        <div className="business-location-card-head">
          <span className="field-label">Address 1</span>
          {workspaceBranding?.appointmentLocations?.[0] ? <button aria-label="Remove Address 1" className="button-secondary icon-button business-location-remove" disabled={isSavingBusiness} title="Remove Address 1" type="button" onClick={() => void handleRemoveBusinessAddress(workspaceBranding.appointmentLocations![0].id)}><X aria-hidden="true" size={18} /></button> : null}
        </div>
        <label htmlFor="branding-address">Address</label>
        <textarea
          id="branding-address"
          placeholder="Enter business address"
          rows={3}
          value={brandingAddress}
          onChange={(event) => {
            markBrandingDraftDirty();
            setBrandingAddress(event.target.value);
          }}
        />
        <label htmlFor="branding-location-link">Location link</label>
        <input
          id="branding-location-link"
          placeholder="https://maps.google.com/..."
          type="url"
          value={brandingLocationLink}
          onChange={(event) => {
            markBrandingDraftDirty();
            setBrandingLocationLink(event.target.value);
          }}
        />
        {!ownerDelegated ? <><span className="field-label">Operating hours by day</span>
        <BusinessWeeklyHoursEditor
          blockedWeeklyIntervals={personalConsultationLocationIds.includes("location-1") && personalConsultationLocationIds.includes("location-2") && businessSecondLocation.enabled
            ? getApportionWeeklyIntervals({ dailyHours: businessSecondLocation.dailyHours })
            : []}
          dailyHours={businessDailyHours}
          label="Address 1"
          onDayToggle={(weekday) => handleToggleBusinessDay(BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[weekday])}
          onHoursChange={handlePrimaryDailyHoursChange}
          workingDays={businessWorkingDays}
        /></> : null}
      </div>
      {businessSecondLocation.enabled ? (
        <div className="field business-field-card">
          <div className="business-location-card-head">
            <span className="field-label">Address 2</span>
            <button
              aria-label="Remove Address 2"
              className="button-secondary icon-button business-location-remove"
              title="Remove Address 2"
              type="button"
              disabled={isSavingBusiness}
              onClick={() => void handleRemoveBusinessAddress(workspaceBranding?.appointmentLocations?.[1]?.id ?? "location-2")}
            >
              <X aria-hidden="true" size={18} />
            </button>
          </div>
          <label htmlFor="business-location-two-address">Address</label>
          <textarea
            id="business-location-two-address"
            placeholder="Enter business address"
            rows={3}
            value={businessSecondLocation.address}
            onChange={(event) => {
              markBrandingDraftDirty();
              setBusinessSecondLocation((current) => ({ ...current, address: event.target.value }));
            }}
          />
          <label htmlFor="business-location-two-link">Location link</label>
          <input
            id="business-location-two-link"
            placeholder="https://maps.google.com/..."
            type="url"
            value={businessSecondLocation.locationLink}
            onChange={(event) => {
              markBrandingDraftDirty();
              setBusinessSecondLocation((current) => ({ ...current, locationLink: event.target.value }));
            }}
          />
          {!ownerDelegated ? <><span className="field-label">Operating hours by day</span>
          <BusinessWeeklyHoursEditor
            blockedWeeklyIntervals={personalConsultationLocationIds.includes("location-1") && personalConsultationLocationIds.includes("location-2")
              ? getApportionWeeklyIntervals({ dailyHours: businessDailyHours })
              : []}
            dailyHours={businessSecondLocation.dailyHours}
            label="Address 2"
            onDayToggle={(weekday) => handleToggleSecondLocationDay(BUSINESS_WEEKDAY_KEYS_BY_JS_DAY[weekday])}
            onHoursChange={handleSecondLocationDailyHoursChange}
            workingDays={businessSecondLocation.workingDays}
          /></> : null}
        </div>
      ) : (
        <div className="field business-field-card">
          <span className="field-label">Address 2</span>
          <button
            className="button-secondary"
            disabled={personalAddressLimit < 2}
            type="button"
            onClick={() => {
              markBrandingDraftDirty();
              setBusinessSecondLocation((current) => ({ ...current, enabled: true }));
            }}
          >
            Add Address 2
          </button>
        </div>
      )}
      </section>
      </div>
    </div>
  );
  const businessConfigurationPanel = (
      <section className="business-form-section">
        <h3>Bookings Configuration</h3>
      <div className="field business-field-card">
        <span className="field-label">Slot configuration</span>
        <span className="field-label">Appointments per slot</span>
        <div aria-label="Appointments per slot" className="business-choice-row" role="group">
          {[1, 2, 3, 4, 5, 6].map((count) => (
            <button aria-pressed={businessAppointmentsPerSlot === String(count)} className="business-choice-button" key={count} type="button" onClick={() => {
              markBrandingDraftDirty();
              setBusinessAppointmentsPerSlot(String(count));
            }}>{count}</button>
          ))}
        </div>
        <span className="field-label">Slot duration</span>
        <div aria-label="Slot duration" className="business-choice-row business-duration-choices" role="group">
          {[
            { label: "5 min", value: "5" },
            { label: "10 min", value: "10" },
            { label: "15 min", value: "15" },
            { label: "1 hr", value: "60" },
            { label: "4 hr", value: "240" },
            { label: "All Day", value: "1440" },
          ].map((option) => (
            <button aria-pressed={businessSlotDurationMinutes === option.value} className="business-choice-button" key={option.value} type="button" onClick={() => {
              markBrandingDraftDirty();
              setBusinessSlotDurationMinutes(option.value);
            }}>{option.label}</button>
          ))}
        </div>
        {!["5", "10", "15", "60", "240", "1440"].includes(businessSlotDurationMinutes) ? <span className="muted-text">Current: {businessSlotDurationMinutes} min</span> : null}
        <label htmlFor="business-notes-prompt">Notes explanation text</label>
        <input
          id="business-notes-prompt"
          placeholder={DEFAULT_APPOINTMENT_NOTES_PROMPT}
          value={businessAppointmentNotesPrompt}
          onChange={(event) => {
            markBrandingDraftDirty();
            setBusinessAppointmentNotesPrompt(event.target.value);
          }}
        />
        <span className="field-label business-booking-type-heading">Booking type</span>
        <div className="business-choice-row business-mode-choices" role="group" aria-label="Booking type">
          {[{ label: "Slot Based", value: "standard" }, { label: "Queue Based", value: "queue" }].map((mode) => <button aria-pressed={businessBookingBehaviorMode === mode.value} className="business-choice-button" key={mode.value} type="button" onClick={() => { markBrandingDraftDirty(); setBusinessBookingBehaviorMode(mode.value as "standard" | "queue"); }}>{mode.label}</button>)}
        </div>
      </div>
      </section>
  );
  const businessBrandingPanel = (
      <section className="business-form-section">
        <h3>Branding</h3>
      <div className="field business-field-card">
        <span className="field-label">Logo or business image</span>
        <div className="business-logo-row">
          <div
            className={`business-logo-dropzone${isBrandingDragActive ? " is-dragging" : ""}`}
            role="button"
            tabIndex={0}
            onClick={() => brandingFileInputRef.current?.click()}
            onDragEnter={(event) => {
              event.preventDefault();
              setIsBrandingDragActive(true);
            }}
            onDragLeave={() => setIsBrandingDragActive(false)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={handleBrandingDrop}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                brandingFileInputRef.current?.click();
              }
            }}
          >
            <span aria-hidden="true" className="business-upload-icon">Up</span>
            <strong>Drag & Drop your logo</strong>
            <span>or Browse</span>
          </div>
          <input
            accept="image/*"
            className="sr-only"
            id="branding-image"
            ref={brandingFileInputRef}
            type="file"
            onChange={(event) => void handleBrandingFileSelection(event.target.files?.[0] ?? null)}
          />
          <div className="business-logo-preview is-circular" aria-label="Logo preview">
            {brandingPreview?.imageDataUrl ? (
              <img alt="Branding preview" src={brandingPreview.imageDataUrl} />
            ) : (
              <span>Logo</span>
            )}
          </div>
        </div>
      </div>
      <div className="field business-field-card">
        <span className="field-label">Profile image</span>
        <div className="business-logo-row">
          <button className="button-secondary" type="button" onClick={() => brandingProfileFileInputRef.current?.click()}>
            Upload profile image
          </button>
          <input
            accept="image/*"
            className="sr-only"
            id="branding-profile-image"
            ref={brandingProfileFileInputRef}
            type="file"
            onChange={(event) => void handleBrandingProfileFileSelection(event.target.files?.[0] ?? null)}
          />
          <div className="business-logo-preview is-circular" aria-label="Profile preview">
            {brandingPreview?.profileImageDataUrl ? (
              <img alt="Profile preview" src={brandingPreview.profileImageDataUrl} />
            ) : (
              <span>Profile</span>
            )}
          </div>
        </div>
      </div>
      <div className="field business-field-card">
        <span className="field-label">Promotional images ({brandingPromotionalImageDataUrls.length}/4)</span>
        <label className="button-secondary promotional-image-upload" htmlFor="branding-promotional-images">
          Upload promotional images
        </label>
        <input
          accept="image/*"
          className="sr-only"
          disabled={brandingPromotionalImageDataUrls.length >= MAX_PROMOTIONAL_IMAGES}
          id="branding-promotional-images"
          multiple
          type="file"
          onChange={(event) => {
            void handlePromotionalImageSelection(event.target.files);
            event.target.value = "";
          }}
        />
        {brandingPromotionalImageDataUrls.length ? (
          <div className="promotional-image-grid">
            {brandingPromotionalImageDataUrls.map((imageDataUrl, index) => (
              <div className="promotional-image-preview" key={`${imageDataUrl.slice(0, 32)}-${index}`}>
                <img alt={`Promotional preview ${index + 1}`} src={imageDataUrl} />
                <div className="promotional-image-actions">
                  <button
                    aria-label={`Move promotional image ${index + 1} left`}
                    className="button-secondary small-button icon-button"
                    disabled={index === 0}
                    title="Move left"
                    type="button"
                    onClick={() => {
                      markBrandingDraftDirty();
                      setBrandingPromotionalImageDataUrls((current) => {
                        const next = [...current];
                        [next[index - 1], next[index]] = [next[index], next[index - 1]];
                        return next;
                      });
                    }}
                  >
                    <ArrowLeft aria-hidden="true" size={16} />
                  </button>
                  <button
                    aria-label={`Move promotional image ${index + 1} right`}
                    className="button-secondary small-button icon-button"
                    disabled={index === brandingPromotionalImageDataUrls.length - 1}
                    title="Move right"
                    type="button"
                    onClick={() => {
                      markBrandingDraftDirty();
                      setBrandingPromotionalImageDataUrls((current) => {
                        const next = [...current];
                        [next[index], next[index + 1]] = [next[index + 1], next[index]];
                        return next;
                      });
                    }}
                  >
                    <ArrowRight aria-hidden="true" size={16} />
                  </button>
                  <button
                    aria-label={`Remove promotional image ${index + 1}`}
                    className="button-secondary small-button icon-button"
                    title="Remove image"
                    type="button"
                    onClick={() => {
                      markBrandingDraftDirty();
                      setBrandingPromotionalImageDataUrls((current) => current.filter((_, imageIndex) => imageIndex !== index));
                    }}
                  >
                    <X aria-hidden="true" size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      </section>
  );
  const businessPanelFooter = (
      <footer className="business-form-footer">
        {brandingFeedback ? <p className="muted-text">{brandingFeedback}</p> : null}
        {isBrandingDraftDirty ? <p className="muted-text">Changes apply to new bookings and reschedules. Existing appointments remain unchanged</p> : null}
        <button aria-busy={isSavingBusiness} className="button" disabled={isMutating || isSavingBusiness} type="button" onClick={() => void handleSaveBranding()}>
          {isSavingBusiness ? <><LoaderCircle aria-hidden="true" className="apportion-spinner" size={18} /> Processing...</> : "Save Business"}
        </button>
        <button
          className="button-secondary"
          disabled={isMutating || isSavingBusiness}
          type="button"
          onClick={() => void handleClearBranding()}
        >
          Clear form
        </button>
      </footer>
  );
  const combinedApportionAppointments = [...ownerApportionAppointments, ...requesterApportionAppointments]
    .reduce<Array<ApportionAppointment & { queuePosition: number | null; scope: "owner" | "requester"; serialLabel: string }>>((entries, appointment) => {
      if (entries.some((entry) => entry.id === appointment.id)) {
        return entries;
      }

      const scope = participantIdentifiersMatch(appointment.ownerIdentifier, currentAdminIdentifier ?? "")
        || Boolean(appointment.assignedStaffIdentifier && participantIdentifiersMatch(appointment.assignedStaffIdentifier, currentAdminIdentifier ?? ""))
        || appointment.canManage === true
        || !participantIdentifiersMatch(appointment.requesterIdentifier, currentAdminIdentifier ?? "")
        ? "owner"
        : "requester";
      const queuePosition = isActiveApportionStatus(appointment.currentStatus)
        ? appointment.queueOrder
        : null;

      entries.push({
        ...appointment,
        queuePosition,
        scope,
        serialLabel: queuePosition ? String(queuePosition) : "-",
      });
      return entries;
    }, [])
    .sort((left, right) => {
      const leftActive = isActiveApportionStatus(left.currentStatus);
      const rightActive = isActiveApportionStatus(right.currentStatus);

      if (leftActive !== rightActive) {
        return leftActive ? -1 : 1;
      }

      return new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime();
    });
  const upcomingApportionAppointments = combinedApportionAppointments.filter((appointment) => isActiveApportionStatus(appointment.currentStatus));
  const completedApportionAppointments = combinedApportionAppointments
    .filter((appointment) => !isActiveApportionStatus(appointment.currentStatus))
    .sort((left, right) => new Date(right.startsAt).getTime() - new Date(left.startsAt).getTime());
  const reschedulingApportionAppointment = combinedApportionAppointments.find((appointment) => appointment.id === rescheduleAppointmentId) ?? null;
  const reschedulingOwnerIdentifier = reschedulingApportionAppointment
    ? normalizeApportionIdentifier(reschedulingApportionAppointment.ownerIdentifier)
    : "";
  const reschedulingOwnerHours = reschedulingApportionAppointment
    ? appointmentOperatingHoursById[reschedulingApportionAppointment.id] ?? ownerOperatingHoursByIdentifier[reschedulingOwnerIdentifier] ?? null
    : null;
  const reschedulingLocationHours = reschedulingApportionAppointment
    ? reschedulingOwnerHours?.locations?.[reschedulingApportionAppointment.locationId]
    : null;
  const reschedulingEffectiveHours = reschedulingOwnerHours && reschedulingLocationHours
    ? { ...reschedulingOwnerHours, ...reschedulingLocationHours }
    : reschedulingOwnerHours;
  const reschedulingSlotOptions = reschedulingEffectiveHours && rescheduleDateInput
    ? buildRescheduleSlotOptions({ dateInput: rescheduleDateInput, ownerHours: reschedulingEffectiveHours })
    : [];
  const filteredManagedUsers = categoryManagement?.managedUsers.filter((user) => {
    const query = categorySearchQuery.trim().toLowerCase();
    const normalizedQueryCandidates = Array.from(getParticipantIdentifierCandidates(query));

    if (!query) {
      return false;
    }

    const haystack = [user.identifier, user.displayName ?? "", user.userSub ?? ""]
      .join(" ")
      .toLowerCase();

    return haystack.includes(query) || normalizedQueryCandidates.some((candidate) => haystack.includes(candidate));
  }) ?? [];
  const pendingCategoryRequests = categoryManagement?.requests.filter((request) => request.status === "pending") ?? [];
  const userPendingCategoryRequest = categorySnapshot?.requests.find((request) => request.status === "pending") ?? null;
  const latestResolvedCategoryRequest = categorySnapshot?.requests.find((request) => request.status !== "pending") ?? null;
  const selectedManagedUser = categoryManagement?.managedUsers.find((user) => user.identifier === categoryAssignmentIdentifier) ?? null;
  const nextUpgradeableCategory = currentUserCategory
    ? findNextNormalUserCategory(currentUserCategory, (candidate) => candidate !== currentUserCategory)
    : null;
  const suggestedUpgradeCategory = upgradePrompt?.targetCategory ?? nextUpgradeableCategory;
  const suggestedUpgradePlans = currentUserCategory && categorySnapshot
    ? categorySnapshot.availableCategories.filter(
        (plan) => orderedNormalUserCategories.indexOf(plan.category) > orderedNormalUserCategories.indexOf(currentUserCategory),
      )
    : [];
  const membershipUpgradePlans = currentUserCategory && categorySnapshot
    ? [
        {
          category: currentUserCategory,
          definition: normalUserCategoryDefinitions[currentUserCategory],
          label: categorySnapshot.currentCategoryLabel,
        },
        ...suggestedUpgradePlans,
      ]
    : [];
  const totalManagedUsers = categoryManagement?.managedUsers.length ?? 0;
  const userPlanDistribution = orderedNormalUserCategories.map((category) => {
    const count = categoryManagement?.managedUsers.filter((user) => user.currentCategory === category).length ?? 0;

    return {
      category,
      count,
      label: normalUserCategoryDefinitions[category].label,
      share: formatCountShare(count, totalManagedUsers),
    };
  });
  const latestResolvedCategoryMessage = latestResolvedCategoryRequest
    ? latestResolvedCategoryRequest.status === "accepted"
      ? `Your upgrade request for ${normalUserCategoryDefinitions[latestResolvedCategoryRequest.requestedCategory].label} was approved${latestResolvedCategoryRequest.approvedDurationMonths ? ` for ${latestResolvedCategoryRequest.approvedDurationMonths === 12 ? "1 year" : "3 months"}` : ""}.`
      : `Your upgrade request for ${normalUserCategoryDefinitions[latestResolvedCategoryRequest.requestedCategory].label} was rejected.`
    : null;

  useEffect(() => {
    const visibleQuestionIds = new Set(
      selectedQuestionBankPoolId
        ? questions
            .filter(
              (question) => question.poolIds.includes(selectedQuestionBankPoolId) && question.canManage,
            )
            .map((question) => question.id)
        : [],
    );

    setSelectedQuestionIds((currentIds) => {
      const nextIds = currentIds.filter((questionId) => visibleQuestionIds.has(questionId));

      return nextIds.length === currentIds.length ? currentIds : nextIds;
    });
  }, [questions, selectedQuestionBankPoolId]);

  useEffect(() => {
    const availablePollQuestionIds = new Set(pollQuestions.map((question) => question.id));

    setPollScheduleQuestionIds((currentIds) =>
      currentIds.filter((questionId) => availablePollQuestionIds.has(questionId)),
    );
    setSelectedPollQuestionIds((currentIds) =>
      currentIds.filter((questionId) => availablePollQuestionIds.has(questionId)),
    );
    setEditingPollQuestionId((currentId) =>
      currentId && availablePollQuestionIds.has(currentId) ? currentId : null,
    );
    setEditingPollQuestionDraft((currentDraft) =>
      editingPollQuestionId && availablePollQuestionIds.has(editingPollQuestionId) ? currentDraft : null,
    );
  }, [pollQuestions]);

  useEffect(() => {
    const availableGroupIds = new Set(participantGroups.map((group) => group.id));

    setPollScheduleGroupIds((currentIds) =>
      currentIds.filter((groupId) => availableGroupIds.has(groupId)),
    );
  }, [participantGroups]);

  useEffect(() => {
    if (!isSuperAdmin) {
      return;
    }

    if (!categoryManagement?.managedUsers.length) {
      setCategoryAssignmentIdentifier("");
      return;
    }

    if (
      categoryAssignmentIdentifier
      && !categoryManagement.managedUsers.some((user) => user.identifier === categoryAssignmentIdentifier)
    ) {
      setCategoryAssignmentIdentifier("");
    }
  }, [categoryAssignmentIdentifier, categoryManagement?.managedUsers, isSuperAdmin]);

  function handleResolveGroupRequest(requestId: string, decision: "accept" | "reject") {
    void mutateWorkspace(async () => {
      const payload = await readJson<ParticipantsResponse>(
        await fetch("/api/admin/participants", {
          body: JSON.stringify({
            decision,
            mode: "resolve-request",
            requestId,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setParticipants(payload.participants);
      setParticipantGroups(payload.participantGroups);
      setGroupJoinRequests(payload.groupJoinRequests);
      setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
      setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
      setGroupFeedback(
        decision === "accept" ? "Request accepted and participant added to the group." : "Request rejected.",
      );
    }).catch((error) => {
      handleWorkspaceActionError(error, "Unable to update the request.", setGroupFeedback);
    });
  }

  async function ensureRazorpayCheckoutLoaded() {
    if (typeof window === "undefined") {
      throw new Error("Razorpay Checkout is unavailable.");
    }
    const win = window as typeof window & {
      Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
    };
    if (!win.Razorpay) {
      for (const host of ["https://api.razorpay.com", "https://cdn.razorpay.com", "https://checkout.razorpay.com"]) {
        if (!document.querySelector(`link[rel="preconnect"][href="${host}"]`)) {
          const preconnect = document.createElement("link");
          preconnect.rel = "preconnect";
          preconnect.href = host;
          document.head.appendChild(preconnect);
        }
      }
      await new Promise<void>((resolve, reject) => {
        const existingScript = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
        if (existingScript) {
          existingScript.addEventListener("load", () => resolve(), { once: true });
          existingScript.addEventListener("error", () => reject(new Error("Unable to load Razorpay Checkout.")), { once: true });
          return;
        }
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;
        script.referrerPolicy = "origin";
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Unable to load Razorpay Checkout."));
        document.body.appendChild(script);
      });
    }
    if (!win.Razorpay) {
      throw new Error("Razorpay Checkout is unavailable.");
    }
    return win.Razorpay;
  }

  function normalizeRazorpayContactPhone(identifier: string | null | undefined) {
    const digits = (identifier ?? "").replace(/\D/g, "");
    if (digits.length >= 10) {
      return `+91${digits.slice(-10)}`;
    }
    return undefined;
  }

  async function handleRequestCategoryUpgrade(requestedCategory: NormalUserCategory) {
    if (isProcessingRazorpayUpgrade) return;
    setIsProcessingRazorpayUpgrade(true);
    setCategoryFeedback(null);
    try {
      const orderPayload = await readJson<{
        amount: number;
        currency: string;
        keyId: string;
        orderId: string;
        requestedCategory: NormalUserCategory;
      }>(
        await fetch("/api/user/category", {
          body: JSON.stringify({
            action: "create-razorpay-order",
            requestedCategory,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      if (typeof window !== "undefined") {
        const RazorpayConstructor = await ensureRazorpayCheckoutLoaded();
        const normalizedContact = normalizeRazorpayContactPhone(currentAdminIdentifier);
        const wasUpgradeModalOpen = isUpgradePanelOpen;
        setIsUpgradePanelOpen(false);

        const rzp = new RazorpayConstructor({
          amount: orderPayload.amount,
          config: {
            display: {
              preferences: {
                show_default_blocks: true,
              },
            },
          },
          currency: orderPayload.currency,
          description: requestedCategory === "trapit-pro-max" ? "TRAPit Pro Max (1 Month)" : "TRAPit Pro (1 Month)",
          handler: async (response: {
            razorpay_order_id?: string;
            razorpay_payment_id?: string;
            razorpay_signature?: string;
          }) => {
            try {
              const verifiedSnapshot = await readJson<UserCategorySnapshotResponse>(
                await fetch("/api/user/category", {
                  body: JSON.stringify({
                    action: "verify-razorpay-payment",
                    razorpayOrderId: response.razorpay_order_id,
                    razorpayPaymentId: response.razorpay_payment_id,
                    razorpaySignature: response.razorpay_signature,
                    requestedCategory,
                  }),
                  headers: {
                    "Content-Type": "application/json",
                  },
                  method: "POST",
                }),
              );
              setCategorySnapshot(verifiedSnapshot);
              setCategoryFeedback("Payment successful! Your membership has been upgraded.");
              setIsUpgradePanelOpen(false);
              await loadWorkspace();
              window.location.reload();
            } catch (verifyError) {
              if (wasUpgradeModalOpen) setIsUpgradePanelOpen(true);
              setCategoryFeedback(
                verifyError instanceof Error ? verifyError.message : "Payment verification failed.",
              );
            }
          },
          image: `${window.location.origin}/trapit-logo.jpeg`,
          key: orderPayload.keyId,
          method: {
            card: true,
            netbanking: true,
            upi: true,
            wallet: true,
          },
          modal: {
            ondismiss: () => {
              if (wasUpgradeModalOpen) setIsUpgradePanelOpen(true);
            },
          },
          name: "TRAPit.in",
          order_id: orderPayload.orderId,
          prefill: {
            ...(normalizedContact ? { contact: normalizedContact } : {}),
          },
        });
        rzp.open();
      }
    } catch (error) {
      setCategoryFeedback(error instanceof Error ? error.message : "Unable to start Razorpay payment.");
    } finally {
      setIsProcessingRazorpayUpgrade(false);
    }
  }

  function handleOpenLockedPayment(groupIds: string[], startsAt: string) {
    const startDate = new Date(startsAt);
    const monthKey = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, "0")}`;

    for (const groupId of groupIds) {
      const group = participantGroups.find((entry) => entry.id === groupId);
      const record = joinedGroupMemberships.find((entry) => entry.groupId === groupId && entry.status === "member");

      if (!group || !record || !group.paymentTrackingEnabled || (group.monthlyPaymentAmountInr ?? 0) <= 0) {
        continue;
      }

      const pendingMonths = getPendingMonthsUpToTarget(record, group.createdAt, monthKey);
      openGroupPayCommitPrompt(record, monthKey, Math.max(1, pendingMonths.length) * (group.monthlyPaymentAmountInr ?? 0));
      return;
    }
  }

  function openGroupPayCommitPrompt(record: GroupMembershipRecord, monthKey: string, amountInr: number) {
    const group = participantGroups.find((entry) => entry.id === record.groupId);

    setGroupPayCommitPrompt({
      accepted: false,
      amountInr,
      groupName: group?.name ?? record.groupName,
      monthKey,
      record,
      text: group?.paymentCommitment?.trim() || GROUP_PAYMENT_DEFAULT_COMMITMENT,
    });
  }

  async function handlePayGroupMonthlyFee(record: GroupMembershipRecord, monthKey: string) {
    const paymentSlotKey = `${record.id}:${monthKey}`;
    if (isProcessingGroupPaymentKey) return;
    setIsProcessingGroupPaymentKey(paymentSlotKey);
    setGroupFeedback(null);
    try {
      const orderPayload = await readJson<{
        amount: number;
        amountInr: number;
        autopayMonths?: number;
        autopaySubscriptionId?: string | null;
        currency: string;
        groupId: string;
        groupName: string;
        keyId: string;
        monthKey: string;
        monthKeys?: string[];
        orderId: string;
      }>(
        await fetch("/api/admin/participants", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            commitmentAccepted: true,
            groupId: record.groupId,
            membershipId: record.id,
            mode: "create-group-payment-order",
            monthKey,
          }),
        }),
      );

      if (typeof window !== "undefined") {
        const RazorpayConstructor = await ensureRazorpayCheckoutLoaded();
        const normalizedContact = normalizeRazorpayContactPhone(currentAdminIdentifier);
        const paidMonthsList = orderPayload.monthKeys?.length ? orderPayload.monthKeys : [orderPayload.monthKey];
        const monthsSummary = paidMonthsList.length > 1
          ? `${paidMonthsList[0]} to ${paidMonthsList[paidMonthsList.length - 1]} (${paidMonthsList.length} months)`
          : orderPayload.monthKey;

        const rzp = new RazorpayConstructor({
          amount: orderPayload.amount,
          config: {
            display: {
              preferences: {
                show_default_blocks: true,
              },
            },
          },
          currency: orderPayload.currency,
          description: `${orderPayload.groupName} (${monthsSummary} · 6M Autopay)`,
          handler: async (response: {
            razorpay_order_id?: string;
            razorpay_payment_id?: string;
            razorpay_signature?: string;
          }) => {
            try {
              const payload = await readJson<ParticipantsResponse>(
                await fetch("/api/admin/participants", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    groupId: record.groupId,
                    membershipId: record.id,
                    mode: "verify-group-payment",
                    monthKey,
                    monthKeys: paidMonthsList,
                    razorpayOrderId: response.razorpay_order_id,
                    razorpayPaymentId: response.razorpay_payment_id,
                    razorpaySignature: response.razorpay_signature,
                    razorpaySubscriptionId: orderPayload.autopaySubscriptionId ?? null,
                  }),
                }),
              );
              setParticipants(payload.participants);
              setParticipantGroups(payload.participantGroups);
              setGroupJoinRequests(payload.groupJoinRequests);
              setJoinedGroupMemberships(payload.joinedGroupMemberships ?? []);
              setOwnedGroupMemberships(payload.ownedGroupMemberships ?? []);
              setGroupFeedback(`Payment of INR ${orderPayload.amountInr} for ${monthsSummary} completed (6-month Autopay active).`);
              await loadWorkspace({ silent: true });
            } catch (verifyError) {
              setGroupFeedback(
                verifyError instanceof Error ? verifyError.message : "Unable to verify group payment.",
              );
            }
          },
          image: `${window.location.origin}/trapit-logo.jpeg`,
          key: orderPayload.keyId,
          method: {
            card: true,
            netbanking: true,
            upi: true,
            wallet: true,
          },
          name: "TRAPit.in",
          order_id: orderPayload.orderId,
          prefill: {
            ...(normalizedContact ? { contact: normalizedContact } : {}),
          },
        });
        rzp.open();
      }
    } catch (error) {
      setGroupFeedback(error instanceof Error ? error.message : "Unable to start group payment.");
    } finally {
      setIsProcessingGroupPaymentKey(null);
    }
  }

  async function handleQuickAssignUserCategory(
    userIdentifier: string,
    userSub: string | null,
    category: NormalUserCategory,
    durationMonths: 3 | 12 | null,
  ) {
    try {
      const payload = await readJson<SuperAdminCategoryManagementResponse>(
        await fetch("/api/admin/user-categories", {
          body: JSON.stringify({
            category,
            durationMonths: category === "trapit-normal" ? null : durationMonths,
            mode: "assign-category",
            userIdentifier,
            userSub,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setCategoryManagement(payload);
      setSuperAdminUpgradePendingRow(null);
      setCategoryManagementFeedback(
        category === "trapit-normal"
          ? `Downgraded ${userIdentifier} to Normal user.`
          : `Upgraded ${userIdentifier} to ${category === "trapit-pro-max" ? "TRAPit Pro Max" : "TRAPit Pro"} (${durationMonths === 12 ? "12 months" : "3 months"}).`,
      );
    } catch (error) {
      setCategoryManagementFeedback(
        error instanceof Error ? error.message : "Unable to update the user category.",
      );
    }
  }

  async function handleResolveCategoryRequest(requestId: string, decision: "accept" | "reject", durationMonths?: 3 | 12) {
    try {
      const payload = await readJson<SuperAdminCategoryManagementResponse>(
        await fetch("/api/admin/user-categories", {
          body: JSON.stringify({
            decision,
            durationMonths,
            mode: "resolve-request",
            requestId,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setCategoryManagement(payload);
      setCategoryManagementFeedback(
        decision === "accept"
          ? `Request accepted for ${durationMonths === 12 ? "1 year" : "3 months"}.`
          : "Request rejected.",
      );
    } catch (error) {
      setCategoryManagementFeedback(
        error instanceof Error ? error.message : "Unable to update the category request.",
      );
    }
  }

  async function handleAssignUserCategory() {
    if (!categoryAssignmentIdentifier.trim()) {
      setCategoryManagementFeedback("Select a user before changing the category.");
      return;
    }

    try {
      const payload = await readJson<SuperAdminCategoryManagementResponse>(
        await fetch("/api/admin/user-categories", {
          body: JSON.stringify({
            category: categoryAssignmentCategory,
            durationMonths: categoryAssignmentCategory === "trapit-normal" ? null : categoryAssignmentDurationMonths,
            mode: "assign-category",
            userIdentifier: categoryAssignmentIdentifier,
            userSub: categoryManagement?.managedUsers.find((user) => user.identifier === categoryAssignmentIdentifier)?.userSub ?? null,
          }),
          headers: {
            "Content-Type": "application/json",
          },
          method: "POST",
        }),
      );

      setCategoryManagement(payload);
      setCategoryManagementFeedback("User category updated.");
    } catch (error) {
      setCategoryManagementFeedback(
        error instanceof Error ? error.message : "Unable to update the user category.",
      );
    }
  }

  return (
    <div className="workspace-stack">
      {pathname === "/user" ? (
        <BrowserPushPrompt mode="automatic" publicKey={process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY ?? null} />
      ) : null}

      <div className="workspace-toolbar">
        <div className="dashboard-top-nav panel workspace-card">
          <div className="dashboard-top-nav-row" role="tablist" aria-label="Workspace navigation">
            {getTopLevelNavigationItems().map((item) => (
              <div
                key={item.section}
                className={`dashboard-top-nav-item-shell${activeTopLevelSection === item.section ? " is-active" : ""}`}
              >
                <button
                  aria-selected={activeTopLevelSection === item.section}
                  className={`dashboard-top-nav-item${item.section === "test" || item.section === "poll" ? " match-apportion-alignment" : ""}${activeTopLevelSection === item.section ? " is-active" : ""}`}
                  role="tab"
                  type="button"
                  onClick={() => handleTopLevelSelection(item.section)}
                >
                  {item.label}
                  {item.count > 0 ? <span className="dashboard-top-nav-count">{item.count}</span> : null}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="workspace-overflow" ref={toolbarMenuRef}>
          <button
            aria-expanded={isOverflowMenuOpen}
            aria-haspopup="dialog"
            className="workspace-overflow-button"
            type="button"
            onClick={() => {
              setToolbarMenuView("menu");
              setIsOverflowMenuOpen((current) => !current);
            }}
          >
            <span aria-hidden="true">...</span>
            <span className="sr-only">Open workspace actions</span>
          </button>

          {isOverflowMenuOpen ? (
            <div className="workspace-overflow-panel panel" role="dialog">
              {toolbarMenuView === "menu" ? (
                <div className="workspace-overflow-stack">
                  <p className="eyebrow">Workspace actions</p>
                  {!isSuperAdmin ? (
                    <button
                      className="workspace-overflow-action"
                      type="button"
                      onClick={() => {
                        openUpgradePanel();
                        setIsOverflowMenuOpen(false);
                      }}
                    >
                      {isUpgradePanelOpen ? "Hide upgrade" : "Upgrade"}
                    </button>
                  ) : (
                    <>
                      <button
                        className="workspace-overflow-action"
                        type="button"
                        onClick={() => {
                          setIsManageUpgradesPanelOpen((current) => !current);
                          setIsOverflowMenuOpen(false);
                        }}
                      >
                        {isManageUpgradesPanelOpen ? "Hide manage upgrades" : "Manage upgrades"}
                      </button>
                      <button
                        className="workspace-overflow-action"
                        type="button"
                        onClick={() => {
                          setIsUnregisteredUsersOpen(true);
                          setIsOverflowMenuOpen(false);
                        }}
                      >
                        Unregistered users
                      </button>
                      <button
                        className="workspace-overflow-action"
                        type="button"
                        onClick={() => {
                          setWhatsAppInboxPhone(null);
                          setIsWhatsAppInboxOpen(true);
                          setIsOverflowMenuOpen(false);
                        }}
                      >
                        WhatsApp inbox
                        {whatsAppUnreadByPhone.length > 0 ? <span aria-label="Unread messages" className="whatsapp-unread-badge">{whatsAppUnreadByPhone.reduce((total, entry) => total + entry.unreadCount, 0)}</span> : null}
                      </button>
                    </>
                  )}
                  {groupMenuItems.map((item) => renderOverflowSectionItem(item.label, item.section))}
                  <button
                    className="workspace-overflow-action"
                    type="button"
                    onClick={() => {
                      setPayoutFeedback(null);
                      setIsPaymentsModalOpen(true);
                      setIsOverflowMenuOpen(false);
                    }}
                  >
                    Payments
                  </button>
                  <button
                    className="workspace-overflow-action"
                    type="button"
                    onClick={() => {
                      setIsNotificationsModalOpen(true);
                      setIsOverflowMenuOpen(false);
                    }}
                  >
                    Notifications
                  </button>
                  <button
                    className="workspace-overflow-action"
                    type="button"
                    onClick={() => {
                      setIsContactUsOpen(true);
                      setIsOverflowMenuOpen(false);
                    }}
                  >
                    Contact Us
                  </button>
                  <SignOutButton
                    className="workspace-overflow-action workspace-overflow-sign-out"
                    onSignedOut={() => setIsOverflowMenuOpen(false)}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {!isSuperAdmin && isUpgradePanelOpen && typeof document !== "undefined" ? createPortal(
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setIsUpgradePanelOpen(false)}>
          <div
            aria-labelledby="upgrade-modal-title"
            aria-modal="true"
            className="apportion-floating-drawer upgrade-pricing-modal panel"
            role="dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="workspace-overflow-head">
              <div>
                <p className="eyebrow">Membership</p>
                <h2 className="section-title" id="upgrade-modal-title">
                  {upgradePrompt?.message ?? (effectiveUserCategory === "trapit-normal" ? "Upgrade to Pro or Pro max" : effectiveUserCategory === "trapit-pro" ? "Upgrade to Pro max" : "Membership Plan")}
                </h2>
              </div>
              <FloatingWindowCloseButton label="Close Upgrade Modal" onClick={() => setIsUpgradePanelOpen(false)} />
            </div>

            {(() => {
              const daysRemainingCount = categorySnapshot?.activeAssignment?.expiresAt
                ? Math.max(0, Math.ceil((new Date(categorySnapshot.activeAssignment.expiresAt).getTime() - Date.now()) / 86_400_000))
                : null;
              const daysRemainingLabel = daysRemainingCount !== null
                ? `(${daysRemainingCount} day${daysRemainingCount === 1 ? "" : "s"} remaining)`
                : "(Active)";
              const isProClickable = effectiveUserCategory === "trapit-normal";
              const isProMaxClickable = effectiveUserCategory === "trapit-normal" || effectiveUserCategory === "trapit-pro";

              return (
                <div className="leaderboard-table-wrap membership-upgrade-table-wrap">
                  <table className="leaderboard-table membership-upgrade-table">
                    <thead>
                      <tr>
                        <th scope="col">S.N.</th>
                        <th scope="col">Features</th>
                        <th className={effectiveUserCategory === "trapit-normal" ? "is-current-category" : undefined} scope="col">
                          <div className="upgrade-tier-header-cell">
                            <span className="upgrade-tier-title">Free</span>
                          </div>
                        </th>
                        <th className={effectiveUserCategory === "trapit-pro" ? "is-current-category" : undefined} scope="col">
                          {isProClickable ? (
                            <button
                              className="upgrade-tier-clickable-button"
                              disabled={isProcessingRazorpayUpgrade}
                              type="button"
                              onClick={() => void handleRequestCategoryUpgrade("trapit-pro")}
                            >
                              <span className="upgrade-tier-title">Pro</span>
                              <span className="upgrade-tier-subline">(INR 250/month)</span>
                            </button>
                          ) : (
                            <div className="upgrade-tier-header-cell">
                              <span className="upgrade-tier-title">Pro</span>
                              {effectiveUserCategory === "trapit-pro" ? (
                                <span className="upgrade-tier-subline">{daysRemainingLabel}</span>
                              ) : null}
                            </div>
                          )}
                        </th>
                        <th className={effectiveUserCategory === "trapit-pro-max" ? "is-current-category" : undefined} scope="col">
                          {isProMaxClickable ? (
                            <button
                              className="upgrade-tier-clickable-button"
                              disabled={isProcessingRazorpayUpgrade}
                              type="button"
                              onClick={() => void handleRequestCategoryUpgrade("trapit-pro-max")}
                            >
                              <span className="upgrade-tier-title">Pro Max</span>
                              <span className="upgrade-tier-subline">(INR 500/month)</span>
                            </button>
                          ) : (
                            <div className="upgrade-tier-header-cell">
                              <span className="upgrade-tier-title">Pro Max</span>
                              {effectiveUserCategory === "trapit-pro-max" ? (
                                <span className="upgrade-tier-subline">{daysRemainingLabel}</span>
                              ) : null}
                            </div>
                          )}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>1</td>
                        <td>Test: Schedule test / month</td>
                        <td className={effectiveUserCategory === "trapit-normal" ? "is-current-category" : undefined}>-</td>
                        <td className={effectiveUserCategory === "trapit-pro" ? "is-current-category" : undefined}>{normalUserCategoryDefinitions["trapit-pro"].test.maxScheduledTestsPerMonth}</td>
                        <td className={effectiveUserCategory === "trapit-pro-max" ? "is-current-category" : undefined}>{normalUserCategoryDefinitions["trapit-pro-max"].test.maxScheduledTestsPerMonth}</td>
                      </tr>
                      <tr>
                        <td>2</td>
                        <td>Apportion: Business Panel (services per address)</td>
                        <td className={effectiveUserCategory === "trapit-normal" ? "is-current-category" : undefined}>-</td>
                        <td className={effectiveUserCategory === "trapit-pro" ? "is-current-category" : undefined}>4</td>
                        <td className={effectiveUserCategory === "trapit-pro-max" ? "is-current-category" : undefined}>10</td>
                      </tr>
                      <tr>
                        <td>3</td>
                        <td>Poll: Schedule Polls (open to all polls)</td>
                        <td className={effectiveUserCategory === "trapit-normal" ? "is-current-category" : undefined}>-</td>
                        <td className={effectiveUserCategory === "trapit-pro" ? "is-current-category" : undefined}>-</td>
                        <td className={effectiveUserCategory === "trapit-pro-max" ? "is-current-category" : undefined}>10</td>
                      </tr>
                      <tr>
                        <td>4</td>
                        <td>Group: Groups with payment options</td>
                        <td className={effectiveUserCategory === "trapit-normal" ? "is-current-category" : undefined}>-</td>
                        <td className={effectiveUserCategory === "trapit-pro" ? "is-current-category" : undefined}>4</td>
                        <td className={effectiveUserCategory === "trapit-pro-max" ? "is-current-category" : undefined}>10</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              );
            })()}

            {categoryFeedback ? <p className="muted-text">{categoryFeedback}</p> : null}
          </div>
        </div>,
        document.body,
      ) : null}

      {isPaymentsModalOpen && typeof document !== "undefined" ? createPortal(
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setIsPaymentsModalOpen(false)}>
          <div
            aria-labelledby="payments-modal-title"
            aria-modal="true"
            className="apportion-floating-drawer upgrade-pricing-modal panel"
            role="dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="workspace-overflow-head">
              <div>
                <p className="eyebrow">Peer Payments &amp; Payouts</p>
                <h2 className="section-title" id="payments-modal-title">Pay Account Settings</h2>
              </div>
              <FloatingWindowCloseButton label="Close Payments Modal" onClick={() => setIsPaymentsModalOpen(false)} />
            </div>
            <div className="form-stack">
              <p className="muted-text">
                Link your bank account via Razorpay to receive monthly peer payments from your groups. You will be redirected to Razorpay&apos;s secure portal to enter your Legal Business Name / Full Name, PAN Number, and Bank Account &amp; IFSC (or UPI ID) for automated penny-drop verification.
              </p>
              <p className="muted-text">
                <strong>Security Note:</strong> Raw bank account numbers, passwords, and sensitive banking credentials are never stored on TRAPit servers—only your unique Razorpay Linked Account ID (<code>acc_...</code>) is stored.
              </p>
              {payoutAccount ? (
                <div className="question-card nested-card">
                  <div className="question-head">
                    <strong>Linked Account ID: {payoutAccount.linkedAccountId}</strong>
                    <span className="status-chip success">{payoutAccount.status === "verified" ? "Verified" : "Linked"}</span>
                  </div>
                  <p className="muted-text">Updated: {formatShortDateTime(payoutAccount.updatedAt)}</p>
                </div>
              ) : (
                <p className="muted-text">No payout bank account is linked yet.</p>
              )}
              {payoutFeedback ? <p className="muted-text" role="status">{payoutFeedback}</p> : null}
              <div className="inline-actions">
                <button
                  className="button"
                  disabled={isOnboardingPayout}
                  type="button"
                  onClick={() => void handleInitiatePayoutOnboarding()}
                >
                  {isOnboardingPayout
                    ? "Connecting to Razorpay..."
                    : payoutAccount
                      ? "Update / Re-verify on Razorpay"
                      : "Add / Link Bank Account"}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      {isSearchTestOpen ? (
        <SearchTestModal
          onClose={() => setIsSearchTestOpen(false)}
          onSelect={(shareCode) => {
            setIsSearchTestOpen(false);
            setJoinTarget({ code: shareCode, kind: "test" });
          }}
        />
      ) : null}

      {joinTarget ? (
        <GroupJoinModal
          target={joinTarget}
          onClose={() => {
            setJoinTarget(null);
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete("join");
            cleanUrl.searchParams.delete("code");
            window.history.replaceState({}, "", cleanUrl.toString());
          }}
        />
      ) : null}

      {groupPaymentPromptGroup && typeof document !== "undefined" ? createPortal(
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setGroupPaymentPromptGroup(null)}>
          <div
            aria-labelledby="group-payment-setup-title"
            aria-modal="true"
            className="apportion-floating-drawer upgrade-pricing-modal panel"
            role="dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="workspace-overflow-head">
              <div>
                <p className="eyebrow">Group Payment Option</p>
                <h2 className="section-title" id="group-payment-setup-title">
                  {groupPaymentPromptGroup.groupName || "Group"} — Monthly Payment
                </h2>
              </div>
              <FloatingWindowCloseButton label="Close Group Payment Setup" onClick={() => setGroupPaymentPromptGroup(null)} />
            </div>
            <div className="form-stack">
              <div className="field">
                <label htmlFor="group-monthly-payment-amount">Monthly payment amount (INR)</label>
                <input
                  id="group-monthly-payment-amount"
                  min={1}
                  placeholder="Enter monthly fee in INR (e.g. 500)"
                  type="number"
                  value={groupPaymentPromptGroup.amountDraft}
                  onChange={(event) =>
                    setGroupPaymentPromptGroup((current) =>
                      current ? { ...current, amountDraft: event.target.value } : current,
                    )
                  }
                />
              </div>
              <div className="field">
                <label htmlFor="group-payment-commitment">Why are you asking for payment? ({groupPaymentPromptGroup.commitmentDraft.length}/{GROUP_PAYMENT_COMMITMENT_MAX_LENGTH})</label>
                <input
                  id="group-payment-commitment"
                  maxLength={GROUP_PAYMENT_COMMITMENT_MAX_LENGTH}
                  placeholder="e.g. Covers trainer fees and study material"
                  required
                  type="text"
                  value={groupPaymentPromptGroup.commitmentDraft}
                  onChange={(event) =>
                    setGroupPaymentPromptGroup((current) =>
                      current ? { ...current, commitmentDraft: event.target.value.slice(0, GROUP_PAYMENT_COMMITMENT_MAX_LENGTH) } : current,
                    )
                  }
                />
                <small className="muted-text">Members read this before they pay.</small>
              </div>
              <div className="question-card nested-card">
                <div className="question-head">
                  <strong>Pay Account Settings</strong>
                  {payoutAccount ? (
                    <span className="status-chip success">{payoutAccount.linkedAccountId}</span>
                  ) : (
                    <span className="status-chip warning">Setup required</span>
                  )}
                </div>
                <p className="muted-text">
                  {payoutAccount
                    ? `Peer group payments will be routed to your linked Razorpay account (${payoutAccount.linkedAccountId}).`
                    : "Please set up your Pay Account Settings via Razorpay so monthly group payments can be settled to your bank account."}
                </p>
                <div className="inline-actions">
                  <button
                    className="button-secondary small-button"
                    type="button"
                    onClick={() => {
                      setIsPaymentsModalOpen(true);
                    }}
                  >
                    {payoutAccount ? "Manage Pay Account Settings" : "Setup Pay Account Settings"}
                  </button>
                </div>
              </div>
              {groupPaymentPromptFeedback ? <p className="form-error" role="alert">{groupPaymentPromptFeedback}</p> : null}
              <div className="inline-actions">
                <button
                  className="button"
                  disabled={isMutating || !payoutAccount || payoutAccount.status !== "verified" || !groupPaymentPromptGroup.commitmentDraft.trim()}
                  type="button"
                  onClick={() => void handleSaveGroupPaymentSettings(true)}
                >
                  {groupPaymentPromptGroup.currentEnabled ? "Update Monthly Payment" : "Enable Monthly Payment"}
                </button>
                {groupPaymentPromptGroup.currentEnabled ? (
                  <button
                    className="button-secondary"
                    disabled={isMutating}
                    type="button"
                    onClick={() => void handleSaveGroupPaymentSettings(false)}
                  >
                    Disable Payment
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      {groupPayCommitPrompt && typeof document !== "undefined" ? createPortal(
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setGroupPayCommitPrompt(null)}>
          <div
            aria-labelledby="group-pay-commit-title"
            aria-modal="true"
            className="apportion-floating-drawer upgrade-pricing-modal panel"
            role="dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="workspace-overflow-head">
              <div>
                <p className="eyebrow">Before you pay</p>
                <h2 className="section-title" id="group-pay-commit-title">{groupPayCommitPrompt.groupName}</h2>
              </div>
              <FloatingWindowCloseButton label="Close payment note" onClick={() => setGroupPayCommitPrompt(null)} />
            </div>
            <div className="form-stack">
              <p className="group-payment-commitment-text">{groupPayCommitPrompt.text}</p>
              <label className="checkbox-row">
                <input
                  checked={groupPayCommitPrompt.accepted}
                  type="checkbox"
                  onChange={(event) =>
                    setGroupPayCommitPrompt((current) => (current ? { ...current, accepted: event.target.checked } : current))
                  }
                />
                <span>I have read the group creator&apos;s note.</span>
              </label>
              <div className="inline-actions">
                <button
                  className="button"
                  disabled={!groupPayCommitPrompt.accepted}
                  type="button"
                  onClick={() => {
                    const prompt = groupPayCommitPrompt;
                    setGroupPayCommitPrompt(null);
                    void handlePayGroupMonthlyFee(prompt.record, prompt.monthKey);
                  }}
                >
                  Pay ₹{groupPayCommitPrompt.amountInr}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      {groupPaymentDetail && typeof document !== "undefined" ? createPortal(
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setGroupPaymentDetail(null)}>
          <div
            aria-labelledby="group-payment-detail-title"
            aria-modal="true"
            className="apportion-floating-drawer upgrade-pricing-modal panel"
            role="dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="workspace-overflow-head">
              <div>
                <p className="eyebrow">{groupPaymentDetail.groupName}</p>
                <h2 className="section-title" id="group-payment-detail-title">
                  {groupPaymentDetail.memberLabel} · {groupPaymentDetail.monthLabel}
                </h2>
              </div>
              <FloatingWindowCloseButton label="Close payment status" onClick={() => setGroupPaymentDetail(null)} />
            </div>
            <div className="form-stack">
              {(() => {
                const payment = groupPaymentDetail.payment;
                const isSettled = payment.settlementStatus === undefined || payment.settlementStatus === "settled";
                const formatDate = (value: string | null | undefined) =>
                  value ? new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

                return (
                  <>
                    <p>
                      <strong>Amount:</strong> ₹{payment.amountInr}
                    </p>
                    <p>
                      <strong>Paid on:</strong> {formatDate(payment.paidAt)}
                    </p>
                    <p>
                      <strong>Status:</strong>{" "}
                      <span className={`status-chip ${isSettled ? "success" : "warning"}`}>{isSettled ? "Settled" : "Processing"}</span>
                    </p>
                    {isSettled ? (
                      <>
                        {payment.settledAt ? (
                          <p>
                            <strong>Settled on:</strong> {formatDate(payment.settledAt)}
                          </p>
                        ) : null}
                        <p>
                          <strong>Transaction ID:</strong> {payment.transactionId ?? payment.paymentId ?? "—"}
                        </p>
                      </>
                    ) : (
                      <p>
                        <strong>Estimated settlement:</strong> {formatDate(payment.estimatedSettlementAt)}
                      </p>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      {isSuperAdmin && isUnregisteredUsersOpen ? <UnregisteredUsersModal onClose={() => setIsUnregisteredUsersOpen(false)} /> : null}
      {isSuperAdmin && isWhatsAppInboxOpen ? (
        <WhatsAppInboxDrawer
          initialPhone={whatsAppInboxPhone}
          onClose={() => {
            setIsWhatsAppInboxOpen(false);
            void refreshWhatsAppUnread();
          }}
          onUnreadChanged={refreshWhatsAppUnread}
        />
      ) : null}

      {isSuperAdmin && isManageUpgradesPanelOpen && typeof document !== "undefined" ? createPortal(
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setIsManageUpgradesPanelOpen(false)}>
          <div
            aria-labelledby="manage-upgrades-modal-title"
            aria-modal="true"
            className="apportion-floating-drawer manage-upgrades-modal panel"
            role="dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="workspace-overflow-head">
              <div>
                <p className="eyebrow">Super admin</p>
                <h2 className="section-title" id="manage-upgrades-modal-title">Manage upgrades</h2>
              </div>
              <FloatingWindowCloseButton label="Close Manage Upgrades" onClick={() => setIsManageUpgradesPanelOpen(false)} />
            </div>

            {categoryManagementFeedback ? <p className="muted-text">{categoryManagementFeedback}</p> : null}

            {categoryManagement?.managedUsers.length ? (
              <div className="leaderboard-table-wrap workspace-result-table-wrap">
                <table className="leaderboard-table manage-upgrades-table">
                  <thead>
                    <tr>
                      <th>S.N.</th>
                      <th>User Name</th>
                      <th>Days Remaining</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categoryManagement.managedUsers.map((user, index) => {
                      const isSelectingPro =
                        superAdminUpgradePendingRow?.identifier === user.identifier
                        && superAdminUpgradePendingRow.targetCategory === "trapit-pro";
                      const isSelectingProMax =
                        superAdminUpgradePendingRow?.identifier === user.identifier
                        && superAdminUpgradePendingRow.targetCategory === "trapit-pro-max";
                      const hasPendingProRequest = user.pendingRequest?.requestedCategory === "trapit-pro";
                      const hasPendingProMaxRequest = user.pendingRequest?.requestedCategory === "trapit-pro-max";
                      const hasPendingUpgradeRequest = Boolean(user.pendingRequest);

                      return (
                        <tr className={hasPendingUpgradeRequest ? "is-upgrade-requested" : undefined} key={user.identifier}>
                          <td>{index + 1}</td>
                          <td>
                            <strong>{user.displayName || "—"}</strong>
                            {(() => {
                              const lastTenDigits = user.identifier.replace(/\D/g, "").slice(-10);
                              const unread = whatsAppUnreadByPhone.find((entry) => entry.phone.slice(-10) === lastTenDigits);

                              return unread ? (
                                <button
                                  aria-label={`${unread.unreadCount} unread WhatsApp message${unread.unreadCount === 1 ? "" : "s"}`}
                                  className="whatsapp-unread-badge"
                                  title="Open WhatsApp conversation"
                                  type="button"
                                  onClick={() => {
                                    setWhatsAppInboxPhone(unread.phone);
                                    setIsWhatsAppInboxOpen(true);
                                  }}
                                >
                                  {unread.unreadCount}
                                </button>
                              ) : null;
                            })()}
                            <span className="assessment-log-detail muted-text">
                              {formatPhoneNumberForDisplay(user.identifier, { showFullPhoneNumber: true })}
                            </span>
                          </td>
                          <td>{user.currentCategory === "trapit-normal" ? "-" : (user.daysRemaining !== null && user.daysRemaining !== undefined ? String(user.daysRemaining) : "")}</td>
                          <td>
                            <div className="inline-actions">
                              {user.currentCategory === "trapit-pro-max" ? (
                                <button
                                  className="button-secondary small-button"
                                  type="button"
                                  onClick={() => void handleQuickAssignUserCategory(user.identifier, user.userSub, "trapit-normal", null)}
                                >
                                  Downgrade
                                </button>
                              ) : user.currentCategory === "trapit-pro" ? (
                                <>
                                  {isSelectingProMax ? (
                                    <>
                                      <button
                                        className="button small-button"
                                        type="button"
                                        onClick={() => void handleQuickAssignUserCategory(user.identifier, user.userSub, "trapit-pro-max", 3)}
                                      >
                                        3 months
                                      </button>
                                      <button
                                        className="button small-button"
                                        type="button"
                                        onClick={() => void handleQuickAssignUserCategory(user.identifier, user.userSub, "trapit-pro-max", 12)}
                                      >
                                        12 months
                                      </button>
                                      <button
                                        className="button-secondary small-button"
                                        type="button"
                                        onClick={() => setSuperAdminUpgradePendingRow(null)}
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      className="button small-button"
                                      type="button"
                                      onClick={() => setSuperAdminUpgradePendingRow({
                                        identifier: user.identifier,
                                        targetCategory: "trapit-pro-max",
                                        userSub: user.userSub,
                                      })}
                                    >
                                      {hasPendingProMaxRequest ? "+ Upgrade" : "Upgrade"}
                                    </button>
                                  )}
                                  <button
                                    className="button-secondary small-button"
                                    type="button"
                                    onClick={() => void handleQuickAssignUserCategory(user.identifier, user.userSub, "trapit-normal", null)}
                                  >
                                    Downgrade
                                  </button>
                                </>
                              ) : (
                                <>
                                  {isSelectingPro ? (
                                    <>
                                      <button
                                        className="button small-button"
                                        type="button"
                                        onClick={() => void handleQuickAssignUserCategory(user.identifier, user.userSub, "trapit-pro", 3)}
                                      >
                                        Pro: 3 months
                                      </button>
                                      <button
                                        className="button small-button"
                                        type="button"
                                        onClick={() => void handleQuickAssignUserCategory(user.identifier, user.userSub, "trapit-pro", 12)}
                                      >
                                        Pro: 12 months
                                      </button>
                                      <button
                                        className="button-secondary small-button"
                                        type="button"
                                        onClick={() => setSuperAdminUpgradePendingRow(null)}
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      className="button small-button"
                                      type="button"
                                      onClick={() => setSuperAdminUpgradePendingRow({
                                        identifier: user.identifier,
                                        targetCategory: "trapit-pro",
                                        userSub: user.userSub,
                                      })}
                                    >
                                      {hasPendingProRequest ? "+ Upgrade (Pro)" : "Upgrade (Pro)"}
                                    </button>
                                  )}
                                  {isSelectingProMax ? (
                                    <>
                                      <button
                                        className="button small-button"
                                        type="button"
                                        onClick={() => void handleQuickAssignUserCategory(user.identifier, user.userSub, "trapit-pro-max", 3)}
                                      >
                                        Pro Max: 3 months
                                      </button>
                                      <button
                                        className="button small-button"
                                        type="button"
                                        onClick={() => void handleQuickAssignUserCategory(user.identifier, user.userSub, "trapit-pro-max", 12)}
                                      >
                                        Pro Max: 12 months
                                      </button>
                                      <button
                                        className="button-secondary small-button"
                                        type="button"
                                        onClick={() => setSuperAdminUpgradePendingRow(null)}
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      className="button small-button"
                                      type="button"
                                      onClick={() => setSuperAdminUpgradePendingRow({
                                        identifier: user.identifier,
                                        targetCategory: "trapit-pro-max",
                                        userSub: user.userSub,
                                      })}
                                    >
                                      {hasPendingProMaxRequest ? "+ Upgrade (Pro max)" : "Upgrade (Pro max)"}
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted-text">No registered users found.</p>
            )}
          </div>
        </div>,
        document.body,
      ) : null}

      {isContactUsOpen && typeof document !== "undefined" ? createPortal(
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setIsContactUsOpen(false)}>
          <div
            aria-labelledby="contact-us-modal-title"
            aria-modal="true"
            className="apportion-floating-drawer contact-us-modal panel"
            role="dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="workspace-overflow-head">
              <div>
                <p className="eyebrow">TRAPit</p>
                <h2 className="section-title" id="contact-us-modal-title">Contact Us</h2>
              </div>
              <FloatingWindowCloseButton label="Close Contact Us" onClick={() => setIsContactUsOpen(false)} />
            </div>
            <div className="form-stack contact-us-details">
              <div className="question-card nested-card">
                <p><strong>Business Name:</strong> TRAPit.in</p>
                <p><strong>Contact Number:</strong> +91-8800797123</p>
                <p><strong>Email:</strong> trapitdotin@gmail.com</p>
                <p><strong>Operating Address:</strong> Sector 89A, Gurugram, Haryana (122505), INDIA</p>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      {isNotificationsModalOpen && typeof document !== "undefined" ? createPortal(
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setIsNotificationsModalOpen(false)}>
          <div
            aria-labelledby="notifications-modal-title"
            aria-modal="true"
            className="apportion-floating-drawer notifications-preferences-modal panel"
            role="dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="workspace-overflow-head">
              <div>
                <p className="eyebrow">TRAPit</p>
                <h2 className="section-title" id="notifications-modal-title">Notifications</h2>
              </div>
              <FloatingWindowCloseButton label="Close Notifications" onClick={() => setIsNotificationsModalOpen(false)} />
            </div>
            <div className="form-stack">
              <div className="question-card nested-card">
                <div className="field">
                  <span className="field-label">Send whatsapp notification:</span>
                  <div aria-label="Send whatsapp notification" className="business-choice-row" role="group">
                    <button
                      aria-pressed={whatsappNotificationsEnabled}
                      className="business-choice-button"
                      disabled={isSavingWhatsappPreference}
                      type="button"
                      onClick={() => void handleUpdateWhatsappNotificationsPreference(true)}
                    >
                      Yes
                    </button>
                    <button
                      aria-pressed={!whatsappNotificationsEnabled}
                      className="business-choice-button"
                      disabled={isSavingWhatsappPreference}
                      type="button"
                      onClick={() => void handleUpdateWhatsappNotificationsPreference(false)}
                    >
                      No
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      {isWhatsAppScheduleConfirmOpen && typeof document !== "undefined" ? createPortal(
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setIsWhatsAppScheduleConfirmOpen(false)}>
          <div
            aria-labelledby="whatsapp-schedule-confirm-title"
            aria-modal="true"
            className="apportion-floating-drawer whatsapp-schedule-confirm-modal panel"
            role="dialog"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="workspace-overflow-head">
              <div>
                <p className="eyebrow">WhatsApp Notification</p>
                <h2 className="section-title" id="whatsapp-schedule-confirm-title">
                  Do you want to send whatsapp notification messages?
                </h2>
              </div>
              <FloatingWindowCloseButton label="Close WhatsApp Confirmation" onClick={() => setIsWhatsAppScheduleConfirmOpen(false)} />
            </div>
            <div className="inline-actions">
              <button
                className="button"
                disabled={isMutating}
                type="button"
                onClick={() => executeScheduleTest(true)}
              >
                Yes
              </button>
              <button
                className="button-secondary"
                disabled={isMutating}
                type="button"
                onClick={() => executeScheduleTest(false)}
              >
                No
              </button>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}

      <div className="admin-shell">
        <div className="admin-main-column">
          {isComingSoonSection ? (
            <section className="panel workspace-card">
              <div className="empty-state">
                <p className="muted-text">Feature coming soon.......</p>
              </div>
            </section>
          ) : openSection === "apportion" ? (
            <section className="panel workspace-card">
              <div className="apportion-section-actions">
                <button className="button-secondary workspace-primary-action" type="button" onClick={() => addApportionDraftCard()}>
                  Search
                </button>
                <button className="button-secondary workspace-primary-action" type="button" onClick={() => setIsApportionBusinessPanelOpen(true)}>
                  Business Panel
                </button>
                <button className="button-secondary workspace-primary-action" type="button" onClick={() => setIsMyAppointmentsOpen(true)}>
                  My Appointments
                </button>
              </div>

              {isMyAppointmentsOpen ? <MyAppointmentsDrawer onClose={() => setIsMyAppointmentsOpen(false)} /> : null}

              {isApportionBusinessPanelOpen ? createPortal(
                <div className="apportion-modal-overlay" role="presentation" onClick={() => setIsApportionBusinessPanelOpen(false)}>
                  <div
                    aria-labelledby="apportion-business-panel-title"
                    aria-modal="true"
                    className="apportion-floating-drawer apportion-business-drawer panel"
                    role="dialog"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <div className="workspace-overflow-head apportion-drawer-header">
                      <div>
                        <p className="eyebrow">APPORTION</p>
                        <h2 className="section-title" id="apportion-business-panel-title">{showHeaderBusinessActions ? <a href={getApportionAccessUrl(businessAppointmentShareCode ?? workspaceBranding?.appointmentShareCode ?? "")} rel="noreferrer" target="_blank">{brandingInstituteName || "Business Panel"}</a> : (hasPersonalBusinessConfigured && !adminDelegated ? brandingInstituteName : "") || "Business Panel"}</h2>
                      </div>
                      {businessLinkActions}
                      <FloatingWindowCloseButton label="Close Business Panel" onClick={() => setIsApportionBusinessPanelOpen(false)} />
                    </div>
                    {businessQrError ? <p className="form-error business-qr-error" role="alert">{businessQrError}</p> : null}
                    <ApportionRolePanel
                      actorIdentifier={currentAdminIdentifier}
                      refreshVersion={businessPanelRevision}
                      canCreateBusiness={getApportionServiceLimit(currentUserCategory ?? "trapit-normal") > 0}
                      onPersonalConsultationLocationsChange={setPersonalConsultationLocationIds}
                      onPersonalAddressLimitChange={setPersonalAddressLimit}
                      onOwnerDelegationChange={setOwnerDelegated}
                      onAdminDelegationChange={setAdminDelegated}
                      onProviderSettingsSaved={(settings) => {
                        setBusinessAppointmentsPerSlot(String(settings.appointmentsPerSlot));
                        setBusinessSlotDurationMinutes(String(settings.slotDurationMinutes));
                        setBusinessBookingBehaviorMode(settings.justAddToList ? "queue" : "standard");
                        if (!ownerDelegated) setWorkspaceBranding((branding) => branding ? {
                          ...branding,
                          ...settings,
                          showRemainingBookings: !settings.justAddToList,
                          recurringBookingsEnabled: false,
                        } : branding);
                      }}
                      personalBusinessForm={businessDetailsPanel}
                      personalBusinessConfiguration={businessConfigurationPanel}
                      personalBusinessBranding={businessBrandingPanel}
                      personalBusinessFooter={businessPanelFooter}
                      onUpgrade={() => {
                        setIsApportionBusinessPanelOpen(false);
                        if (effectiveUserCategory === "trapit-normal") {
                          openUpgradePanel({
                            featureLabel: "Business Panel",
                            message: "Upgrade to Pro or Pro max",
                            showProButton: true,
                            showProMaxButton: true,
                            targetCategory: "trapit-pro",
                          });
                        } else {
                          openUpgradePanel({
                            featureLabel: "Business Panel",
                            message: "Upgrade to Pro max",
                            showProButton: false,
                            showProMaxButton: true,
                            targetCategory: "trapit-pro-max",
                          });
                        }
                      }}
                    />
                  </div>
                </div>,
                document.body,
              ) : null}

              {isApportionAddAppointmentOpen ? (
                <ApportionBusinessSearch businesses={availableApportionBusinesses} onClose={closeApportionSearch} />
              ) : null}

              <article className="apportion-appointment-log-section">
                <div className="question-head">
                  <strong>Appointment log</strong>
                  <div className="inline-actions apportion-log-head-actions">
                    <span className="status-chip">{combinedApportionAppointments.length + apportionInvitations.filter((entry) => entry.status !== "accepted").length}</span>
                  </div>
                </div>
                {true ? (
                  <div className="notification-panel-list">
                    <ApportionAppointmentLog
                      appointments={combinedApportionAppointments}
                      invitations={apportionInvitations}
                      currentIdentifier={currentAdminIdentifier}
                      formatDateTime={formatShortDateTimeIst}
                      getStatusHelper={(appointment) => {
                        if (appointment.scope === "owner" || !appointment.justAddToList) return null;
                        return getRequesterQueueStatusLabel({
                          currentStatus: appointment.currentStatus,
                          queuePosition: appointment.queuePosition,
                          serviceDateKey: appointment.serviceDateKey,
                          startsAt: appointment.startsAt,
                          queueExpiresAt: appointment.queueExpiresAt,
                        }).helperText;
                      }}
                      getStatusLabel={(appointment) => {
                        if (appointment.currentStatus === "delayed") return "Delayed";
                        if (appointment.sourceInvitationId && (appointment.currentStatus === "pending" || appointment.currentStatus === "pushed-back")) return "Accepted";
                        const requesterStatus = getRequesterQueueStatusLabel({
                          currentStatus: appointment.currentStatus,
                          queuePosition: appointment.queuePosition,
                          serviceDateKey: appointment.serviceDateKey,
                          startsAt: appointment.startsAt,
                          queueExpiresAt: appointment.queueExpiresAt,
                        });
                        return appointment.scope === "owner" && isActiveApportionStatus(appointment.currentStatus)
                          ? requesterStatus.label === "Scheduled" ? "Scheduled" : appointment.queuePosition === 1 ? "Move in" : "Pending"
                          : appointment.scope === "owner" ? getApportionStatusLabel(appointment.currentStatus) : requesterStatus.label;
                      }}
                      initialAppointmentId={initialAppointmentId}
                      isUpdating={isApportionUpdating}
                      isActive={isActiveApportionStatus}
                      isRequester={(appointment) => participantIdentifiersMatch(appointment.requesterIdentifier, currentAdminIdentifier ?? "")}
                      onAction={({ action, appointmentId }) => {
                        if (action === "cancel") {
                          return handleCancelApportionAppointment(appointmentId);
                        } else {
                          return handleApportionAction(appointmentId, action, { requiresConfirmation: action === "reject" });
                        }
                      }}
                      onCancel={handleCancelApportionAppointment}
                      onRefresh={() => loadWorkspace({ silent: true })}
                    />
                  </div>
                ) : null}
              </article>
            </section>
          ) : openSection === "manage-groups" ? (
            <section className="panel workspace-card groups-management-page">
              <div className="apportion-section-actions groups-page-header">
                <h2 className="section-title">Groups</h2>
                <button
                  className="button-secondary workspace-primary-action"
                  disabled={isMutating}
                  type="button"
                  onClick={handleCreateEmptyGroup}
                >
                  Create Group
                </button>
              </div>

              {groupFeedback ? <p className="muted-text">{groupFeedback}</p> : null}

              <section className="groups-section">
                <h3>Groups Joined</h3>
                <div className="leaderboard-table-wrap workspace-result-table-wrap">
                  <table className="leaderboard-table groups-joined-table">
                    <thead>
                      <tr>
                        <th>S.N.</th>
                        <th>Group Name &amp; Created By</th>
                        <th>Admin</th>
                        <th>Action</th>
                        <th>Attendance</th>
                        <th>Payment</th>
                      </tr>
                    </thead>
                    <tbody>
                      {joinedGroupMemberships.length ? (
                        joinedGroupMemberships.map((record, index) => {
                          const offsetWeeks = groupAttendanceOffsetByRecordId[record.id] ?? 0;
                          const paymentOffsetMonths = groupPaymentOffsetByRecordId[record.id] ?? 0;
                          const joinedGroupObj = participantGroups.find((entry) => entry.id === record.groupId);
                          const isAttendanceEnabled = Boolean(joinedGroupObj?.attendanceTrackingEnabled);
                          const isPaymentEnabled = Boolean(
                            joinedGroupObj?.paymentTrackingEnabled
                            && (joinedGroupObj?.monthlyPaymentAmountInr ?? 0) > 0
                            && joinedGroupObj?.creatorPayoutReady !== false,
                          );
                          const monthlyFeeInr = joinedGroupObj?.monthlyPaymentAmountInr ?? 0;
                          const { leaveDateKey: memberLeaveDateKey, leaveMonthKey: memberLeaveMonthKey } = getMemberLeaveCutoffKeys(record);
                          const attendanceWindow = buildGroupAttendanceCalendarWindow(
                            offsetWeeks,
                            joinedGroupObj?.createdAt ?? record.createdAt,
                          );
                          const paymentWindow = buildGroupPaymentCalendarWindow(
                            paymentOffsetMonths,
                            record.joinedAt ?? record.createdAt,
                          );
                          const hasMarkedGroupAdmins = Boolean(
                            (joinedGroupObj?.adminIdentifiers ?? []).some(
                              (adminId) =>
                                !joinedGroupObj?.ownerIdentifier
                                || !participantIdentifiersMatch(adminId, joinedGroupObj.ownerIdentifier),
                            ),
                          );
                          const introSearchValue = (groupIntroAdminPhoneByRecordId[record.id] ?? "").trim();
                          const matchingIntroAdmin = isCompletePhoneNumberSearch(introSearchValue)
                            ? participants.find((participant) => {
                                const isEligibleAdmin = Boolean(
                                  (!joinedGroupObj?.ownerIdentifier || !participantIdentifiersMatch(participant.identifier, joinedGroupObj.ownerIdentifier))
                                  && (joinedGroupObj?.adminIdentifiers ?? []).some((adminId) => participantIdentifiersMatch(participant.identifier, adminId)),
                                );
                                if (!isEligibleAdmin) return false;
                                return (
                                  participantIdentifiersMatch(participant.identifier, introSearchValue)
                                  || participant.identifier.replace(/\D/g, "").slice(-10) === introSearchValue.replace(/\D/g, "").slice(-10)
                                );
                              })
                            : null;

                          return (
                            <Fragment key={record.id}>
                              <tr>
                                <td>{index + 1}</td>
                                <td>
                                  <strong>{record.groupName || "Unnamed Group"}</strong>
                                  <span className="assessment-log-detail muted-text">
                                    {record.ownerLabel} ({formatPhoneNumberForDisplay(record.ownerIdentifier, { showFullPhoneNumber: true })})
                                  </span>
                                </td>
                                <td>
                                  {record.introducedByAdminIdentifier ? (
                                    <div>
                                      <strong>{record.introducedByAdminLabel || formatPhoneNumberForDisplay(record.introducedByAdminIdentifier, { showFullPhoneNumber: true })}</strong>
                                      <span className="assessment-log-detail muted-text">
                                        {formatPhoneNumberForDisplay(record.introducedByAdminIdentifier, { showFullPhoneNumber: true })}
                                      </span>
                                    </div>
                                  ) : hasMarkedGroupAdmins ? (
                                    <div className="joined-group-admin-search">
                                      <input
                                        aria-label="Search introducing admin by complete phone number"
                                        placeholder="Enter complete phone number"
                                        type="search"
                                        value={groupIntroAdminPhoneByRecordId[record.id] ?? ""}
                                        onChange={(event) =>
                                          setGroupIntroAdminPhoneByRecordId((current) => ({
                                            ...current,
                                            [record.id]: event.target.value,
                                          }))
                                        }
                                      />
                                      {isCompletePhoneNumberSearch(introSearchValue) ? (
                                        matchingIntroAdmin ? (
                                          <button
                                            className="button-secondary small-button"
                                            disabled={isMutating}
                                            type="button"
                                            onClick={() => handleDeclareGroupIntroducingAdmin(record.groupId, record.id, matchingIntroAdmin.identifier)}
                                          >
                                            {matchingIntroAdmin.label}
                                          </button>
                                        ) : (
                                          <span className="muted-text joined-group-not-admin" role="status">
                                            not an admin
                                          </span>
                                        )
                                      ) : null}
                                    </div>
                                  ) : (
                                    <span className="muted-text">—</span>
                                  )}
                                </td>
                                <td>
                                  {record.status === "member" ? (
                                    <div className="groups-action-cell">
                                      <button
                                        className="button-secondary small-button"
                                        disabled={isMutating}
                                        type="button"
                                        onClick={() => handleLeaveGroup(record.groupId, record.id)}
                                      >
                                        Leave Group
                                      </button>
                                      <span className="assessment-log-detail muted-text">
                                        Joined: {formatGroupTimestamp(record.joinedAt ?? record.createdAt)}
                                      </span>
                                    </div>
                                  ) : record.status === "requested" ? (
                                    <div className="groups-action-cell">
                                      <span className="status-chip warning">Requested</span>
                                      <span className="assessment-log-detail muted-text">
                                        {formatGroupTimestamp(record.createdAt)}
                                      </span>
                                    </div>
                                  ) : record.status === "left" ? (
                                    <div className="groups-action-cell">
                                      <span className="status-chip">Left On</span>
                                      <span className="assessment-log-detail muted-text">
                                        {formatGroupTimestamp(record.endedAt ?? record.updatedAt)}
                                      </span>
                                    </div>
                                  ) : record.status === "removed" ? (
                                    <div className="groups-action-cell">
                                      <span className="status-chip warning">Removed</span>
                                      <span className="assessment-log-detail muted-text">
                                        {formatGroupTimestamp(record.endedAt ?? record.updatedAt)}
                                      </span>
                                    </div>
                                  ) : (
                                    <div className="groups-action-cell">
                                      <span className="status-chip warning">Rejected</span>
                                      <span className="assessment-log-detail muted-text">
                                        {formatGroupTimestamp(record.endedAt ?? record.updatedAt)}
                                      </span>
                                    </div>
                                  )}
                                </td>
                                <td className="group-attendance-column-cell">
                                  {isAttendanceEnabled ? (
                                    <div className="group-attendance-strip">
                                      <button
                                        aria-label="Previous attendance dates"
                                        className="button-secondary small-button"
                                        disabled={!attendanceWindow.canGoPrevious}
                                        type="button"
                                        onClick={() =>
                                          setGroupAttendanceOffsetByRecordId((current) => ({
                                            ...current,
                                            [record.id]: attendanceWindow.clampedOffsetWeeks - 1,
                                          }))
                                        }
                                      >
                                        ◀
                                      </button>
                                      <div className="group-attendance-days">
                                        {attendanceWindow.days.map((day) => {
                                          const isPostLeaveDate = Boolean(memberLeaveDateKey && day.dateKey >= memberLeaveDateKey);
                                          const mark = isPostLeaveDate ? null : (record.attendanceByDateKey?.[day.dateKey] ?? null);
                                          return (
                                            <span
                                              className={`group-attendance-day${isPostLeaveDate ? " is-inactive-post-leave" : mark === "present" ? " is-present" : mark === "absent" ? " is-absent" : ""}`}
                                              key={`${record.id}-${day.dateKey}`}
                                            >
                                              <span className="group-attendance-day-weekday">{day.weekdayLabel}</span>
                                              <small>{day.dateLabel}</small>
                                              {!isPostLeaveDate && mark === "present" ? (
                                                <strong className="group-attendance-mark is-tick">✓</strong>
                                              ) : !isPostLeaveDate && mark === "absent" ? (
                                                <strong className="group-attendance-mark is-cross">✕</strong>
                                              ) : null}
                                            </span>
                                          );
                                        })}
                                      </div>
                                      <button
                                        aria-label="Next attendance dates"
                                        className="button-secondary small-button"
                                        disabled={!attendanceWindow.canGoNext}
                                        type="button"
                                        onClick={() =>
                                          setGroupAttendanceOffsetByRecordId((current) => ({
                                            ...current,
                                            [record.id]: Math.min(0, attendanceWindow.clampedOffsetWeeks + 1),
                                          }))
                                        }
                                      >
                                        ▶
                                      </button>
                                    </div>
                                  ) : null}
                                </td>
                                <td className="group-attendance-column-cell group-payment-column-cell">
                                  {isPaymentEnabled ? (
                                    <div className="group-attendance-strip group-payment-strip">
                                      <button
                                        aria-label="Previous payment months"
                                        className="button-secondary small-button"
                                        disabled={!paymentWindow.canGoPrevious}
                                        type="button"
                                        onClick={() =>
                                          setGroupPaymentOffsetByRecordId((current) => ({
                                            ...current,
                                            [record.id]: paymentWindow.clampedOffsetMonths - 1,
                                          }))
                                        }
                                      >
                                        ◀
                                      </button>
                                      <div className="group-attendance-days group-payment-months">
                                        {paymentWindow.months.map((month) => {
                                          const isPostLeaveMonth = Boolean(memberLeaveMonthKey && month.monthKey >= memberLeaveMonthKey);
                                          const paidRecord = isPostLeaveMonth ? null : (record.paymentsByMonthKey?.[month.monthKey] ?? null);
                                          const paidDateLabel = paidRecord?.paidAt
                                            ? new Date(paidRecord.paidAt).toLocaleDateString("en-IN", {
                                                day: "2-digit",
                                                month: "short",
                                              })
                                            : null;
                                          const slotKey = `${record.id}:${month.monthKey}`;
                                          const pendingCumulativeMonths = !isPostLeaveMonth && !paidRecord && !month.isBeforeBoundary
                                            ? getPendingMonthsUpToTarget(record, joinedGroupObj?.createdAt, month.monthKey)
                                            : [];
                                          const cumulativeAmountInr = Math.max(1, pendingCumulativeMonths.length) * monthlyFeeInr;
                                          const isCumulativeMultiMonth = pendingCumulativeMonths.length > 1;

                                          return isPostLeaveMonth ? (
                                            <button
                                              className="group-attendance-day group-payment-month is-payable is-inactive-post-leave"
                                              disabled
                                              key={slotKey}
                                              type="button"
                                            >
                                              <span className="group-attendance-day-weekday">{month.monthLabel}</span>
                                              <strong>₹{monthlyFeeInr}</strong>
                                              <small>Inactive</small>
                                            </button>
                                          ) : paidRecord ? (
                                            <span
                                              className="group-attendance-day group-payment-month is-present"
                                              key={slotKey}
                                            >
                                              <span className="group-attendance-day-weekday">{month.monthLabel}</span>
                                              <strong>₹{paidRecord.amountInr}</strong>
                                              <small>{paidDateLabel}</small>
                                            </span>
                                          ) : (
                                            <button
                                              className="group-attendance-day group-payment-month is-payable"
                                              disabled={
                                                record.status !== "member"
                                                || month.isBeforeBoundary
                                                || isProcessingGroupPaymentKey === slotKey
                                              }
                                              key={slotKey}
                                              title={
                                                isCumulativeMultiMonth
                                                  ? `Includes ${pendingCumulativeMonths.length} pending months (${pendingCumulativeMonths.join(", ")}) — Total ₹${cumulativeAmountInr}`
                                                  : undefined
                                              }
                                              type="button"
                                              onClick={() => openGroupPayCommitPrompt(record, month.monthKey, isCumulativeMultiMonth ? cumulativeAmountInr : monthlyFeeInr)}
                                            >
                                              <span className="group-attendance-day-weekday">{month.monthLabel}</span>
                                              <strong>₹{isCumulativeMultiMonth ? cumulativeAmountInr : monthlyFeeInr}</strong>
                                              <small>
                                                {isProcessingGroupPaymentKey === slotKey
                                                  ? "..."
                                                  : isCumulativeMultiMonth
                                                    ? `Pay (${pendingCumulativeMonths.length}m)`
                                                    : "Pay"}
                                              </small>
                                            </button>
                                          );
                                        })}
                                      </div>
                                      <button
                                        aria-label="Next payment months"
                                        className="button-secondary small-button"
                                        disabled={!paymentWindow.canGoNext}
                                        type="button"
                                        onClick={() =>
                                          setGroupPaymentOffsetByRecordId((current) => ({
                                            ...current,
                                            [record.id]: paymentWindow.clampedOffsetMonths + 1,
                                          }))
                                        }
                                      >
                                        ▶
                                      </button>
                                    </div>
                                  ) : null}
                                </td>
                              </tr>
                            </Fragment>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={6} className="muted-text">No joined groups yet.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="groups-section created-groups-section">
                <h3>Created Groups</h3>
                {managedCreatedGroups.length ? (
                  <div className="form-stack">
                    {managedCreatedGroups.map((group) => {
                      const isGroupCreator = Boolean(
                        currentAdminIdentifier
                        && group.ownerIdentifier
                        && participantIdentifiersMatch(group.ownerIdentifier, currentAdminIdentifier),
                      );
                      const draftGroupName = groupNameDrafts[group.id] ?? group.name;
                      const adminShareCodeEntry = !isGroupCreator && currentAdminIdentifier && group.adminShareCodesByIdentifier
                        ? Object.entries(group.adminShareCodesByIdentifier).find(([adminId]) =>
                            participantIdentifiersMatch(adminId, currentAdminIdentifier),
                          )
                        : null;
                      const effectiveShareCode = isGroupCreator
                        ? (group.shareCode ?? "")
                        : (adminShareCodeEntry?.[1] ?? group.shareCode ?? "");
                      const groupShareUrl = effectiveShareCode ? getGroupAccessUrl(effectiveShareCode, draftGroupName || group.name) : "";
                      const groupQrDataUrl = groupQrCodes[group.id] ?? "";
                      const searchQuery = (groupMemberSearchByGroupId[group.id] ?? "").trim();
                      const normalizedSearchDigits = searchQuery.replace(/\D/g, "");
                      const groupRecords = ownedGroupMemberships.filter((record) => record.groupId === group.id);
                      const creatorRecord = groupRecords.find((record) => record.status === "creator") ?? {
                        attendanceByDateKey: {},
                        createdAt: group.createdAt,
                        endedAt: null,
                        groupId: group.id,
                        groupName: group.name,
                        id: `creator-${group.id}`,
                        joinedAt: group.createdAt,
                        ownerIdentifier: group.ownerIdentifier ?? currentAdminIdentifier ?? "",
                        ownerLabel: group.ownerLabel ?? currentAdminIdentifier ?? "Creator",
                        status: "creator" as const,
                        updatedAt: group.createdAt,
                        userIdentifier: group.ownerIdentifier ?? currentAdminIdentifier ?? "",
                        userLabel:
                          participants.find((participant) =>
                            participantIdentifiersMatch(participant.identifier, group.ownerIdentifier ?? currentAdminIdentifier ?? ""),
                          )?.label
                          ?? group.ownerLabel
                          ?? currentAdminIdentifier
                          ?? "Creator",
                      };
                      const memberAndRequestRecords = groupRecords.filter((record) => record.status !== "creator");
                      const matchingParticipants = isCompletePhoneNumberSearch(searchQuery)
                        ? participants.filter((participant) => {
                            if (
                              group.ownerIdentifier
                              && participantIdentifiersMatch(participant.identifier, group.ownerIdentifier)
                            ) {
                              return false;
                            }
                            const isActiveMember = group.participantIds.includes(participant.id);
                            if (isActiveMember) {
                              return false;
                            }
                            return (
                              participantIdentifiersMatch(participant.identifier, searchQuery)
                              || participant.identifier.replace(/\D/g, "").slice(-10) === normalizedSearchDigits.slice(-10)
                            );
                          }).slice(0, 8)
                        : [];

                      const isAttendanceEnabled = Boolean(group.attendanceTrackingEnabled);
                      const isPaymentEnabled = Boolean(
                        group.paymentTrackingEnabled && (group.monthlyPaymentAmountInr ?? 0) > 0,
                      );
                      const extraGroupColumns = (isAttendanceEnabled ? 1 : 0) + (isPaymentEnabled ? 1 : 0);
                      const creatorOffsetWeeks = groupAttendanceOffsetByRecordId[group.id] ?? 0;
                      const creatorAttendanceWindow = buildGroupAttendanceCalendarWindow(creatorOffsetWeeks, group.createdAt);
                      const groupPaymentOffsetMonths = groupPaymentOffsetByRecordId[group.id] ?? 0;
                      const groupPaymentWindow = buildGroupPaymentCalendarWindow(groupPaymentOffsetMonths, group.createdAt);

                      return (
                        <div className="leaderboard-table-wrap workspace-result-table-wrap created-group-table-wrap" key={group.id}>
                          <table className="leaderboard-table created-group-table">
                            <thead>
                              <tr className="created-group-header-row-1">
                                <th colSpan={2}>
                                  <input
                                    aria-label="Group name"
                                    className="group-name-header-input"
                                    maxLength={30}
                                    placeholder="Enter group name (max 30 chars)"
                                    readOnly={!isGroupCreator}
                                    type="text"
                                    value={draftGroupName}
                                    onChange={(event) => {
                                      if (!isGroupCreator) return;
                                      setGroupNameDrafts((current) => ({
                                        ...current,
                                        [group.id]: event.target.value.slice(0, 30),
                                      }));
                                    }}
                                    onBlur={(event) => {
                                      if (!isGroupCreator) return;
                                      handleRenameCreatedGroup(group.id, event.target.value);
                                    }}
                                    onKeyDown={(event) => {
                                      if (event.key === "Enter") {
                                        event.preventDefault();
                                        event.currentTarget.blur();
                                      }
                                    }}
                                  />
                                </th>
                                <th colSpan={1 + extraGroupColumns}>
                                  <div className="inline-actions created-group-header-actions">
                                    {isGroupCreator ? (
                                      <>
                                        <button
                                          aria-pressed={isAttendanceEnabled}
                                          className={isAttendanceEnabled ? "button small-button" : "button-secondary small-button"}
                                          disabled={isMutating}
                                          type="button"
                                          onClick={() => handleToggleGroupAttendanceTracking(group.id, !isAttendanceEnabled)}
                                        >
                                          Attendance
                                        </button>
                                        <button
                                          aria-pressed={isPaymentEnabled}
                                          className={isPaymentEnabled ? "button small-button" : "button-secondary small-button"}
                                          disabled={isMutating}
                                          type="button"
                                          onClick={() => handleOpenGroupPaymentPrompt(group)}
                                        >
                                          {isPaymentEnabled ? `Payment (₹${group.monthlyPaymentAmountInr}/mo)` : "Payment"}
                                        </button>
                                      </>
                                    ) : null}
                                    {groupQrDataUrl ? (
                                      <a
                                        aria-label="Download Group QR Code"
                                        className="button-secondary small-button icon-button"
                                        download={`trapit-group-${slugifyGroupName(draftGroupName || group.name) || "invite"}-qr.png`}
                                        href={groupQrDataUrl}
                                        title="Download Group QR Code"
                                      >
                                        <QrCode aria-hidden="true" className="apportion-action-icon" />
                                      </a>
                                    ) : (
                                      <button
                                        aria-label="Download Group QR Code"
                                        className="button-secondary small-button icon-button"
                                        disabled
                                        title="Download Group QR Code"
                                        type="button"
                                      >
                                        <QrCode aria-hidden="true" className="apportion-action-icon" />
                                      </button>
                                    )}
                                    <button
                                      aria-label={copiedLinkKey === `group-${group.id}` ? "Group link copied" : "Copy Group Link"}
                                      className="button-secondary small-button icon-button"
                                      disabled={!groupShareUrl}
                                      title={copiedLinkKey === `group-${group.id}` ? "Copied" : "Copy Group Link"}
                                      type="button"
                                      onClick={() => void handleCopyLink(`group-${group.id}`, groupShareUrl)}
                                    >
                                      {copiedLinkKey === `group-${group.id}` ? (
                                        <Check aria-hidden="true" className="apportion-action-icon" />
                                      ) : (
                                        <Copy aria-hidden="true" className="apportion-action-icon" />
                                      )}
                                    </button>
                                  </div>
                                </th>
                              </tr>
                              <tr className="created-group-header-row-2">
                                <th colSpan={3 + extraGroupColumns}>
                                  <div className="created-group-user-search">
                                    <input
                                      aria-label="Search users by complete phone number"
                                      placeholder="Enter complete phone number to add user to group"
                                      type="search"
                                      value={groupMemberSearchByGroupId[group.id] ?? ""}
                                      onChange={(event) =>
                                        setGroupMemberSearchByGroupId((current) => ({
                                          ...current,
                                          [group.id]: event.target.value,
                                        }))
                                      }
                                    />
                                    {isCompletePhoneNumberSearch(searchQuery) ? (
                                      <div className="created-group-search-results">
                                        {matchingParticipants.length ? (
                                          matchingParticipants.map((participant) => (
                                            <button
                                              className="button-secondary small-button"
                                              disabled={isMutating}
                                              key={participant.id}
                                              type="button"
                                              onClick={() => handleAddMemberDirectToGroup(group.id, participant)}
                                            >
                                              + {participant.label} ({formatPhoneNumberForDisplay(participant.identifier, { showFullPhoneNumber: true })})
                                            </button>
                                          ))
                                        ) : (
                                          <span className="muted-text">No matching users found.</span>
                                        )}
                                      </div>
                                    ) : null}
                                  </div>
                                </th>
                              </tr>
                              <tr>
                                <th>S.N.</th>
                                <th>Member Details</th>
                                <th>Action</th>
                                {isAttendanceEnabled ? <th>Attendance</th> : null}
                                {isPaymentEnabled ? <th>Payment</th> : null}
                              </tr>
                            </thead>
                            <tbody>
                              <tr>
                                <td>1</td>
                                <td>
                                  <strong>{creatorRecord.userLabel}</strong>
                                  <span className="assessment-log-detail muted-text">
                                    {formatPhoneNumberForDisplay(creatorRecord.userIdentifier, { showFullPhoneNumber: true })}
                                  </span>
                                </td>
                                <td>
                                  <div className="groups-action-cell">
                                    <span className="status-chip success">Creator</span>
                                    <span className="assessment-log-detail muted-text">
                                      {formatGroupTimestamp(creatorRecord.joinedAt ?? creatorRecord.createdAt)}
                                    </span>
                                  </div>
                                </td>
                                {isAttendanceEnabled ? (
                                  <td className="group-attendance-column-cell">
                                    <div className="group-attendance-strip">
                                      <button
                                        aria-label="Previous attendance dates"
                                        className="button-secondary small-button"
                                        disabled={!creatorAttendanceWindow.canGoPrevious}
                                        type="button"
                                        onClick={() =>
                                          setGroupAttendanceOffsetByRecordId((current) => ({
                                            ...current,
                                            [group.id]: creatorAttendanceWindow.clampedOffsetWeeks - 1,
                                          }))
                                        }
                                      >
                                        ◀
                                      </button>
                                      <div className="group-attendance-days">
                                        {creatorAttendanceWindow.days.map((day) => {
                                          const mark = creatorRecord.attendanceByDateKey?.[day.dateKey] ?? null;
                                          return (
                                            <button
                                              className={`group-attendance-day${mark === "present" ? " is-present" : mark === "absent" ? " is-absent" : ""}`}
                                              disabled={!isGroupCreator || isMutating}
                                              key={`${creatorRecord.id}-${day.dateKey}`}
                                              type="button"
                                              onClick={() => handleCycleGroupMemberAttendance(group.id, creatorRecord, day.dateKey)}
                                            >
                                              <span className="group-attendance-day-weekday">{day.weekdayLabel}</span>
                                              <small>{day.dateLabel}</small>
                                              {mark === "present" ? (
                                                <strong className="group-attendance-mark is-tick">✓</strong>
                                              ) : mark === "absent" ? (
                                                <strong className="group-attendance-mark is-cross">✕</strong>
                                              ) : null}
                                            </button>
                                          );
                                        })}
                                      </div>
                                      <button
                                        aria-label="Next attendance dates"
                                        className="button-secondary small-button"
                                        disabled={!creatorAttendanceWindow.canGoNext}
                                        type="button"
                                        onClick={() =>
                                          setGroupAttendanceOffsetByRecordId((current) => ({
                                            ...current,
                                            [group.id]: Math.min(0, creatorAttendanceWindow.clampedOffsetWeeks + 1),
                                          }))
                                        }
                                      >
                                        ▶
                                      </button>
                                    </div>
                                  </td>
                                ) : null}
                                {isPaymentEnabled ? (
                                  <td className="group-attendance-column-cell group-payment-column-cell">
                                    <div className="group-attendance-strip group-payment-strip">
                                      <button
                                        aria-label="Previous payment months"
                                        className="button-secondary small-button"
                                        disabled={!groupPaymentWindow.canGoPrevious}
                                        type="button"
                                        onClick={() =>
                                          setGroupPaymentOffsetByRecordId((current) => ({
                                            ...current,
                                            [group.id]: groupPaymentWindow.clampedOffsetMonths - 1,
                                          }))
                                        }
                                      >
                                        ◀
                                      </button>
                                      <div className="group-attendance-days group-payment-months">
                                        {groupPaymentWindow.months.map((month) => (
                                          <span
                                            className="group-attendance-day group-payment-month"
                                            key={`${creatorRecord.id}-${month.monthKey}`}
                                          >
                                            <span className="group-attendance-day-weekday">{month.monthLabel}</span>
                                            <small>Creator</small>
                                          </span>
                                        ))}
                                      </div>
                                      <button
                                        aria-label="Next payment months"
                                        className="button-secondary small-button"
                                        disabled={!groupPaymentWindow.canGoNext}
                                        type="button"
                                        onClick={() =>
                                          setGroupPaymentOffsetByRecordId((current) => ({
                                            ...current,
                                            [group.id]: groupPaymentWindow.clampedOffsetMonths + 1,
                                          }))
                                        }
                                      >
                                        ▶
                                      </button>
                                    </div>
                                  </td>
                                ) : null}
                              </tr>
                              {memberAndRequestRecords.map((record, index) => {
                                const offsetWeeks = groupAttendanceOffsetByRecordId[group.id] ?? 0;
                                const attendanceWindow = buildGroupAttendanceCalendarWindow(offsetWeeks, group.createdAt);
                                const isMemberAdmin = Boolean(
                                  record.isGroupAdmin
                                  || (group.adminIdentifiers ?? []).some((adminId) => participantIdentifiersMatch(adminId, record.userIdentifier)),
                                );

                                return (
                                  <Fragment key={record.id}>
                                    <tr>
                                      <td>{index + 2}</td>
                                      <td>
                                        <strong>{record.userLabel}</strong>
                                        <span className="assessment-log-detail muted-text">
                                          {formatPhoneNumberForDisplay(record.userIdentifier, { showFullPhoneNumber: true })}
                                        </span>
                                      </td>
                                      <td>
                                        {record.status === "member" ? (
                                          <div className="groups-action-cell">
                                            <div className="inline-actions">
                                              {isGroupCreator ? (
                                                <>
                                                  <button
                                                    className={isMemberAdmin ? "button small-button" : "button-secondary small-button"}
                                                    disabled={isMutating}
                                                    type="button"
                                                    onClick={() => handleToggleGroupMemberAdmin(group.id, record.userIdentifier)}
                                                  >
                                                    {isMemberAdmin ? "Admin" : "Make Admin"}
                                                  </button>
                                                  {isMemberAdmin ? (
                                                    <button
                                                      className="button-secondary small-button"
                                                      disabled={isMutating}
                                                      type="button"
                                                      onClick={() => handleToggleGroupMemberAdmin(group.id, record.userIdentifier)}
                                                    >
                                                      Remove Admin
                                                    </button>
                                                  ) : null}
                                                  <button
                                                    className="button-secondary small-button"
                                                    disabled={isMutating}
                                                    type="button"
                                                    onClick={() => handleRemoveMemberFromGroup(group.id, record.userIdentifier, record.id)}
                                                  >
                                                    Remove
                                                  </button>
                                                </>
                                              ) : (
                                                <span className="status-chip">{isMemberAdmin ? "Admin" : "Member"}</span>
                                              )}
                                            </div>
                                            <span className="assessment-log-detail muted-text">
                                              {formatGroupTimestamp(record.joinedAt ?? record.createdAt)}
                                            </span>
                                          </div>
                                        ) : record.status === "left" ? (
                                          <div className="groups-action-cell">
                                            <span className="status-chip">Left</span>
                                            <span className="assessment-log-detail muted-text">
                                              {formatGroupTimestamp(record.endedAt ?? record.updatedAt)}
                                            </span>
                                          </div>
                                        ) : record.status === "removed" ? (
                                          <div className="groups-action-cell">
                                            <span className="status-chip warning">Removed</span>
                                            <span className="assessment-log-detail muted-text">
                                              {formatGroupTimestamp(record.endedAt ?? record.updatedAt)}
                                            </span>
                                          </div>
                                        ) : record.status === "requested" ? (
                                          <div className="groups-action-cell">
                                            {isGroupCreator ? (
                                              <div className="inline-actions">
                                                <button
                                                  className="button small-button"
                                                  disabled={isMutating}
                                                  type="button"
                                                  onClick={() => handleResolveGroupRequest(record.requestId ?? record.id, "accept")}
                                                >
                                                  Accept
                                                </button>
                                                <button
                                                  className="button-secondary small-button"
                                                  disabled={isMutating}
                                                  type="button"
                                                  onClick={() => handleResolveGroupRequest(record.requestId ?? record.id, "reject")}
                                                >
                                                  Reject
                                                </button>
                                              </div>
                                            ) : (
                                              <span className="status-chip warning">Requested</span>
                                            )}
                                            <span className="assessment-log-detail muted-text">
                                              {formatGroupTimestamp(record.createdAt)}
                                            </span>
                                          </div>
                                        ) : (
                                          <div className="groups-action-cell">
                                            <span className="status-chip warning">Rejected</span>
                                            <span className="assessment-log-detail muted-text">
                                              {formatGroupTimestamp(record.endedAt ?? record.updatedAt)}
                                            </span>
                                          </div>
                                        )}
                                      </td>
                                      {isAttendanceEnabled ? (
                                        <td className="group-attendance-column-cell">
                                          <div className="group-attendance-strip">
                                            <button
                                              aria-label="Previous attendance dates"
                                              className="button-secondary small-button"
                                              disabled={!attendanceWindow.canGoPrevious}
                                              type="button"
                                              onClick={() =>
                                                setGroupAttendanceOffsetByRecordId((current) => ({
                                                  ...current,
                                                  [group.id]: attendanceWindow.clampedOffsetWeeks - 1,
                                                }))
                                              }
                                            >
                                              ◀
                                            </button>
                                            <div className="group-attendance-days">
                                              {attendanceWindow.days.map((day) => {
                                                const { leaveDateKey } = getMemberLeaveCutoffKeys(record);
                                                const isPostLeaveDate = Boolean(leaveDateKey && day.dateKey >= leaveDateKey);
                                                const mark = isPostLeaveDate ? null : (record.attendanceByDateKey?.[day.dateKey] ?? null);
                                                return (
                                                  <button
                                                    className={`group-attendance-day${isPostLeaveDate ? " is-inactive-post-leave" : mark === "present" ? " is-present" : mark === "absent" ? " is-absent" : ""}`}
                                                    disabled={!isGroupCreator || isMutating || isPostLeaveDate}
                                                    key={`${record.id}-${day.dateKey}`}
                                                    type="button"
                                                    onClick={() => {
                                                      if (isPostLeaveDate) return;
                                                      handleCycleGroupMemberAttendance(group.id, record, day.dateKey);
                                                    }}
                                                  >
                                                    <span className="group-attendance-day-weekday">{day.weekdayLabel}</span>
                                                    <small>{day.dateLabel}</small>
                                                    {!isPostLeaveDate && mark === "present" ? (
                                                      <strong className="group-attendance-mark is-tick">✓</strong>
                                                    ) : !isPostLeaveDate && mark === "absent" ? (
                                                      <strong className="group-attendance-mark is-cross">✕</strong>
                                                    ) : null}
                                                  </button>
                                                );
                                              })}
                                            </div>
                                            <button
                                              aria-label="Next attendance dates"
                                              className="button-secondary small-button"
                                              disabled={!attendanceWindow.canGoNext}
                                              type="button"
                                              onClick={() =>
                                                setGroupAttendanceOffsetByRecordId((current) => ({
                                                  ...current,
                                                  [group.id]: Math.min(0, attendanceWindow.clampedOffsetWeeks + 1),
                                                }))
                                              }
                                            >
                                              ▶
                                            </button>
                                          </div>
                                        </td>
                                      ) : null}
                                      {isPaymentEnabled ? (
                                        <td className="group-attendance-column-cell group-payment-column-cell">
                                          <div className="group-attendance-strip group-payment-strip">
                                            <button
                                              aria-label="Previous payment months"
                                              className="button-secondary small-button"
                                              disabled={!groupPaymentWindow.canGoPrevious}
                                              type="button"
                                              onClick={() =>
                                                setGroupPaymentOffsetByRecordId((current) => ({
                                                  ...current,
                                                  [group.id]: groupPaymentWindow.clampedOffsetMonths - 1,
                                                }))
                                              }
                                            >
                                              ◀
                                            </button>
                                            <div className="group-attendance-days group-payment-months">
                                              {groupPaymentWindow.months.map((month) => {
                                                const { leaveMonthKey } = getMemberLeaveCutoffKeys(record);
                                                const isPostLeaveMonth = Boolean(leaveMonthKey && month.monthKey >= leaveMonthKey);
                                                const paidRecord = isPostLeaveMonth ? null : (record.paymentsByMonthKey?.[month.monthKey] ?? null);
                                                const paidDateLabel = paidRecord?.paidAt
                                                  ? new Date(paidRecord.paidAt).toLocaleDateString("en-IN", {
                                                      day: "2-digit",
                                                      month: "short",
                                                    })
                                                  : null;
                                                const isSettledPayment = Boolean(paidRecord) && (paidRecord?.settlementStatus === undefined || paidRecord?.settlementStatus === "settled");
                                                const todayForPayments = new Date();
                                                const currentPaymentMonthKey = `${todayForPayments.getFullYear()}-${String(todayForPayments.getMonth() + 1).padStart(2, "0")}`;
                                                const isPastUnpaid = !paidRecord && !isPostLeaveMonth && month.monthKey < currentPaymentMonthKey;
                                                const paymentCellContent = (
                                                  <>
                                                    <span className="group-attendance-day-weekday">{month.monthLabel}</span>
                                                    <strong>₹{paidRecord ? paidRecord.amountInr : (group.monthlyPaymentAmountInr ?? 0)}</strong>
                                                    {isPostLeaveMonth ? (
                                                      <small>Inactive</small>
                                                    ) : paidRecord ? (
                                                      isSettledPayment ? (
                                                        <strong aria-label="Settled" className="group-payment-indicator is-settled">✓</strong>
                                                      ) : (
                                                        <span aria-label="Processing" className="group-payment-indicator is-processing" role="status" />
                                                      )
                                                    ) : (
                                                      <strong aria-label="Unpaid" className={`group-payment-indicator ${isPastUnpaid ? "is-overdue" : "is-upcoming"}`}>✕</strong>
                                                    )}
                                                  </>
                                                );
                                                return paidRecord ? (
                                                  <button
                                                    className="group-attendance-day group-payment-month is-present"
                                                    key={`${record.id}-${month.monthKey}`}
                                                    title="View payment status"
                                                    type="button"
                                                    onClick={() =>
                                                      setGroupPaymentDetail({
                                                        groupName: group.name,
                                                        memberLabel: record.userLabel,
                                                        monthLabel: month.monthLabel,
                                                        payment: paidRecord,
                                                      })
                                                    }
                                                  >
                                                    {paymentCellContent}
                                                  </button>
                                                ) : (
                                                  <span
                                                    className={`group-attendance-day group-payment-month${isPostLeaveMonth ? " is-inactive-post-leave" : ""}`}
                                                    key={`${record.id}-${month.monthKey}`}
                                                  >
                                                    {paymentCellContent}
                                                  </span>
                                                );
                                              })}
                                            </div>
                                            <button
                                              aria-label="Next payment months"
                                              className="button-secondary small-button"
                                              disabled={!groupPaymentWindow.canGoNext}
                                              type="button"
                                              onClick={() =>
                                                setGroupPaymentOffsetByRecordId((current) => ({
                                                  ...current,
                                                  [group.id]: groupPaymentWindow.clampedOffsetMonths + 1,
                                                }))
                                              }
                                            >
                                              ▶
                                            </button>
                                          </div>
                                        </td>
                                      ) : null}
                                    </tr>
                                  </Fragment>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="muted-text">Click Create Group in the top-right corner to generate your first group table.</p>
                )}
              </section>
            </section>
          ) : (
            <>

      <CollapsibleWorkspaceSection
        eyebrow=""
        isOpen={openSection === "author" || openSection === "question-bank"}
        sectionId="admin-author-questions"
        title="Add Questions"
        onToggle={() => toggleSection("question-bank")}
      >
        <div className="form-stack">
          <div className="field">
            <div className="question-list">
              <div className="field compact-field">
                <label htmlFor="author-pool">Select question pool</label>
                <select
                  className="select-field"
                  id="author-pool"
                  value={authorPoolId}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setAuthorPoolId(nextValue);
                    if (nextValue !== "__create_new_pool__") {
                      setPoolName("");
                    }
                  }}
                >
                  <option value="">Select a pool</option>
                  <option value="__create_new_pool__">Create new pool</option>
                  {pools.map((pool) => (
                    <option key={pool.id} value={pool.id}>
                      {pool.name}
                    </option>
                  ))}
                </select>
              </div>
              {authorPoolId === "__create_new_pool__" ? (
                <div className="role-option role-option-create">
                  <div className="field compact-field">
                    <label htmlFor="pool-name-inline">Create New Pool</label>
                    <input
                      id="pool-name-inline"
                      placeholder="Pool name"
                      maxLength={30}
                      value={poolName}
                      onChange={(event) => setPoolName(event.target.value)}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {poolCreationCapability?.reason ? <p className="muted-text">{poolCreationCapability.reason}</p> : null}
          {poolFeedback ? <p className="muted-text">{poolFeedback}</p> : null}
          {feedback ? <p className="muted-text">{feedback}</p> : null}

          <div className="question-bank-summary">
            <div>
              <strong>OCR import</strong>
            </div>
            <button
              className="button-secondary small-button"
              disabled={!(authorPoolId && authorPoolId !== "__create_new_pool__") && !poolName.trim()}
              type="button"
              onClick={() => setIsOcrImportOpen((currentState) => !currentState)}
            >
              {isOcrImportOpen ? "Hide OCR import" : "Show OCR import"}
            </button>
          </div>

          {!(authorPoolId && authorPoolId !== "__create_new_pool__") && !poolName.trim() ? <p className="muted-text">Select a pool or enter a new pool name to enable OCR import.</p> : null}

          {((authorPoolId && authorPoolId !== "__create_new_pool__") || poolName.trim()) && isOcrImportOpen ? (
            <div className="form-stack import-card">
              <div className="section-head">
                <div>
                  <p className="eyebrow">OCR import</p>
                  <h2 className="section-title">Import, preview, and clean pasted text</h2>
                </div>
                <div className="form-stack">
                  <p className="muted-text">
                    If the questions are on paper or already in text, send the photo or text to AI and use this exact prompt.
                  </p>
                  <div className="field textarea-field">
                    <label htmlFor="meta-ai-prompt">AI prompt</label>
                    <textarea
                      id="meta-ai-prompt"
                      readOnly
                      value={AI_OCR_PROMPT}
                    />
                  </div>
                </div>
              </div>

              <div className="field textarea-field">
                <label htmlFor="import-text">OCR text</label>
                <textarea
                  id="import-text"
                  placeholder={AI_OCR_EXAMPLE}
                  value={importText}
                  onChange={(event) => setImportText(event.target.value)}
                />
              </div>

              {importFeedback ? <p className="muted-text">{importFeedback}</p> : null}
              <div className="inline-actions">
                <button className="button" disabled={isImporting || isMutating} type="button" onClick={handlePreviewImport}>
                  Preview import
                </button>
                <button
                  className="button-secondary"
                  disabled={!importPreview?.validCount || isMutating}
                  type="button"
                  onClick={handleCommitImport}
                >
                  Import valid questions
                </button>
                <button
                  className="button-secondary"
                  disabled={!importPreview?.validCount || isMutating}
                  type="button"
                  onClick={handleKeepValidBlocks}
                >
                  Keep valid blocks only
                </button>
              </div>

              {importPreview ? (
                <div className="import-preview-list">
                  <div className="import-summary">
                    <strong>{importPreview.validCount}</strong>
                    <span>valid</span>
                    <strong>{importPreview.invalidCount}</strong>
                    <span>need fixes</span>
                    <strong>{importPreview.totalCount}</strong>
                    <span>total blocks</span>
                  </div>

                  {importPreview.candidates.map((candidate, index) => (
                    <article className="question-card" key={candidate.id}>
                      <div className="question-head">
                        <strong>Imported block {index + 1}</strong>
                        <span className={candidate.valid ? "status-chip success" : "status-chip warning"}>
                          {candidate.valid ? "Ready" : "Needs cleanup"}
                        </span>
                      </div>
                      <p>{candidate.draft.prompt || "Prompt missing"}</p>
                      {candidate.draft.options.length ? (
                        <ol className="question-options">
                          {candidate.draft.options.map((option, optionIndex) => (
                            <li key={`${candidate.id}-${optionIndex}`}>
                              {option}
                              {(candidate.draft.correctOptionIndexes ?? [candidate.draft.correctOptionIndex]).includes(optionIndex) ? " (correct)" : ""}
                            </li>
                          ))}
                        </ol>
                      ) : null}
                      {candidate.issues.length ? (
                        <ul className="issue-list">
                          {candidate.issues.map((issue, issueIndex) => (
                            <li key={`${candidate.id}-issue-${issueIndex}`}>{issue.message}</li>
                          ))}
                        </ul>
                      ) : null}
                    </article>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </CollapsibleWorkspaceSection>

      {openSection === "question-bank" ? (
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setOpenSection("history")}>
          <div aria-labelledby="test-questions-drawer-title" className="apportion-floating-drawer panel" role="dialog" onClick={(event) => event.stopPropagation()}>
            <div className="workspace-overflow-head">
              <h2 id="test-questions-drawer-title">Question Pool</h2>
              <FloatingWindowCloseButton label="Close Question Pool" onClick={() => setOpenSection("history")} />
            </div>
        {isLoading ? (
          <div className="empty-state">
            <p className="muted-text">Loading the shared admin bank...</p>
          </div>
        ) : questions.length ? (
          <div className="form-stack">
            <div className="pool-filter-grid">
              {pools.map((pool) => {
                const questionCount = questions.filter((question) => question.poolIds.includes(pool.id)).length;
                const shareSummary = pool.isShared
                  ? "Shared with you"
                  : pool.sharedWithIdentifiers.length
                    ? `Shared with ${pool.sharedWithIdentifiers.length} user${pool.sharedWithIdentifiers.length === 1 ? "" : "s"}`
                    : null;

                return (
                  <button
                    className={`pool-filter-card${selectedQuestionBankPoolId === pool.id ? " is-active" : ""}`}
                    key={pool.id}
                    type="button"
                    onClick={() => {
                      setSelectedQuestionBankPoolId(pool.id);
                      setPoolRenameName(pool.name);
                      setIsPoolNameEditing(false);
                      setPoolFeedback(null);
                      setIsEditingQuestionPool(false);
                      setPoolQuestionDrafts({});
                    }}
                  >
                    <strong>{pool.name}</strong>
                    <span>
                      {questionCount} question{questionCount === 1 ? "" : "s"}
                      {shareSummary ? ` · ${shareSummary}` : ""}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedQuestionBankPool ? (
              <div className="question-bank-summary question-pool-organized-summary">
                <div className="question-pool-top-header">
                  <div className="question-pool-name-box-wrap">
                    <input
                      aria-label="Pool name"
                      className={`question-pool-prominent-name-input${isPoolNameEditing ? " is-editing" : ""}`}
                      id="pool-rename-name"
                      maxLength={poolRenameName === selectedQuestionBankPool.name ? Math.max(30, poolRenameName.length) : 30}
                      readOnly={!selectedQuestionBankPool.canManage || !isPoolNameEditing}
                      ref={poolRenameInputRef}
                      type="text"
                      value={selectedQuestionBankPool.canManage ? poolRenameName : selectedQuestionBankPool.name}
                      onChange={(event) => {
                        if (!isPoolNameEditing) return;
                        setPoolRenameName(event.target.value);
                      }}
                    />
                    {selectedQuestionBankPool.description ? (
                      <p className="muted-text question-bank-summary-copy">
                        {selectedQuestionBankPool.description}
                      </p>
                    ) : null}
                    {selectedQuestionBankPool.isShared || duplicateQuestionGroups.length ? (
                      <div className="inline-actions question-bank-summary-chips">
                        {selectedQuestionBankPool.isShared ? (
                          <span className="status-chip">Shared with you</span>
                        ) : null}
                        {duplicateQuestionGroups.length ? (
                          <span className="status-chip warning">
                            {duplicateQuestionGroups.length} duplicate set{duplicateQuestionGroups.length === 1 ? "" : "s"}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  {selectedQuestionBankPool.canManage ? (
                    <div className="inline-actions question-pool-top-right-actions">
                      <button
                        className="button-secondary small-button"
                        disabled={
                          isMutating
                          || (isPoolNameEditing
                            && (!poolRenameName.trim() || poolRenameName.trim() === selectedQuestionBankPool.name))
                        }
                        type="button"
                        onClick={handleRenamePool}
                      >
                        Rename
                      </button>
                      <button
                        aria-label="Delete pool"
                        className="button-secondary small-button icon-button"
                        disabled={isMutating}
                        title="Delete pool"
                        type="button"
                        onClick={handleDeletePool}
                      >
                        <Trash2 aria-hidden="true" size={16} />
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="inline-actions question-pool-action-toolbar">
                  {selectedQuestionBankPool.canManage ? (
                    <button
                      className="button-secondary small-button"
                      disabled={isMutating || !filteredQuestionBankQuestions.some((question) => question.canManage)}
                      type="button"
                      onClick={() => (isEditingQuestionPool ? handleCancelEditingQuestionPool() : handleStartEditingQuestionPool())}
                    >
                      {isEditingQuestionPool ? "Cancel" : "Edit"}
                    </button>
                  ) : null}
                  <button
                    className="button-secondary small-button"
                    disabled={!filteredQuestionBankQuestions.length}
                    type="button"
                    onClick={() => handleCopyQuestionsForBulkEdit(filteredQuestionBankQuestions)}
                  >
                    Copy all questions
                  </button>
                  {selectedQuestionBankPool.canManage ? (
                    <button
                      className="button-secondary small-button"
                      disabled={!removableDuplicateQuestionIds.length || isMutating}
                      type="button"
                      onClick={() => handleDeleteSelectedQuestions(removableDuplicateQuestionIds)}
                    >
                      Remove duplicates
                    </button>
                  ) : null}
                </div>

                <div className="inline-actions question-pool-counters-row">
                  <label className="radio-chip">
                    <input
                      checked={areAllVisibleQuestionsSelected}
                      disabled={!filteredQuestionBankQuestionIds.length}
                      type="checkbox"
                      onChange={() => handleToggleSelectAllQuestions(filteredQuestionBankQuestionIds)}
                    />
                    Select all
                  </label>
                  {selectedQuestionBankPool.canManage ? (
                    <button
                      className="button-secondary small-button"
                      disabled={!selectedVisibleQuestionIds.length || isMutating}
                      type="button"
                      onClick={() => handleDeleteSelectedQuestions(selectedVisibleQuestionIds)}
                    >
                      Remove selected
                    </button>
                  ) : null}
                  <span className="status-chip success">
                    {filteredQuestionBankQuestions.length} visible
                  </span>
                </div>
              </div>
            ) : (
              <div className="empty-state compact-empty-state">
                <p className="muted-text">Select a pool to see only the questions assigned to it.</p>
              </div>
            )}

            {poolFeedback ? <p className="muted-text">{poolFeedback}</p> : null}

            {selectedQuestionBankPool ? (
              <div className="question-card question-bank-share-panel">
                <div className="question-bank-share-panel-head">
                  <div>
                    <strong>Share question pool</strong>
                    {!selectedQuestionBankPool.canManage ? (
                      <p className="muted-text question-bank-summary-copy">
                        This pool was shared with you. Only the owner can change sharing.
                      </p>
                    ) : null}
                  </div>
                  {selectedQuestionBankPool.sharedWithIdentifiers.length > 0 ? (
                    <span className="status-chip">
                      {selectedQuestionBankPool.sharedWithIdentifiers.length} shared
                    </span>
                  ) : null}
                </div>

                {selectedQuestionBankPool.sharedWithIdentifiers.length ? (
                  <div className="question-bank-share-chip-row">
                    {selectedQuestionBankPool.sharedWithIdentifiers.map((identifier) => (
                      <button
                        className="button-secondary small-button"
                        disabled={!selectedQuestionBankPool.canManage || isMutating}
                        key={`${selectedQuestionBankPool.id}-${identifier}`}
                        type="button"
                        onClick={() => handleTogglePoolShareIdentifier(identifier)}
                      >
                        {formatParticipantName(identifier, participants, isSuperAdmin)}
                        {selectedQuestionBankPool.canManage ? " Remove" : ""}
                      </button>
                    ))}
                  </div>
                ) : null}

                {selectedQuestionBankPool.canManage ? (
                  <div className="form-stack">
                    <div className="field">
                      <label htmlFor="pool-share-search">Search users to share with</label>
                      <input
                        id="pool-share-search"
                        placeholder="Enter the full phone number"
                        value={poolShareSearch}
                        onChange={(event) => setPoolShareSearch(event.target.value)}
                      />
                    </div>

                    <div className="question-bank-share-chip-row">
                      {poolShareSearch.trim() && filteredShareableParticipants.length ? (
                        filteredShareableParticipants.map((participant) => {
                          const isShared = selectedQuestionBankPool.sharedWithIdentifiers.some((identifier) =>
                            participantIdentifiersMatch(identifier, participant.identifier),
                          );

                          return (
                            <button
                              className={isShared ? "button small-button" : "button-secondary small-button"}
                              disabled={isMutating}
                              key={participant.id}
                              type="button"
                              onClick={() => handleTogglePoolShareIdentifier(participant.identifier)}
                            >
                              {formatParticipantName(participant.identifier, participants, isSuperAdmin)}
                            </button>
                          );
                        })
                      ) : poolShareSearch.trim() ? (
                        <p className="muted-text">No matching users found.</p>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {selectedQuestionBankPoolId && duplicateQuestionGroups.length ? (
              <div className="duplicate-group-list">
                {duplicateQuestionGroups.map((duplicateGroup, groupIndex) => {
                  const duplicatePositions = duplicateGroup.questions
                    .map((question) => `Q${questionBankQuestionPositionById.get(question.id)}`)
                    .join(", ");
                  const removableDuplicateIds = duplicateGroup.questions
                    .slice(1)
                    .filter((question) => question.canManage)
                    .map((question) => question.id);

                  return (
                    <article className="question-card duplicate-group-card" key={duplicateGroup.signature}>
                      <div className="question-bank-share-panel-head">
                        <strong>Duplicate set {groupIndex + 1}</strong>
                        <span className="status-chip warning">
                          {duplicateGroup.questions.length} copies
                        </span>
                      </div>
                      <p className="compact-question-prompt">{duplicateGroup.questions[0]?.prompt}</p>
                      <p className="muted-text compact-question-meta">Found at {duplicatePositions}</p>
                      <div className="inline-actions">
                        <button
                          className="button-secondary small-button"
                          disabled={!removableDuplicateIds.length || isMutating}
                          type="button"
                          onClick={() => handleDeleteSelectedQuestions(removableDuplicateIds)}
                        >
                          Keep first, remove others
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : null}

            {selectedQuestionBankPoolId && filteredQuestionBankQuestions.length ? (
              <div className="form-stack">
                {isEditingQuestionPool ? (
                  <div className="field question-image-upload-field bulk-photo-upload">
                    <label htmlFor="bulk-question-photos">Bulk upload photos (compressed automatically)</label>
                    <input
                      accept="image/*"
                      disabled={isUploadingBulkPhotos}
                      id="bulk-question-photos"
                      multiple
                      type="file"
                      onChange={(event) => {
                        void handleBulkPhotoSelect(event.target.files);
                        event.target.value = "";
                      }}
                    />
                    <p className="muted-text">
                      {isUploadingBulkPhotos
                        ? "Processing photos…"
                        : bulkQuestionPhotos.length
                          ? `${bulkQuestionPhotos.length} photo${bulkQuestionPhotos.length === 1 ? "" : "s"} available in each question's Photo dropdown.`
                          : "Upload once, then pick a photo from the dropdown on each question."}
                    </p>
                  </div>
                ) : null}
                <div className="question-bank-grid">
                  {filteredQuestionBankQuestions.map((question, index) => {
                    const duplicateGroup = duplicateQuestionGroupByQuestionId.get(question.id);
                    const duplicatePositions = duplicateGroup
                      ? duplicateGroup.questions
                          .filter((entry) => entry.id !== question.id)
                          .map((entry) => `Q${questionBankQuestionPositionById.get(entry.id)}`)
                          .join(", ")
                      : "";
                    const removableDuplicateIds = duplicateGroup
                      ? duplicateGroup.questions
                          .filter((entry) => entry.id !== question.id && entry.canManage)
                          .map((entry) => entry.id)
                      : [];
                    const activePoolDraft = isEditingQuestionPool ? poolQuestionDrafts[question.id] : null;

                    return (
                    <article
                      className={`question-card compact-question-card${duplicateGroup ? " is-duplicate" : ""}`}
                      key={question.id}
                    >
                      <div className="question-head compact-question-head">
                        <div className="inline-actions">
                          <label className="radio-chip">
                            <input
                              checked={selectedQuestionIds.includes(question.id)}
                              disabled={!question.canManage}
                              type="checkbox"
                              onChange={() => toggleQuestionSelection(question.id)}
                            />
                            {`Q${index + 1}`}
                          </label>
                        </div>
                        <div className="inline-actions question-card-top-right-actions">
                          {question.canManage ? (
                            <button
                              className={question.isTaggedIncorrect ? "button small-button" : "button-secondary small-button"}
                              disabled={isMutating}
                              type="button"
                              onClick={() => handleToggleQuestionTag(question.id, !question.isTaggedIncorrect)}
                            >
                              {question.isTaggedIncorrect ? "Untag" : "Tag"}
                            </button>
                          ) : null}
                          <button
                            aria-label="Remove question"
                            className="button-secondary small-button question-remove-cross-button"
                            disabled={isMutating || !question.canManage}
                            type="button"
                            onClick={() => handleDeleteQuestion(question.id)}
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                      {question.isTaggedIncorrect ? (
                        <div className="question-tag-description-banner">
                          <span className="status-chip warning">Tagged</span>
                          {question.tagDescription ? (
                            <span className="question-tag-description-text">{question.tagDescription}</span>
                          ) : null}
                        </div>
                      ) : null}
                      {duplicateGroup || question.isShared ? (
                        <div className="duplicate-question-banner">
                          {duplicateGroup ? (
                            <>
                              <div className="inline-actions">
                                <span className="status-chip warning">
                                  Duplicate with {duplicateGroup.questions.length - 1} other question{duplicateGroup.questions.length === 2 ? "" : "s"}
                                </span>
                                {!question.canManage ? <span className="status-chip">Read-only</span> : null}
                              </div>
                              <p className="muted-text compact-question-meta">
                                Matches {duplicatePositions}. Keep one copy and remove the rest.
                              </p>
                              {question.canManage ? (
                                <div className="inline-actions">
                                                                <button
                                    className="button-secondary small-button"
                                    disabled={!removableDuplicateIds.length || isMutating}
                                    type="button"
                                    onClick={() => handleDeleteSelectedQuestions(removableDuplicateIds)}
                                  >
                                    Keep this, remove others
                                  </button>
                                </div>
                              ) : null}
                            </>
                          ) : (
                            <span className="status-chip">Shared question</span>
                          )}
                        </div>
                      ) : null}
                      {activePoolDraft ? (
                        <div className="form-stack">
                          <div className="field textarea-field">
                            <label htmlFor={`edit-question-${question.id}`}>Question</label>
                            <textarea
                              id={`edit-question-${question.id}`}
                              value={activePoolDraft.prompt}
                              onChange={(event) =>
                                setPoolQuestionDrafts((currentDrafts) => {
                                  const currentDraft = currentDrafts[question.id];
                                  if (!currentDraft) return currentDrafts;
                                  return {
                                    ...currentDrafts,
                                    [question.id]: {
                                      ...currentDraft,
                                      prompt: event.target.value,
                                    },
                                  };
                                })
                              }
                            />
                          </div>

                          <div className="field question-image-upload-field">
                            <label htmlFor={`edit-question-photo-${question.id}`}>Photo</label>
                            {(() => {
                              const matchedPhoto = bulkQuestionPhotos.find((photo) => photo.dataUrl === activePoolDraft.imageDataUrl);
                              const selectedPhotoValue = matchedPhoto?.id ?? (activePoolDraft.imageDataUrl ? "__current" : "");

                              return (
                                <select
                                  id={`edit-question-photo-${question.id}`}
                                  value={selectedPhotoValue}
                                  onChange={(event) => {
                                    if (event.target.value !== "__current") {
                                      handlePoolQuestionPhotoChoice(question.id, event.target.value);
                                    }
                                  }}
                                >
                                  <option value="">No photo</option>
                                  {selectedPhotoValue === "__current" ? <option value="__current">Current photo</option> : null}
                                  {bulkQuestionPhotos.map((photo) => (
                                    <option key={photo.id} value={photo.id}>{photo.name}</option>
                                  ))}
                                </select>
                              );
                            })()}
                            {activePoolDraft.imageDataUrl ? (
                              <div className="question-image-container">
                                <img
                                  alt={`Preview for question ${index + 1}`}
                                  className="question-illustration-image"
                                  src={activePoolDraft.imageDataUrl}
                                />
                              </div>
                            ) : null}
                          </div>

                          <div className="field">
                            <label htmlFor={`edit-question-type-${question.id}`}>Question type</label>
                            <select
                              id={`edit-question-type-${question.id}`}
                              value={activePoolDraft.questionType === "ordering" ? "ordering" : "objective"}
                              onChange={(event) => handlePoolQuestionTypeChange(question.id, event.target.value === "ordering" ? "ordering" : "objective")}
                            >
                              <option value="objective">Objective</option>
                              <option value="ordering">Ordering</option>
                            </select>
                            <p className="muted-text">
                              {activePoolDraft.questionType === "ordering"
                                ? "List the options in the correct order. Participants see them shuffled and arrange them."
                                : "Tick every correct option. More than one correct option makes it a multiple-answer question."}
                            </p>
                          </div>

                          <div className="option-list">
                            {activePoolDraft.options.map((option, optionIndex) => (
                              <div className="option-editor" key={`${question.id}-edit-option-${optionIndex}`}>
                                <div className="field">
                                  <label htmlFor={`${question.id}-edit-option-${optionIndex}`}>
                                    {activePoolDraft.questionType === "ordering" ? `Position ${optionIndex + 1}` : `Option ${optionIndex + 1}`}
                                  </label>
                                  <input
                                    id={`${question.id}-edit-option-${optionIndex}`}
                                    value={option}
                                    onChange={(event) => updatePoolQuestionOption(question.id, optionIndex, event.target.value)}
                                  />
                                </div>
                                {activePoolDraft.questionType === "ordering" ? (
                                  <div className="inline-actions">
                                    <button
                                      aria-label={`Move option ${optionIndex + 1} up`}
                                      className="button-secondary small-button"
                                      disabled={optionIndex === 0}
                                      type="button"
                                      onClick={() => handlePoolQuestionMoveOption(question.id, optionIndex, -1)}
                                    >
                                      ↑
                                    </button>
                                    <button
                                      aria-label={`Move option ${optionIndex + 1} down`}
                                      className="button-secondary small-button"
                                      disabled={optionIndex === activePoolDraft.options.length - 1}
                                      type="button"
                                      onClick={() => handlePoolQuestionMoveOption(question.id, optionIndex, 1)}
                                    >
                                      ↓
                                    </button>
                                  </div>
                                ) : (
                                  <label className="radio-chip">
                                    <input
                                      checked={(activePoolDraft.correctOptionIndexes ?? [activePoolDraft.correctOptionIndex]).includes(optionIndex)}
                                      name={`edit-correct-option-${question.id}`}
                                      type="checkbox"
                                      onChange={() => handlePoolQuestionToggleCorrect(question.id, optionIndex)}
                                    />
                                    Correct
                                  </label>
                                )}
                                {activePoolDraft.options.length > MIN_OPTION_COUNT ? (
                                  <button
                                    aria-label={`Remove option ${optionIndex + 1}`}
                                    className="button-secondary small-button"
                                    type="button"
                                    onClick={() => handlePoolQuestionRemoveOption(question.id, optionIndex)}
                                  >
                                    ✕
                                  </button>
                                ) : null}
                              </div>
                            ))}
                            {activePoolDraft.options.length < MAX_OPTION_COUNT ? (
                              <button
                                aria-label="Add another option"
                                className="button-secondary small-button add-option-button"
                                type="button"
                                onClick={() => handlePoolQuestionAddOption(question.id)}
                              >
                                +
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="compact-question-prompt">{question.prompt}</p>
                          {question.imageDataUrl ? (
                            <div className="question-image-container">
                              <img
                                alt={`Question ${index + 1} illustration`}
                                className="question-illustration-image"
                                loading="lazy"
                                src={question.imageDataUrl}
                              />
                            </div>
                          ) : null}
                          {getQuestionType(question) === "ordering" ? (
                            <p className="muted-text compact-question-meta">Ordering question · options are listed in the correct order</p>
                          ) : getCorrectOptionIndexes(question).length > 1 ? (
                            <p className="muted-text compact-question-meta">Multiple correct answers</p>
                          ) : null}
                          <ol className="question-options compact-question-options">
                            {question.options.map((option, optionIndex) => (
                              <li key={`${question.id}-${optionIndex}`}>
                                {option}
                                {getQuestionType(question) !== "ordering" && getCorrectOptionIndexes(question).includes(optionIndex) ? " (correct)" : ""}
                              </li>
                            ))}
                          </ol>
                        </>
                      )}
                      <p className="muted-text compact-question-meta">
                        {question.source} · {formatShortDate(question.createdAt)}
                      </p>
                    </article>
                  );})}
                </div>
                {isEditingQuestionPool ? (
                  <div className="inline-actions question-pool-bulk-save-bar">
                    <button
                      className="button"
                      disabled={isMutating}
                      type="button"
                      onClick={handleSaveEditedQuestionPool}
                    >
                      Save
                    </button>
                    <button
                      className="button-secondary"
                      disabled={isMutating}
                      type="button"
                      onClick={handleCancelEditingQuestionPool}
                    >
                      Cancel
                    </button>
                  </div>
                ) : null}
              </div>
            ) : selectedQuestionBankPoolId ? (
              <div className="empty-state compact-empty-state">
                <p className="muted-text">No questions are assigned to this pool yet.</p>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="empty-state">
            <p className="muted-text">
              No questions yet. Add your first question above, load the sample set, or import OCR text.
            </p>
          </div>
        )}
          </div>
        </div>
      ) : null}

      {openSection === "schedule" ? (
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setOpenSection("history")}>
          <div aria-labelledby="schedule-test-drawer-title" className={`apportion-floating-drawer panel${isTestAddQuestionOpen ? " is-question-authoring" : ""}`} role="dialog" onClick={(event) => event.stopPropagation()}>
            <div className="workspace-overflow-head">
              <h2 id="schedule-test-drawer-title">{isTestAddQuestionOpen ? "Add Question" : editingScheduledTestId ? "Edit Test" : "Schedule Assessment"}</h2>
              <FloatingWindowCloseButton label="Close Schedule Test" onClick={() => setOpenSection("history")} />
            </div>
        <div className="form-stack">
          <CollapsibleWorkspaceSection
            eyebrow=""
            hideToggle
            isOpen={isTestAddQuestionOpen}
            sectionId="admin-schedule-test-add-questions"
            title="Add Questions"
            onToggle={() => setIsTestAddQuestionOpen((current) => !current)}
          >
            <div className="form-stack">
              <div className="inline-actions">
                <button className="button-secondary small-button" type="button" onClick={() => handleMenuSectionSelection("question-bank")}>Question Pool</button>
              </div>
              <div className="field">
                <div className="question-list">
                  <div className="field compact-field">
                    <label htmlFor="author-pool">Select question pool</label>
                    <select
                      className="select-field"
                      id="author-pool"
                      value={authorPoolId}
                      onChange={(event) => {
                        const nextValue = event.target.value;
                        setAuthorPoolId(nextValue);
                        if (nextValue !== "__create_new_pool__") {
                          setPoolName("");
                        }
                      }}
                    >
                      <option value="">Select a pool</option>
                      <option value="__create_new_pool__">Create new pool</option>
                      {pools.map((pool) => (
                        <option key={pool.id} value={pool.id}>
                          {pool.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {authorPoolId === "__create_new_pool__" ? (
                    <div className="role-option role-option-create">
                      <div className="field compact-field">
                        <label htmlFor="pool-name-inline">Create New Pool</label>
                        <input
                          id="pool-name-inline"
                          placeholder="Pool name"
                          maxLength={30}
                          value={poolName}
                          onChange={(event) => setPoolName(event.target.value)}
                        />
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>

              {poolCreationCapability?.reason ? <p className="muted-text">{poolCreationCapability.reason}</p> : null}
              {poolFeedback ? <p className="muted-text">{poolFeedback}</p> : null}
              {feedback ? <p className="muted-text">{feedback}</p> : null}

              <div className="question-bank-summary">
                <div>
                  <strong>OCR import</strong>
                </div>
                <button
                  className="button-secondary small-button"
                  disabled={!(authorPoolId && authorPoolId !== "__create_new_pool__") && !poolName.trim()}
                  type="button"
                  onClick={() => setIsOcrImportOpen((currentState) => !currentState)}
                >
                  {isOcrImportOpen ? "Hide OCR import" : "Show OCR import"}
                </button>
              </div>

              {!(authorPoolId && authorPoolId !== "__create_new_pool__") && !poolName.trim() ? <p className="muted-text">Select a pool or enter a new pool name to enable OCR import.</p> : null}

              {((authorPoolId && authorPoolId !== "__create_new_pool__") || poolName.trim()) && isOcrImportOpen ? (
                <div className="form-stack import-card">
                  <div className="section-head">
                    <div>
                      <p className="eyebrow">OCR import</p>
                      <h2 className="section-title">Import, preview, and clean pasted text</h2>
                    </div>
                    <div className="form-stack">
                      <p className="muted-text">
                        If the questions are on paper or already in text, send the photo or text to AI and use this exact prompt.
                      </p>
                      <div className="field textarea-field">
                        <label htmlFor="meta-ai-prompt">AI prompt</label>
                        <textarea
                          id="meta-ai-prompt"
                          readOnly
                          value={AI_OCR_PROMPT}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="field textarea-field">
                    <label htmlFor="import-text">OCR text</label>
                    <textarea
                      id="import-text"
                      placeholder={AI_OCR_EXAMPLE}
                      value={importText}
                      onChange={(event) => setImportText(event.target.value)}
                    />
                  </div>

                  {importFeedback ? <p className="muted-text">{importFeedback}</p> : null}
                  <div className="inline-actions">
                    <button className="button" disabled={isImporting || isMutating} type="button" onClick={handlePreviewImport}>
                      Preview import
                    </button>
                    <button
                      className="button-secondary"
                      disabled={!importPreview?.validCount || isMutating}
                      type="button"
                      onClick={handleCommitImport}
                    >
                      Import valid questions
                    </button>
                    <button
                      className="button-secondary"
                      disabled={!importPreview?.validCount || isMutating}
                      type="button"
                      onClick={handleKeepValidBlocks}
                    >
                      Keep valid blocks only
                    </button>
                  </div>

                  {importPreview ? (
                    <div className="import-preview-list">
                      <div className="import-summary">
                        <strong>{importPreview.validCount}</strong>
                        <span>valid</span>
                        <strong>{importPreview.invalidCount}</strong>
                        <span>need fixes</span>
                        <strong>{importPreview.totalCount}</strong>
                        <span>total blocks</span>
                      </div>

                      {importPreview.candidates.map((candidate, index) => (
                        <article className="question-card" key={candidate.id}>
                          <div className="question-head">
                            <strong>Imported block {index + 1}</strong>
                            <span className={candidate.valid ? "status-chip success" : "status-chip warning"}>
                              {candidate.valid ? "Ready" : "Needs cleanup"}
                            </span>
                          </div>
                          <p>{candidate.draft.prompt || "Prompt missing"}</p>
                          {candidate.draft.options.length ? (
                            <ol className="question-options">
                              {candidate.draft.options.map((option, optionIndex) => (
                                <li key={`${candidate.id}-${optionIndex}`}>
                                  {option}
                                  {(candidate.draft.correctOptionIndexes ?? [candidate.draft.correctOptionIndex]).includes(optionIndex) ? " (correct)" : ""}
                                </li>
                              ))}
                            </ol>
                          ) : null}
                          {candidate.issues.length ? (
                            <ul className="issue-list">
                              {candidate.issues.map((issue, issueIndex) => (
                                <li key={`${candidate.id}-issue-${issueIndex}`}>{issue.message}</li>
                              ))}
                            </ul>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </CollapsibleWorkspaceSection>

          {!editingScheduledTestId ? (
            <div className="field">
              <div aria-label="Assessment type" className="business-choice-row" role="group">
                {(["instant", "rapid", "standard"] as const).map((mode) => <button
                  aria-pressed={mode === "rapid" ? isGameMode : !isGameMode && assessmentKind === mode}
                  className="business-choice-button"
                  key={mode}
                  type="button"
                  onClick={() => {
                    setIsGameMode(mode === "rapid");
                    setAssessmentKind(mode === "instant" ? "instant" : "standard");
                    setScheduleQuestionCount("20");
                    setSchedulePoolId("");
                    setScheduleParticipantGroupIds([]);
                    setScheduleParticipantIds([]);
                    setScheduleRepeatMode("none");
                    setScheduleRepeats(false);
                  }}
                >{mode === "instant" ? "Instant" : mode === "rapid" ? "Rapid" : "Test"}</button>)}
              </div>
              {isGameMode ? <p className="muted-text">Overall Points: <strong>{overallGamePoints}</strong></p> : null}
            </div>
          ) : null}

          <div className="field">
            <label htmlFor="schedule-title">Topic or purpose</label>
            <input
              id="schedule-title"
              placeholder="Weekly revision test"
              maxLength={editingScheduledTest && scheduleTitle === editingScheduledTest.title ? Math.max(30, scheduleTitle.length) : 30}
              value={scheduleTitle}
              onChange={(event) => setScheduleTitle(event.target.value)}
            />
          </div>

          {!isGameMode ? <><div className="field-row">
            {assessmentKind === "standard" ? <div className="field">
              <label htmlFor="schedule-starts-at">Test date and time</label>
              <input
                className="date-time-input"
                id="schedule-starts-at"
                type="datetime-local"
                value={scheduleStartsAtInput}
                onChange={(event) => setScheduleStartsAtInput(event.target.value)}
              />
            </div> : null}
            <div className="field">
              <span className="field-label" id="schedule-duration-label">Duration in minutes</span>
              <div aria-labelledby="schedule-duration-label" className="business-choice-row" id="schedule-duration" role="group">
                {editingScheduledTest && ![5, 10, 20, 30, 60].includes(editingScheduledTest.durationMinutes) ? (
                  <button
                    aria-pressed={scheduleDurationMinutes === String(editingScheduledTest.durationMinutes)}
                    className="business-choice-button"
                    type="button"
                    onClick={() => setScheduleDurationMinutes(String(editingScheduledTest.durationMinutes))}
                  >
                    {editingScheduledTest.durationMinutes} min (existing)
                  </button>
                ) : null}
                {[5, 10, 20, 30, 60].map((duration) => (
                  <button
                    aria-pressed={scheduleDurationMinutes === String(duration)}
                    className="business-choice-button"
                    key={duration}
                    type="button"
                    onClick={() => setScheduleDurationMinutes(String(duration))}
                  >
                    {duration} min
                  </button>
                ))}
              </div>
            </div>
          </div>

          {assessmentKind === "standard" ? <div className="field">
            {!editingScheduledTestId ? <>
              <div className="field-row">
                <div className="field grow-field">
                  <span className="field-label">Repeat once every</span>
                  <div aria-label="Repeat assessment" className="business-choice-row" role="group">
                    {TEST_REPEAT_MODE_OPTIONS.map((option) => {
                      const isSelected = scheduleRepeatMode === option.value;
                      return (
                        <button
                          aria-pressed={isSelected}
                          className="business-choice-button"
                          key={option.value}
                          type="button"
                          onClick={() => {
                            if (isSelected) {
                              setScheduleRepeats(false);
                              setScheduleRepeatMode("none");
                              setScheduleRepeatInstanceCount("1");
                            } else {
                              setScheduleRepeats(true);
                              setScheduleRepeatMode(option.value);
                            }
                          }}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="schedule-repeat-instances">Instances</label>
                  <select
                    className="select-field"
                    disabled={Boolean(editingScheduledTestId)}
                    id="schedule-repeat-instances"
                    value={scheduleRepeatInstanceCount}
                    onChange={(event) => {
                      const nextCount = event.target.value;
                      setScheduleRepeatInstanceCount(nextCount);
                      if (Number(nextCount) > 1 && scheduleRepeatMode === "none") {
                        setScheduleRepeats(true);
                        setScheduleRepeatMode("weekly");
                      }
                    }}
                  >
                    {TEST_REPEAT_INSTANCE_OPTIONS.map((count) => (
                      <option key={count} value={String(count)}>
                        {count}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </> : null}
            {!editingScheduledTestId && scheduleRepeatMode !== "none" ? (
              <div className="question-card nested-card">
                <div className="question-head">
                  <strong>Schedule preview</strong>
                  <span className="status-chip success">{schedulePreviewInputs.length} {schedulePreviewInputs.length === 1 ? "test" : "tests"}</span>
                </div>
                <ol className="question-options compact-question-options">
                  {schedulePreviewInputs.map((previewInput, previewIndex) => {
                    const previewDate = new Date(previewInput);

                    return (
                      <li key={`${previewInput}-${previewIndex}`}>
                        {Number.isNaN(previewDate.getTime())
                          ? "Choose a valid test date and time."
                          : formatShortDateTime(previewDate.toISOString())}
                      </li>
                    );
                  })}
                </ol>
              </div>
            ) : null}
          </div> : null}</> : null}

          <div className="field-row">
            <div className="field grow-field">
              <label htmlFor="schedule-pool">Question pool</label>
              <select
                className="select-field"
                id="schedule-pool"
                value={schedulePoolId}
                onChange={(event) => setSchedulePoolId(event.target.value)}
              >
                <option value="">Select a pool</option>
                {eligibleSchedulePools.map((pool) => (
                  <option key={pool.id} value={pool.id}>
                    {pool.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <span className="field-label" id="schedule-count-label">Number of questions</span>
              <div aria-labelledby="schedule-count-label" className="business-choice-row" id="schedule-count" role="group">
                {editingScheduledTest && ![20, 40, 60, 100, 200].includes(editingScheduledTest.questionCount) ? (
                  <button
                    aria-pressed={(isGameMode ? "20" : scheduleQuestionCount) === String(editingScheduledTest.questionCount)}
                    className="business-choice-button"
                    disabled={isGameMode}
                    type="button"
                    onClick={() => {
                      const nextCount = editingScheduledTest.questionCount;
                      setScheduleQuestionCount(String(nextCount));
                      setSchedulePoolId((currentPoolId) => {
                        if (!currentPoolId) return "";
                        const currentPool = pools.find((pool) => pool.id === currentPoolId);
                        if (currentPool && (currentPool.questionIds.length >= nextCount || currentPool.id === editingScheduledTest.poolId)) {
                          return currentPoolId;
                        }
                        return "";
                      });
                    }}
                  >
                    {editingScheduledTest.questionCount} (existing)
                  </button>
                ) : null}
                {[20, 40, 60, 100, 200].map((count) => (
                  <button
                    aria-pressed={(isGameMode ? "20" : scheduleQuestionCount) === String(count)}
                    className="business-choice-button"
                    disabled={isGameMode}
                    key={count}
                    type="button"
                    onClick={() => {
                      setScheduleQuestionCount(String(count));
                      setSchedulePoolId((currentPoolId) => {
                        if (!currentPoolId) return "";
                        const currentPool = pools.find((pool) => pool.id === currentPoolId);
                        if (currentPool && (currentPool.questionIds.length >= count || (editingScheduledTest && currentPool.id === editingScheduledTest.poolId))) {
                          return currentPoolId;
                        }
                        return "";
                      });
                    }}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="field">
            <label htmlFor="schedule-groups">Select your groups or classes</label>
            <details className="schedule-groups-dropdown" id="schedule-groups">
              <summary className="select-field schedule-groups-summary">
                {selectedScheduleGroupIds.length
                  ? selectedScheduleGroupIds
                      .map((id) => scheduleGroupOptions.find((group) => group.id === id)?.name ?? participantGroups.find((group) => group.id === id)?.name ?? "Existing group")
                      .join(", ")
                  : "Select groups"}
              </summary>
              <div className="schedule-groups-dropdown-menu" role="group" aria-label="Select your groups or classes">
                {scheduleGroupOptions.map((group) => {
                  const isChecked = selectedScheduleGroupIds.includes(group.id);
                  return (
                    <label className="schedule-groups-dropdown-option" key={group.id}>
                      <input
                        checked={isChecked}
                        type="checkbox"
                        value={group.id}
                        onChange={() => {
                          setScheduleParticipantGroupIds(
                            isChecked
                              ? selectedScheduleGroupIds.filter((id) => id !== group.id)
                              : [...selectedScheduleGroupIds, group.id],
                          );
                        }}
                      />
                      <span>{group.name} ({group.participantIds.length})</span>
                    </label>
                  );
                })}
                {editingScheduledTest ? selectedScheduleGroupIds.filter((id) => !scheduleGroupOptions.some((group) => group.id === id)).map((id) => {
                  const isChecked = selectedScheduleGroupIds.includes(id);
                  const groupName = participantGroups.find((group) => group.id === id)?.name ?? "Existing group";
                  return (
                    <label className="schedule-groups-dropdown-option" key={id}>
                      <input
                        checked={isChecked}
                        type="checkbox"
                        value={id}
                        onChange={() => {
                          setScheduleParticipantGroupIds(
                            isChecked
                              ? selectedScheduleGroupIds.filter((entryId) => entryId !== id)
                              : [...selectedScheduleGroupIds, id],
                          );
                        }}
                      />
                      <span>{groupName} (existing)</span>
                    </label>
                  );
                }) : null}
              </div>
            </details>
          </div>

          {editingScheduledTest && !isGameMode && !isScheduleSelfTestSelected && scheduleParticipantIds.length > 0 ? (
            <ParticipantSearchPicker
              emptyMessage="No individual participants selected for this test yet."
              inputId="schedule-participant-search"
              participants={participants}
              searchPlaceholder="Search individual participants by phone number"
              selectedIds={scheduleParticipantIds}
              selectionLabel="Select individual participants"
              showFullPhoneNumbers={isSuperAdmin}
              onChange={setScheduleParticipantIds}
            />
          ) : null}

          {scheduleFeedback ? <p className="muted-text">{scheduleFeedback}</p> : null}
          <div className="inline-actions">
            <button className="button" disabled={isMutating || !canSubmitSchedule} type="button" onClick={handleScheduleTest}>
              {isGameMode ? "Start Games" : editingScheduledTestId ? "Update test" : assessmentKind === "instant" ? "Create Instant" : scheduleRepeatMode === "none" || parsedScheduleInstanceCount === 1 ? "Schedule test" : `Schedule ${parsedScheduleInstanceCount} tests`}
            </button>
            {editingScheduledTestId ? (
              <button className="button-secondary" disabled={isMutating} type="button" onClick={resetScheduledTestForm}>
                Cancel edit
              </button>
            ) : null}
          </div>
        </div>
          </div>
        </div>
      ) : null}

      {openSection === "poll-questions" ? (
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setOpenSection("history")}>
          <div aria-labelledby="poll-questions-drawer-title" className="apportion-floating-drawer panel" role="dialog" onClick={(event) => event.stopPropagation()}>
            <div className="workspace-overflow-head">
              <h2 id="poll-questions-drawer-title">Add Poll Questions</h2>
              <FloatingWindowCloseButton label="Close Poll Questions" onClick={() => setOpenSection("history")} />
            </div>
        <div className="form-stack">
          <div className="question-bank-summary">
            <div>
              <strong>OCR import</strong>
              <p className="muted-text question-bank-summary-copy">
                Use the same OCR workflow as tests to preview and clean poll questions before saving them.
              </p>
            </div>
            <button
              className="button-secondary small-button"
              type="button"
              onClick={() => setIsPollOcrImportOpen((currentState) => !currentState)}
            >
              {isPollOcrImportOpen ? "Hide OCR import" : "Show OCR import"}
            </button>
          </div>

          {isPollOcrImportOpen ? (
            <div className="form-stack import-card">
              <div className="section-head">
                <div>
                  <p className="eyebrow">OCR import</p>
                  <h2 className="section-title">Import and preview poll questions</h2>
                </div>
                <div className="form-stack">
                  <p className="muted-text">
                    If the poll questions are on paper or already in text, send the photo or text to AI and use this exact prompt.
                  </p>
                  <div className="field textarea-field">
                    <label htmlFor="poll-ai-prompt">AI prompt</label>
                    <textarea id="poll-ai-prompt" readOnly value={POLL_OCR_PROMPT} />
                  </div>
                </div>
              </div>

              <div className="field textarea-field">
                <label htmlFor="poll-import-text">OCR text</label>
                <textarea
                  id="poll-import-text"
                  placeholder={POLL_OCR_EXAMPLE}
                  value={pollImportText}
                  onChange={(event) => setPollImportText(event.target.value)}
                />
              </div>

              {pollImportFeedback ? <p className="muted-text">{pollImportFeedback}</p> : null}
              <div className="inline-actions">
                <button className="button" disabled={isPollImporting || isMutating} type="button" onClick={handlePreviewPollImport}>
                  Preview import
                </button>
                <button
                  className="button-secondary"
                  disabled={!pollImportPreview?.validCount || isMutating}
                  type="button"
                  onClick={handleCommitPollImport}
                >
                  Import valid poll questions
                </button>
                <button
                  className="button-secondary"
                  disabled={!pollImportPreview?.validCount || isMutating}
                  type="button"
                  onClick={handleKeepValidPollBlocks}
                >
                  Keep valid blocks only
                </button>
              </div>

              {pollImportPreview ? (
                <div className="import-preview-list">
                  <div className="import-summary">
                    <strong>{pollImportPreview.validCount}</strong>
                    <span>valid</span>
                    <strong>{pollImportPreview.invalidCount}</strong>
                    <span>need fixes</span>
                    <strong>{pollImportPreview.totalCount}</strong>
                    <span>total blocks</span>
                  </div>

                  {pollImportPreview.candidates.map((candidate, index) => (
                    <article className="question-card" key={candidate.id}>
                      <div className="question-head">
                        <strong>Imported block {index + 1}</strong>
                        <span className={candidate.valid ? "status-chip success" : "status-chip warning"}>
                          {candidate.valid ? "Ready" : "Needs cleanup"}
                        </span>
                      </div>
                      <p>{candidate.draft.prompt || "Prompt missing"}</p>
                      {candidate.draft.options.length ? (
                        <ol className="question-options">
                          {candidate.draft.options.map((option, optionIndex) => (
                            <li key={`${candidate.id}-${optionIndex}`}>{option}</li>
                          ))}
                        </ol>
                      ) : null}
                      {candidate.issues.length ? (
                        <ul className="issue-list">
                          {candidate.issues.map((issue, issueIndex) => (
                            <li key={`${candidate.id}-issue-${issueIndex}`}>{issue.message}</li>
                          ))}
                        </ul>
                      ) : null}
                    </article>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {pollFeedback ? <p className="muted-text">{pollFeedback}</p> : null}

          {pollQuestions.length ? (
            <div className="question-card">
              <div className="question-head">
                <strong>Saved poll questions</strong>
                <div className="inline-actions">
                  <label className="radio-chip">
                    <input
                      checked={areAllPollQuestionsSelected}
                      disabled={!pollQuestions.length}
                      type="checkbox"
                      onChange={handleToggleSelectAllPollQuestions}
                    />
                    Select all
                  </label>
                  <button
                    className="button-secondary small-button"
                    disabled={!selectedVisiblePollQuestionIds.length || isMutating}
                    type="button"
                    onClick={handleDeleteSelectedPollQuestions}
                  >
                    Remove selected
                  </button>
                  <span className="status-chip success">{pollQuestions.length}</span>
                </div>
              </div>
              <div className="question-list" hidden>
                {pollQuestions.map((question, index) => (
                  <article className="question-card nested-card compact-question-card" key={question.id}>
                    <div className="question-head compact-question-head">
                      <div className="inline-actions">
                        <label className="radio-chip">
                          <input
                            checked={selectedPollQuestionIds.includes(question.id)}
                            type="checkbox"
                            onChange={() => togglePollQuestionSelection(question.id)}
                          />
                          Select
                        </label>
                        <strong>Q{index + 1}</strong>
                        {question.topic ? <span className="status-chip warning">{question.topic}</span> : null}
                      </div>
                      <div className="inline-actions">
                        <button
                          className="button-secondary small-button"
                          disabled={isMutating}
                          type="button"
                          onClick={() =>
                            editingPollQuestionId === question.id
                              ? handleCancelEditingPollQuestion()
                              : handleStartEditingPollQuestion(question)
                          }
                        >
                          {editingPollQuestionId === question.id ? "Cancel" : "Edit"}
                        </button>
                        <button
                          className="button-secondary small-button"
                          disabled={isMutating}
                          type="button"
                          onClick={() => handleDeletePollQuestion(question.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    {editingPollQuestionId === question.id && editingPollQuestionDraft ? (
                      <div className="form-stack">
                        <div className="field compact-field">
                          <label htmlFor={`edit-poll-topic-${question.id}`}>Topic</label>
                          <input
                            id={`edit-poll-topic-${question.id}`}
                            value={editingPollQuestionDraft.topic}
                            onChange={(event) =>
                              setEditingPollQuestionDraft((currentDraft) =>
                                currentDraft
                                  ? {
                                      ...currentDraft,
                                      topic: event.target.value,
                                    }
                                  : currentDraft,
                              )
                            }
                          />
                        </div>
                        <div className="field textarea-field">
                          <label htmlFor={`edit-poll-question-${question.id}`}>Question</label>
                          <textarea
                            id={`edit-poll-question-${question.id}`}
                            value={editingPollQuestionDraft.prompt}
                            onChange={(event) =>
                              setEditingPollQuestionDraft((currentDraft) =>
                                currentDraft
                                  ? {
                                      ...currentDraft,
                                      prompt: event.target.value,
                                    }
                                  : currentDraft,
                              )
                            }
                          />
                        </div>

                        <div className="inline-actions">
                          {[2, 3, 4, 5].map((optionCount) => (
                            <button
                              className={editingPollQuestionDraft.options.length === optionCount ? "button" : "button-secondary"}
                              key={`${question.id}-poll-option-count-${optionCount}`}
                              type="button"
                              onClick={() => handleEditablePollOptionCountChange(optionCount)}
                            >
                              {optionCount} options
                            </button>
                          ))}
                        </div>

                        <div className="option-list">
                          {editingPollQuestionDraft.options.map((option, optionIndex) => (
                            <div className="option-editor" key={`${question.id}-edit-poll-option-${optionIndex}`}>
                              <div className="field">
                                <label htmlFor={`${question.id}-edit-poll-option-${optionIndex}`}>
                                  Option {optionIndex + 1}
                                </label>
                                <input
                                  id={`${question.id}-edit-poll-option-${optionIndex}`}
                                  value={option}
                                  onChange={(event) => updateEditablePollOption(optionIndex, event.target.value)}
                                />
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="inline-actions">
                          <button
                            className="button"
                            disabled={isMutating}
                            type="button"
                            onClick={() => handleSaveEditedPollQuestion(question.id)}
                          >
                            Save changes
                          </button>
                          <button
                            className="button-secondary"
                            disabled={isMutating}
                            type="button"
                            onClick={handleCancelEditingPollQuestion}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="compact-question-prompt">{question.prompt}</p>
                        <ol className="question-options compact-question-options">
                          {question.options.map((option, optionIndex) => (
                            <li key={`${question.id}-${optionIndex}`}>{option}</li>
                          ))}
                        </ol>
                        <p className="muted-text compact-question-meta">
                          Updated {formatShortDate(question.updatedAt)}
                        </p>
                      </>
                    )}
                  </article>
                ))}
              </div>
            </div>
          ) : null}
        </div>
          </div>
        </div>
      ) : null}

      {openSection === "poll-schedule" ? (
        <div className="apportion-modal-overlay" role="presentation" onClick={() => setOpenSection("history")}>
          <div aria-labelledby="schedule-poll-drawer-title" className={`apportion-floating-drawer panel${isPollAddQuestionOpen ? " is-question-authoring" : ""}`} role="dialog" onClick={(event) => event.stopPropagation()}>
            <div className="workspace-overflow-head">
              <h2 id="schedule-poll-drawer-title">{isPollAddQuestionOpen ? "Add Question" : editingScheduledPollId ? "Edit Poll" : "Schedule Poll"}</h2>
              <FloatingWindowCloseButton label="Close Schedule Poll" onClick={() => setOpenSection("history")} />
            </div>
        <div className="form-stack">
          <CollapsibleWorkspaceSection
            eyebrow=""
            hideToggle
            isOpen={isPollAddQuestionOpen}
            sectionId="admin-schedule-poll-add-questions"
            title="Add Poll Question"
            onToggle={() => setIsPollAddQuestionOpen((current) => !current)}
          >
            <div className="form-stack">
              <div className="question-bank-summary">
                <div>
                  <strong>OCR import</strong>
                  <p className="muted-text question-bank-summary-copy">
                    Use the same OCR workflow as tests to preview and clean poll questions before saving them.
                  </p>
                </div>
                <button
                  className="button-secondary small-button"
                  type="button"
                  onClick={() => setIsPollOcrImportOpen((currentState) => !currentState)}
                >
                  {isPollOcrImportOpen ? "Hide OCR import" : "Show OCR import"}
                </button>
              </div>

              {isPollOcrImportOpen ? (
                <div className="form-stack import-card">
                  <div className="section-head">
                    <div>
                      <p className="eyebrow">OCR import</p>
                      <h2 className="section-title">Import and preview poll questions</h2>
                    </div>
                    <div className="form-stack">
                      <p className="muted-text">
                        If the poll questions are on paper or already in text, send the photo or text to AI and use this exact prompt.
                      </p>
                      <div className="field textarea-field">
                        <label htmlFor="poll-ai-prompt">AI prompt</label>
                        <textarea id="poll-ai-prompt" readOnly value={POLL_OCR_PROMPT} />
                      </div>
                    </div>
                  </div>

                  <div className="field textarea-field">
                    <label htmlFor="poll-import-text">OCR text</label>
                    <textarea
                      id="poll-import-text"
                      placeholder={POLL_OCR_EXAMPLE}
                      value={pollImportText}
                      onChange={(event) => setPollImportText(event.target.value)}
                    />
                  </div>

                  {pollImportFeedback ? <p className="muted-text">{pollImportFeedback}</p> : null}
                  <div className="inline-actions">
                    <button className="button" disabled={isPollImporting || isMutating} type="button" onClick={handlePreviewPollImport}>
                      Preview import
                    </button>
                    <button
                      className="button-secondary"
                      disabled={!pollImportPreview?.validCount || isMutating}
                      type="button"
                      onClick={handleCommitPollImport}
                    >
                      Import valid poll questions
                    </button>
                    <button
                      className="button-secondary"
                      disabled={!pollImportPreview?.validCount || isMutating}
                      type="button"
                      onClick={handleKeepValidPollBlocks}
                    >
                      Keep valid blocks only
                    </button>
                  </div>

                  {pollImportPreview ? (
                    <div className="import-preview-list">
                      <div className="import-summary">
                        <strong>{pollImportPreview.validCount}</strong>
                        <span>valid</span>
                        <strong>{pollImportPreview.invalidCount}</strong>
                        <span>need fixes</span>
                        <strong>{pollImportPreview.totalCount}</strong>
                        <span>total blocks</span>
                      </div>

                      {pollImportPreview.candidates.map((candidate, index) => (
                        <article className="question-card" key={candidate.id}>
                          <div className="question-head">
                            <strong>Imported block {index + 1}</strong>
                            <span className={candidate.valid ? "status-chip success" : "status-chip warning"}>
                              {candidate.valid ? "Ready" : "Needs cleanup"}
                            </span>
                          </div>
                          <p>{candidate.draft.prompt || "Prompt missing"}</p>
                          {candidate.draft.options.length ? (
                            <ol className="question-options">
                              {candidate.draft.options.map((option, optionIndex) => (
                                <li key={`${candidate.id}-${optionIndex}`}>{option}</li>
                              ))}
                            </ol>
                          ) : null}
                          {candidate.issues.length ? (
                            <ul className="issue-list">
                              {candidate.issues.map((issue, issueIndex) => (
                                <li key={`${candidate.id}-issue-${issueIndex}`}>{issue.message}</li>
                              ))}
                            </ul>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {pollFeedback ? <p className="muted-text">{pollFeedback}</p> : null}

              <div className="field form-stack">
                <div className="question-head">
                  <strong>Type additional poll questions</strong>
                </div>
                {pollScheduleTypedDrafts.length ? (
                  <div className="question-list">
                    {pollScheduleTypedDrafts.map((draft, draftIndex) => (
                      <article className="question-card nested-card form-stack" key={`typed-poll-draft-${draftIndex}`}>
                        <div className="question-head">
                          <strong>Typed question {draftIndex + 1}</strong>
                          <button
                            className="button-secondary small-button"
                            type="button"
                            onClick={() => handleRemoveTypedPollScheduleDraft(draftIndex)}
                          >
                            Remove
                          </button>
                        </div>
                        <div className="field compact-field">
                          <label htmlFor={`typed-poll-topic-${draftIndex}`}>Topic</label>
                          <input
                            id={`typed-poll-topic-${draftIndex}`}
                            placeholder="Parent feedback"
                            value={draft.topic}
                            onChange={(event) =>
                              handleUpdateTypedPollScheduleDraft(draftIndex, (currentDraft) => ({
                                ...currentDraft,
                                topic: event.target.value,
                              }))
                            }
                          />
                        </div>
                        <div className="field compact-field">
                          <label htmlFor={`typed-poll-prompt-${draftIndex}`}>Question</label>
                          <input
                            id={`typed-poll-prompt-${draftIndex}`}
                            placeholder="How satisfied are you with the event?"
                            value={draft.prompt}
                            onChange={(event) =>
                              handleUpdateTypedPollScheduleDraft(draftIndex, (currentDraft) => ({
                                ...currentDraft,
                                prompt: event.target.value,
                              }))
                            }
                          />
                        </div>
                        <div className="form-stack">
                          {draft.options.map((option, optionIndex) => (
                            <div className="field compact-field" key={`typed-poll-option-${draftIndex}-${optionIndex}`}>
                              <label htmlFor={`typed-poll-option-${draftIndex}-${optionIndex}`}>Option {optionIndex + 1}</label>
                              <div className="inline-actions">
                                <input
                                  id={`typed-poll-option-${draftIndex}-${optionIndex}`}
                                  placeholder={`Option ${optionIndex + 1}`}
                                  value={option}
                                  onChange={(event) =>
                                    handleUpdateTypedPollScheduleDraft(draftIndex, (currentDraft) => ({
                                      ...currentDraft,
                                      options: currentDraft.options.map((currentOption, currentIndex) =>
                                        currentIndex === optionIndex ? event.target.value : currentOption,
                                      ),
                                    }))
                                  }
                                />
                                {draft.options.length > 2 ? (
                                  <button
                                    className="button-secondary small-button"
                                    type="button"
                                    onClick={() =>
                                      handleUpdateTypedPollScheduleDraft(draftIndex, (currentDraft) => ({
                                        ...currentDraft,
                                        options: currentDraft.options.filter((_, currentIndex) => currentIndex !== optionIndex),
                                      }))
                                    }
                                  >
                                    Remove option
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          ))}
                          <div className="inline-actions">
                            <button
                              className="button-secondary small-button"
                              type="button"
                              onClick={() =>
                                handleUpdateTypedPollScheduleDraft(draftIndex, (currentDraft) => ({
                                  ...currentDraft,
                                  options: [...currentDraft.options, ""],
                                }))
                              }
                            >
                              Add option
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="muted-text">Use Add question if you want to type new poll questions while scheduling.</p>
                )}
              </div>
            </div>
          </CollapsibleWorkspaceSection>

          {!isPollAddQuestionOpen ? (
          <>
          <div className="question-card form-stack">
            <div className="field">
              <label htmlFor="poll-title">Topic</label>
              <input
                id="poll-title"
                placeholder="Parent feedback poll"
                value={pollScheduleTitle}
                onChange={(event) => setPollScheduleTitle(event.target.value)}
              />
            </div>

            <div className="field-row">
              <div className="field grow-field">
                <span className="field-label" id="poll-repeat-label">Repeat</span>
                <div aria-labelledby="poll-repeat-label" className="business-choice-row" role="group">
                  {([["No", false], ["Yes", true]] as const).map(([label, value]) => (
                    <button
                      aria-pressed={pollScheduleRepeat === value}
                      className="business-choice-button poll-choice-card"
                      disabled={Boolean(editingScheduledPollId) || (value && pollScheduleAccessMode === "open")}
                      key={label}
                      type="button"
                      onClick={() => setPollScheduleRepeat(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="muted-text">
                  {pollScheduleRepeat
                    ? `Starts now and repeats ${POLL_SERIES_INSTANCE_COUNT} times. Each round lasts as long as the cadence; the next round starts as soon as one ends. Stop it any time from the Polls page.`
                    : "Starts when you press Start on the Polls page. Stop it any time; it closes automatically after 1 week."}
                </p>
              </div>
            </div>

            {pollScheduleRepeat ? (
              <div className="field">
                <span className="field-label" id="poll-cadence-label">Repeat cadence</span>
                <div aria-labelledby="poll-cadence-label" className="business-choice-row" role="group">
                  {POLL_CADENCE_OPTIONS.map((option) => (
                    <button
                      aria-pressed={pollScheduleCadence === option.value}
                      className="business-choice-button poll-choice-card"
                      key={option.value}
                      type="button"
                      onClick={() => setPollScheduleCadence(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="field">
              <label>Select Questions</label>
              <div className="selection-grid">
                {pollQuestions.map((question) => (
                  <button
                    aria-pressed={pollScheduleQuestionIds.includes(question.id)}
                    className="business-choice-button poll-choice-card poll-select-card"
                    key={`poll-question-select-${question.id}`}
                    type="button"
                    onClick={() =>
                      setPollScheduleQuestionIds((currentIds) => toggleArrayValue(currentIds, question.id))
                    }
                  >
                    {question.topic ? `${question.topic}: ${question.prompt}` : question.prompt}
                  </button>
                ))}
              </div>
            </div>

            <div className="field form-stack">
              <div className="question-head">
                <strong>Type additional poll questions</strong>
              </div>
              {pollScheduleTypedDrafts.length ? (
                <div className="question-list">
                  {pollScheduleTypedDrafts.map((draft, draftIndex) => (
                    <article className="question-card nested-card form-stack" key={`typed-poll-draft-${draftIndex}`}>
                      <div className="question-head">
                        <strong>Typed question {draftIndex + 1}</strong>
                        <button
                          className="button-secondary small-button"
                          type="button"
                          onClick={() => handleRemoveTypedPollScheduleDraft(draftIndex)}
                        >
                          Remove
                        </button>
                      </div>
                      <div className="field compact-field">
                        <label htmlFor={`typed-poll-topic-${draftIndex}`}>Topic</label>
                        <input
                          id={`typed-poll-topic-${draftIndex}`}
                          placeholder="Parent feedback"
                          value={draft.topic}
                          onChange={(event) =>
                            handleUpdateTypedPollScheduleDraft(draftIndex, (currentDraft) => ({
                              ...currentDraft,
                              topic: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="field compact-field">
                        <label htmlFor={`typed-poll-prompt-${draftIndex}`}>Question</label>
                        <input
                          id={`typed-poll-prompt-${draftIndex}`}
                          placeholder="How satisfied are you with the event?"
                          value={draft.prompt}
                          onChange={(event) =>
                            handleUpdateTypedPollScheduleDraft(draftIndex, (currentDraft) => ({
                              ...currentDraft,
                              prompt: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="form-stack">
                        {draft.options.map((option, optionIndex) => (
                          <div className="field compact-field" key={`typed-poll-option-${draftIndex}-${optionIndex}`}>
                            <label htmlFor={`typed-poll-option-${draftIndex}-${optionIndex}`}>Option {optionIndex + 1}</label>
                            <div className="inline-actions">
                              <input
                                id={`typed-poll-option-${draftIndex}-${optionIndex}`}
                                placeholder={`Option ${optionIndex + 1}`}
                                value={option}
                                onChange={(event) =>
                                  handleUpdateTypedPollScheduleDraft(draftIndex, (currentDraft) => ({
                                    ...currentDraft,
                                    options: currentDraft.options.map((currentOption, currentIndex) =>
                                      currentIndex === optionIndex ? event.target.value : currentOption,
                                    ),
                                  }))
                                }
                              />
                              {draft.options.length > 2 ? (
                                <button
                                  className="button-secondary small-button"
                                  type="button"
                                  onClick={() =>
                                    handleUpdateTypedPollScheduleDraft(draftIndex, (currentDraft) => ({
                                      ...currentDraft,
                                      options: currentDraft.options.filter((_, currentIndex) => currentIndex !== optionIndex),
                                    }))
                                  }
                                >
                                  Remove option
                                </button>
                              ) : null}
                            </div>
                          </div>
                        ))}
                        <div className="inline-actions">
                          <button
                            className="button-secondary small-button"
                            type="button"
                            onClick={() =>
                              handleUpdateTypedPollScheduleDraft(draftIndex, (currentDraft) => ({
                                ...currentDraft,
                                options: [...currentDraft.options, ""],
                              }))
                            }
                          >
                            Add option
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="muted-text">Use Add question if you want to type new poll questions while scheduling.</p>
              )}
            </div>

            <div className="field">
              <label>Select Groups</label>
              <div className="selection-grid">
                {participantGroups.map((group) => (
                  <button
                    aria-pressed={pollScheduleGroupIds.includes(group.id)}
                    className="business-choice-button poll-choice-card poll-select-card"
                    key={`poll-group-${group.id}`}
                    type="button"
                    onClick={() =>
                      setPollScheduleGroupIds((currentIds) => toggleArrayValue(currentIds, group.id))
                    }
                  >
                    {group.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span className="field-label" id="poll-access-label">Anonymous / Access mode</span>
              <div aria-labelledby="poll-access-label" className="business-choice-row" role="group">
                {([
                  ["yes", "Yes", "Anonymous responses from registered group users"],
                  ["no", "No", "Named responses from registered group users"],
                  ["open", "Open", "Open to everyone; guests enter their name"],
                ] as const).map(([mode, label, helper]) => (
                  <button
                    aria-pressed={pollScheduleAccessMode === mode}
                    className="business-choice-button poll-choice-card"
                    key={mode}
                    title={helper}
                    type="button"
                    onClick={() => {
                      if (mode === "open" && !isSuperAdmin && !normalUserCategoryDefinitions[effectiveUserCategory].poll.shareOpenToAll) {
                        openUpgradePanel({
                          featureLabel: "Poll - Open to all",
                          message: "Upgrade to Pro max",
                          showProButton: false,
                          showProMaxButton: true,
                          targetCategory: "trapit-pro-max",
                        });
                        return;
                      }

                      applyPollAccessMode(mode);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="muted-text">
                {pollScheduleAccessMode === "yes"
                  ? "Anonymous responses, restricted to registered group users."
                  : pollScheduleAccessMode === "no"
                    ? "Named responses, restricted to registered group users."
                    : "Open for all users, registered or guest. Guests enter their name before responding."}
              </p>
            </div>

            {pollFeedback ? <p className="muted-text">{pollFeedback}</p> : null}

            <div className="inline-actions">
              <button className="button" disabled={isMutating} type="button" onClick={handleSchedulePoll}>
                {editingScheduledPollId ? "Update poll" : "Schedule poll"}
              </button>
              {editingScheduledPollId ? (
                <button className="button-secondary" disabled={isMutating} type="button" onClick={() => { resetPollScheduleForm(); setOpenSection("history"); }}>
                  Cancel edit
                </button>
              ) : null}
            </div>
          </div>
          </>
          ) : null}
        </div>
          </div>
        </div>
      ) : null}

      <CollapsibleWorkspaceSection
        eyebrow=""
        isOpen={openSection === "history"}
        sectionId="admin-test-history"
        title={resultsMode === "tests" ? "Tests" : "Polls"}
        onToggle={() => toggleSection("history")}
        action={
          <>
            {resultsMode === "tests" ? (
              <button
                className="button-secondary small-button workspace-primary-action"
                type="button"
                onClick={() => {
                  const section = "question-bank";
                  const lockedPrompt = currentActorRole === "user" && currentUserCategory
                    ? getSectionUpgradePrompt(section, currentUserCategory)
                    : null;

                  if (lockedPrompt) {
                    openUpgradePanel(lockedPrompt);
                    return;
                  }

                  handleMenuSectionSelection(section);
                }}
              >
                Question Pool
              </button>
            ) : null}
            <button
              className="button-secondary small-button workspace-primary-action"
              type="button"
              onClick={() => {
                const section = resultsMode === "tests" ? "schedule" : "poll-schedule";
                if (resultsMode === "tests") {
                  setIsTestAddQuestionOpen(true);
                } else {
                  setIsPollAddQuestionOpen(true);
                }
                handleMenuSectionSelection(section);
              }}
            >
              Add Question
            </button>
            {resultsMode === "tests" ? (
              <button
                className="button-secondary small-button workspace-primary-action"
                type="button"
                onClick={() => setIsSearchTestOpen(true)}
              >
                Search Test
              </button>
            ) : null}
            <button
              className="button-secondary small-button workspace-primary-action"
              type="button"
              onClick={() => {
                const section = resultsMode === "tests" ? "schedule" : "poll-schedule";
                if (resultsMode === "tests" && !isSuperAdmin) {
                  if (effectiveUserCategory === "trapit-normal") {
                    openUpgradePanel({
                      featureLabel: "Scheduled tests",
                      message: "Upgrade to Pro or Pro max",
                      showProButton: true,
                      showProMaxButton: true,
                      targetCategory: "trapit-pro",
                    });
                    return;
                  }
                  const now = new Date();
                  const periodStartTime = categorySnapshot?.usagePeriod ? new Date(categorySnapshot.usagePeriod.startsAt).getTime() : null;
                  const periodEndTime = categorySnapshot?.usagePeriod ? new Date(categorySnapshot.usagePeriod.endsAt).getTime() : null;
                  const scheduledTestsThisMonth = scheduledTests.filter((test) => {
                    const createdAt = new Date(test.createdAt);
                    if (periodStartTime !== null && periodEndTime !== null) {
                      return createdAt.getTime() >= periodStartTime && createdAt.getTime() < periodEndTime;
                    }
                    return createdAt.getFullYear() === now.getFullYear() && createdAt.getMonth() === now.getMonth();
                  }).length;
                  const maxTests = categorySnapshot?.scheduledTestLimit ?? normalUserCategoryDefinitions[effectiveUserCategory].test.maxScheduledTestsPerMonth;
                  if (scheduledTestsThisMonth >= maxTests && effectiveUserCategory === "trapit-pro") {
                    openUpgradePanel({
                      featureLabel: "Scheduled tests",
                      message: "Upgrade to Pro max",
                      showProButton: false,
                      showProMaxButton: true,
                      targetCategory: "trapit-pro-max",
                    });
                    return;
                  }
                }

                if (resultsMode === "tests") {
                  setIsTestAddQuestionOpen(false);
                  handleMenuSectionSelection(section);
                } else {
                  setIsPollAddQuestionOpen(false);
                  resetPollScheduleForm();
                  handleMenuSectionSelection(section);
                }
              }}
            >
              {resultsMode === "tests" ? "Schedule Test" : "Schedule Poll"}
            </button>
          </>
        }
      >
        <div className="form-stack">
          {activeParticipantTest ? (
            <div className="question-list">
              <article className="question-card runner-summary-card">
                {activeParticipantTest.branding?.imageDataUrl || activeParticipantTest.branding?.instituteName ? (
                  <div className="assessment-branding">
                    {activeParticipantTest.branding.imageDataUrl ? (
                      <img alt="Institute branding" className="assessment-branding-image" src={activeParticipantTest.branding.imageDataUrl} />
                    ) : null}
                    {activeParticipantTest.branding.instituteName ? (
                      <div>
                        <p className="eyebrow">Institute</p>
                        <strong>{activeParticipantTest.branding.instituteName}</strong>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div className="question-head">
                  <strong>{activeParticipantTest.title}</strong>
                  <span className="status-chip success">{activeParticipantTest.durationMinutes} min</span>
                </div>
                <div className="runner-meta-row">
                  <span className="status-chip success">
                    Question {Math.min(currentParticipantQuestionIndex + 1, activeParticipantTest.questions.length)} of {activeParticipantTest.questions.length}
                  </span>
                  <span className={`status-chip runner-countdown${participantRemainingMs !== null && participantRemainingMs <= 60_000 ? " warning" : " success"}`}>
                    Time left {formatCountdown(participantRemainingMs)}
                  </span>
                </div>
                <p className="muted-text">Select an answer, then use the navigation buttons to move backward or forward before submitting.</p>
              </article>

              {activeParticipantQuestion ? (
                <article className="question-card" key={activeParticipantQuestion.question.id}>
                  <div className="question-head">
                    <strong>Question {currentParticipantQuestionIndex + 1}</strong>
                    <span className="muted-text">{activeParticipantTest.questionCount - currentParticipantQuestionIndex - 1} remaining</span>
                  </div>
                  <p>{activeParticipantQuestion.question.prompt}</p>
                  <div className="answer-grid">
                    {activeParticipantQuestion.displayOptions.map((option, optionIndex) => (
                      <label className="role-option" key={`${activeParticipantQuestion.question.id}-${optionIndex}`}>
                        <input
                          checked={participantAnswers[activeParticipantQuestion.question.id] === activeParticipantQuestion.originalOptionIndexes[optionIndex]}
                          name={activeParticipantQuestion.question.id}
                          type="radio"
                          onChange={() =>
                            handleSelectParticipantAnswer(
                              activeParticipantQuestion.question.id,
                              activeParticipantQuestion.originalOptionIndexes[optionIndex],
                            )
                          }
                        />
                        {option}
                      </label>
                    ))}
                  </div>
                  <div className="inline-actions">
                    {currentParticipantQuestionIndex > 0 ? (
                      <button className="button-secondary" disabled={isMutating} type="button" onClick={goToPreviousParticipantQuestion}>
                        Previous question
                      </button>
                    ) : null}
                    {currentParticipantQuestionIndex < activeParticipantTest.questions.length - 1 ? (
                      <button className="button-secondary" disabled={isMutating} type="button" onClick={goToNextParticipantQuestion}>
                        Next question
                      </button>
                    ) : (
                      <button className="button" disabled={isMutating} type="button" onClick={() => void submitParticipantTest()}>
                        Submit test
                      </button>
                    )}
                  </div>
                </article>
              ) : (
                <article className="question-card">
                  <div className="question-head">
                    <strong>Ready to submit</strong>
                    <span className="status-chip success">{Object.keys(participantAnswers).length}/{activeParticipantTest.questionCount} answered</span>
                  </div>
                  <p className="muted-text">
                    You have answered all questions. Submit now to finish the test.
                  </p>
                  <div className="inline-actions">
                    <button className="button" disabled={isMutating} type="button" onClick={() => void submitParticipantTest()}>
                      Submit test
                    </button>
                  </div>
                </article>
              )}

              <div className="inline-actions">
                <button className="button-secondary" disabled={isMutating} type="button" onClick={cancelActiveParticipantTest}>
                  Cancel
                </button>
              </div>
            </div>
          ) : null}

          {participantResult ? (
            <section className="result-panel">
              <h3>Latest result</h3>
              <p className="muted-text">
                Correct answers: <strong>{participantResult.correctCount}</strong> out of {participantResult.totalCount}
              </p>
              <p className="muted-text">
                Attempted: <strong>{participantResult.attemptedCount}</strong>
              </p>
              <p className="muted-text">
                Time taken: <strong>{formatElapsedTime(participantResult.elapsedMs)}</strong>
              </p>
              {typeof participantResult.rank === "number" ? (
                <p className="muted-text">
                  Rank: <strong>{participantResult.rank}</strong>
                </p>
              ) : null}
            </section>
          ) : null}

          {!activeParticipantTest && resultsMode === "tests" ? (
            filteredMergedTests.length || availableGames.length ? (
              <div className="form-stack">
                <AssessmentLogTable rows={assessmentLogRows} />
                <div hidden>
                <div className="workspace-result-table-group">
                  <h3>Upcoming</h3>
                  {upcomingMergedTests.length || upcomingGames.length ? (
                    <div className="leaderboard-table-wrap workspace-result-table-wrap">
                      <table className="leaderboard-table">
                        <thead>
                          <tr>
                            <th>Test</th>
                            <th>Scheduled</th>
                            <th>Duration</th>
                            <th>Completed</th>
                            <th>Questions</th>
                            <th>Question Pool</th>
                            <th>Groups</th>
                            <th>Submitted Responses</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {upcomingMergedTests.map((test) => {
                            const scheduledTest = test.scheduledTest;
                            const leaderboard = scheduledTest ? leaderboards.find((entry) => entry.testId === scheduledTest.id) : null;
                            const groupIds = scheduledTest?.participantGroupIds ?? test.participantTest?.participantGroupIds ?? [];
                            const groupsLabel = groupIds.length
                              ? groupIds.map((groupId) => participantGroups.find((group) => group.id === groupId)?.name ?? "Unknown group").join(", ")
                              : "None";
                            const livePath = scheduledTest?.shareCode
                              ? getTestAccessUrl(scheduledTest.shareCode)
                              : test.participantTest
                                ? `/user/test/${encodeURIComponent(test.id)}`
                                : null;
                            const completedAt = scheduledTest
                              ? getScheduledTestEndTime(scheduledTest)
                              : new Date(new Date(test.startsAt).getTime() + (test.durationMinutes * 60 * 1000)).toISOString();

                            return (
                              <tr key={`upcoming-test-${test.id}`}>
                                <td>{test.title}</td>
                                <td>{formatShortDateTime(test.startsAt)}</td>
                                <td>{test.durationMinutes} min</td>
                                <td>{formatShortDateTime(completedAt)}</td>
                                <td>{test.questionCount}</td>
                                <td>{pools.find((pool) => pool.id === test.poolId)?.name ?? "Unknown pool"}</td>
                                <td>{groupsLabel}</td>
                                <td>{scheduledTest ? `${leaderboard?.submittedCount ?? 0}/${leaderboard?.assignedParticipantCount ?? scheduledTest.resolvedParticipantIdentifiers.length}` : test.participantHistoryEntry ? "1/1" : "0/1"}</td>
                                <td>
                                  {test.status === "live" && livePath ? (
                                    <a className="status-chip success" href={livePath}>Live</a>
                                  ) : (
                                    <span className="status-chip warning">Upcoming</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                          {upcomingGames.map((game) => {
                            const isCreator = Boolean(currentAdminIdentifier && participantIdentifiersMatch(game.creatorIdentifier, currentAdminIdentifier));
                            const isAccepted = Boolean(currentAdminIdentifier && game.participants.some((participant) =>
                              participant.accepted && participantIdentifiersMatch(participant.identifier, currentAdminIdentifier),
                            ));
                            return (
                              <tr key={`upcoming-game-${game.id}`}>
                                <td><span className="status-chip success">Game</span> {game.title}</td>
                                <td>Manual start</td>
                                <td>{game.questionDurationMs / 1000} sec/question</td>
                                <td>{game.completedAt ? formatShortDateTime(game.completedAt) : "-"}</td>
                                <td>20</td>
                                <td>{pools.find((pool) => pool.id === game.poolId)?.name ?? "Unknown pool"}</td>
                                <td>{participantGroups.find((group) => group.id === game.participantGroupId)?.name ?? "Unknown group"}</td>
                                <td>{game.acceptedCount}/{game.participantCount} accepted</td>
                                <td>
                                  <div className="inline-actions">
                                    <span className={`status-chip ${game.displayStatus === "In Progress" ? "success" : "warning"}`}>
                                      {game.displayStatus}
                                    </span>
                                    {!isAccepted && game.status === "upcoming" ? (
                                      <button className="button-secondary small-button" type="button" onClick={() => handleAcceptGame(game.id)}>Accept</button>
                                    ) : null}
                                    {isCreator && game.status === "upcoming" ? (
                                      <button className="button small-button" disabled={!game.creatorRole || game.acceptedCount < 4} type="button" onClick={() => handleStartGame(game.id)}>Start</button>
                                    ) : null}
                                    {isCreator && game.status === "upcoming" ? (
                                      <a className="button-secondary small-button" href={`/user/game/${encodeURIComponent(game.id)}`} target="_blank" rel="noreferrer">Open waiting room</a>
                                    ) : null}
                                    {(game.status === "countdown" || game.status === "ongoing") ? (
                                      <a className="button-secondary small-button" href={`/user/game/${encodeURIComponent(game.id)}`} target="_blank" rel="noreferrer">
                                        {isAccepted ? "Open" : "Watch"}
                                      </a>
                                    ) : null}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="muted-text">No upcoming tests.</p>}
                </div>

                <div className="workspace-result-table-group">
                  <h3>Completed</h3>
                  {completedMergedTests.length || completedGames.length ? (
                    <div className="leaderboard-table-wrap workspace-result-table-wrap">
                      <table className="leaderboard-table">
                        <thead>
                          <tr>
                            <th>Test</th>
                            <th>Scheduled</th>
                            <th>Duration</th>
                            <th>Completed</th>
                            <th>Questions</th>
                            <th>Question Pool</th>
                            <th>Groups</th>
                            <th>Submitted Responses</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {completedMergedTests.map((test) => {
                            const scheduledTest = test.scheduledTest;
                            const leaderboard = scheduledTest ? leaderboards.find((entry) => entry.testId === scheduledTest.id) : null;
                            const groupIds = scheduledTest?.participantGroupIds ?? test.participantTest?.participantGroupIds ?? [];
                            const groupsLabel = groupIds.length
                              ? groupIds.map((groupId) => participantGroups.find((group) => group.id === groupId)?.name ?? "Unknown group").join(", ")
                              : "None";
                            const completedAt = test.participantHistoryEntry?.completedAt
                              ?? (scheduledTest ? getScheduledTestEndTime(scheduledTest) : test.startsAt);

                            return (
                              <tr key={`completed-test-${test.id}`}>
                                <td>{test.title}</td>
                                <td>{formatShortDateTime(test.startsAt)}</td>
                                <td>{test.durationMinutes} min</td>
                                <td>{formatShortDateTime(completedAt)}</td>
                                <td>{test.questionCount}</td>
                                <td>{pools.find((pool) => pool.id === test.poolId)?.name ?? "Unknown pool"}</td>
                                <td>{groupsLabel}</td>
                                <td>{scheduledTest ? `${leaderboard?.submittedCount ?? 0}/${leaderboard?.assignedParticipantCount ?? scheduledTest.resolvedParticipantIdentifiers.length}` : test.participantHistoryEntry ? "1/1" : "0/1"}</td>
                                <td>
                                  <details className="apportion-actions-menu workspace-result-actions-menu">
                                    <summary className="button-secondary small-button">Actions</summary>
                                    <div className="apportion-actions-menu-list">
                                      {test.hasAdminScope && scheduledTest ? (
                                        <button className="button-secondary small-button" type="button" onClick={() => {
                                          openTestResultDetails(test.id);
                                          openAdminReview(scheduledTest.id);
                                        }}>
                                          Review Questions (as Admin)
                                        </button>
                                      ) : null}
                                      {test.hasParticipantScope && test.participantHistoryEntry && test.participantTest ? (
                                        <button className="button-secondary small-button" type="button" onClick={() => {
                                          openTestResultDetails(test.id);
                                          openParticipantReview(test.participantTest!.id);
                                        }}>
                                          Review Questions (as Participant)
                                        </button>
                                      ) : null}
                                      {(leaderboard || test.participantHistoryEntry) ? (
                                        <button className="button-secondary small-button" type="button" onClick={() => openTestResultDetails(test.id)}>
                                          Test Results
                                        </button>
                                      ) : null}
                                    </div>
                                  </details>
                                </td>
                              </tr>
                            );
                          })}
                          {completedGames.map((game) => {
                            const ownResult = currentAdminIdentifier
                              ? game.leaderboard.find((entry) => participantIdentifiersMatch(entry.participantIdentifier, currentAdminIdentifier))
                              : null;

                            return (
                              <tr key={`completed-game-${game.id}`}>
                                <td><span className="status-chip success">Game</span> {game.title}</td>
                                <td>{game.startedAt ? formatShortDateTime(game.startedAt) : "-"}</td>
                                <td>{game.questionDurationMs / 1000} sec/question</td>
                                <td>{game.completedAt ? formatShortDateTime(game.completedAt) : "Completed"}</td>
                                <td>20</td>
                                <td>{pools.find((pool) => pool.id === game.poolId)?.name ?? "Unknown pool"}</td>
                                <td>{participantGroups.find((group) => group.id === game.participantGroupId)?.name ?? "Unknown group"}</td>
                                <td>{game.acceptedCount}/{game.participantCount}</td>
                                <td>
                                  <span className={`status-chip ${game.isMissed ? "warning" : "success"}`}>{game.displayStatus}</span>{" "}
                                  <a className="button-secondary small-button" href={`/user/game/${encodeURIComponent(game.id)}`}>
                                    {ownResult ? `Rank ${ownResult.rank} · ${ownResult.points} pts` : "Game results"}
                                  </a>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="muted-text">No completed tests.</p>}
                </div>
                </div>
              </div>
            ) : (
              <div className="empty-state">
                <p className="muted-text">No tests match this view yet.</p>
              </div>
            )
          ) : !activeParticipantTest ? (
            <div className="form-stack">
              <div className="leaderboard-table-wrap workspace-result-table-wrap poll-unified-table-wrap">
                <table className="leaderboard-table poll-unified-table">
                  <thead>
                    <tr>
                      <th>Poll Topic</th>
                      <th>Response Mode</th>
                      <th>Duration</th>
                      <th>Start Date and Time</th>
                      <th>Questions</th>
                      <th>Groups</th>
                      <th>Responses So Far</th>
                      <th>Poll Scheduled By</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unifiedPollSeriesRows.map((row) => {
                      const resolvedPoll = row.scheduledPoll ?? row.participantPoll;
                      if (!resolvedPoll) return null;
                      const pollPath = resolvedPoll.participantType === "registered" ? getRegisteredPollPath(resolvedPoll.id) : resolvedPoll.shareCode ? getPollAccessUrl(resolvedPoll.shareCode) : null;
                      const completedResultCycle = [...row.cycles].reverse().find((cycle) => cycle.status === "completed");
                      const completedResultPoll = completedResultCycle?.scheduledPoll ?? completedResultCycle?.participantPoll ?? null;
                      const resultPollPath = completedResultPoll
                        ? completedResultPoll.participantType === "registered"
                          ? getRegisteredPollPath(completedResultPoll.id)
                          : completedResultPoll.shareCode
                            ? getPollAccessUrl(completedResultPoll.shareCode)
                            : null
                        : null;
                      const editablePoll = row.cycles.find((cycle) => cycle.status === "scheduled" && cycle.scheduledPoll && !cycle.scheduledPoll.seriesId)?.scheduledPoll ?? null;
                      const controlPoll = (row.cycles.find((cycle) => cycle.status === "live") ?? row.cycles.find((cycle) => cycle.status === "scheduled"))?.scheduledPoll ?? null;
                      const isNotStarted = Boolean(controlPoll?.manualStart && !controlPoll.startedAt && controlPoll.status === "scheduled");
                      const canStopPoll = row.hasAdminScope && Boolean(controlPoll) && !isNotStarted
                        && (row.status === "live" || Boolean(resolvedPoll.seriesId && row.pendingCycleCount > 0));
                      const cadenceLabel = POLL_CADENCE_OPTIONS.find((option) => option.value === resolvedPoll.recurrenceFrequency)?.label
                        ?? (resolvedPoll.recurrenceFrequency ? "Monthly" : null);
                      const groupNames = resolvedPoll.participantGroupIds.map((groupId) => participantGroups.find((group) => group.id === groupId)?.name ?? groupId).join(", ");
                      const isPollLocked = Boolean(row.participantPoll?.isLocked) && !row.hasAdminScope;
                      return (
                        <tr key={`poll-series-${row.id}`}>
                          <td>{row.title} {resolvedPoll.seriesId ? <span className="status-chip success">Recurring</span> : null}</td>
                          <td>{resolvedPoll.responseMode === "groups-named" ? "Groups only - Named" : resolvedPoll.responseMode === "groups-anonymous" ? "Groups only - Anonymous" : resolvedPoll.responseMode === "open-registered-anonymous" ? "Open - Registration" : "Open - Guest"}</td>
                          <td>{cadenceLabel ? <>{cadenceLabel}<br /><span className="muted-text">{row.pendingCycleCount} pending</span></> : "Up to 1 week"}</td>
                          <td>{isNotStarted ? "Not started" : formatShortDateTime(row.overallStartsAt)}</td>
                          <td>{resolvedPoll.questionIds.length}</td>
                          <td>{groupNames || "-"}</td>
                          <td>{resolvedPoll.totalResponses ?? 0}</td>
                          <td>{resolvedPoll.creatorDisplayName ?? formatPhoneNumberForDisplay(resolvedPoll.creatorIdentifier ?? resolvedPoll.createdBy, { showFullPhoneNumber: isSuperAdmin })}</td>
                          <td>
                            <div className="inline-actions">
                              {isPollLocked ? <button className="button-secondary small-button" type="button" onClick={() => handleOpenLockedPayment(resolvedPoll.participantGroupIds, resolvedPoll.startsAt)}>🔒 Locked</button> : null}
                              {!isPollLocked && row.status === "live" && pollPath ? <a className="status-chip success" href={pollPath} target="_blank" rel="noreferrer">Live</a> : null}
                              {isNotStarted ? <span className="status-chip warning">Not started</span> : row.status === "scheduled" ? <span className="status-chip warning">Upcoming</span> : null}
                              {row.hasAdminScope && isNotStarted && controlPoll ? <button className="button small-button" type="button" onClick={() => void handlePollLifecycleAction(controlPoll.id, "start-poll")}>Start</button> : null}
                              {canStopPoll && controlPoll ? <button className="button-secondary small-button" type="button" onClick={() => void handlePollLifecycleAction(controlPoll.id, "stop-poll")}>Stop</button> : null}
                              {resultPollPath ? <a className="button-secondary small-button" href={resultPollPath} target="_blank" rel="noreferrer">Results</a> : null}
                              {row.hasAdminScope && editablePoll && isNotStarted ? <button className="button-secondary small-button" type="button" onClick={() => handleStartEditingPoll(editablePoll)}>Edit</button> : null}
                            </div>
                            <br /><span className="muted-text">{isNotStarted ? "Closes" : "Ends"} {formatShortDateTime(resolvedPoll.endsAt)}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {pollFeedback ? <p className="muted-text">{pollFeedback}</p> : null}

            <div className="question-list">
              {false && filteredMergedPolls.map((poll) => {
                const resolvedPoll = poll.scheduledPoll ?? poll.participantPoll;

                if (!resolvedPoll) {
                  return null;
                }

                const scopeLabel =
                  poll.hasAdminScope && poll.hasParticipantScope
                    ? "Admin + participant"
                    : poll.hasAdminScope
                      ? "Created as admin"
                      : "Available as participant";
                const pollResultsCopy = poll.scheduledPoll
                  ? resolvedPoll.status === "completed"
                    ? null
                    : resolvedPoll.status === "live"
                      ? "This poll is live. Response summaries will populate here as participants submit."
                      : "This poll has not opened yet."
                  : "This poll is available in your participant scope.";
                const isOpenPoll = resolvedPoll.participantType === "open";
                const isCompletedOpenPoll = isOpenPoll && resolvedPoll.status === "completed";
                const isOpenPollExpanded = !isCompletedOpenPoll && expandedOpenPollResultIds.includes(resolvedPoll.id);
                const resolvedPollShareCode = resolvedPoll.shareCode ?? null;
                const resolvedPollAccessUrl = resolvedPoll.participantType === "registered"
                  ? getRegisteredPollPath(resolvedPoll.id)
                  : resolvedPollShareCode
                    ? getPollAccessUrl(resolvedPollShareCode)
                    : null;
                const showResolvedPollOpenAction = Boolean(resolvedPollAccessUrl);
                const showResolvedPollAccessDetails = resolvedPoll.participantType === "open"
                  && showResolvedPollOpenAction
                  && resolvedPoll.status !== "completed";

                if (isOpenPoll) {
                  return (
                    <article className="question-card result-card" key={`merged-poll-${poll.id}`}>
                      <div className="result-card-body">
                        {resolvedPoll.branding?.imageDataUrl || resolvedPoll.branding?.instituteName ? (
                          <div className="assessment-branding">
                            {resolvedPoll.branding.imageDataUrl ? (
                              <img alt="Institute branding" className="assessment-branding-image" src={resolvedPoll.branding.imageDataUrl} />
                            ) : null}
                            {resolvedPoll.branding.instituteName ? (
                              <div>
                                <p className="eyebrow">Institute</p>
                                <strong>{resolvedPoll.branding.instituteName}</strong>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                        <div className="question-head">
                          <strong>{resolvedPoll.title}</strong>
                          <div className="inline-actions">
                            <span className="status-chip success">{scopeLabel}</span>
                            <span className={`status-chip ${resolvedPoll.status === "live" ? "success" : "warning"}`}>
                              {resolvedPoll.status}
                            </span>
                            {!isCompletedOpenPoll ? (
                              <button
                                aria-expanded={isOpenPollExpanded}
                                className="button-secondary small-button"
                                type="button"
                                onClick={() => toggleOpenPollResultDetails(resolvedPoll.id)}
                              >
                                {isOpenPollExpanded ? "-" : "+"}
                              </button>
                            ) : null}
                          </div>
                        </div>
                        <div className="form-stack">
                          <div>
                            <p className="eyebrow">Results</p>
                            {pollResultsCopy ? <p className="muted-text">{pollResultsCopy}</p> : null}
                          </div>
                          {showResolvedPollOpenAction ? (
                            <div className="inline-actions">
                              <a
                                className="button-secondary small-button"
                                href={resolvedPollAccessUrl ?? undefined}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {resolvedPoll.status === "live" ? "Respond to poll" : "Open poll page"}
                              </a>
                            </div>
                          ) : null}
                          {isOpenPollExpanded ? (
                            <div className="form-stack">
                              <p className="muted-text">Starts: {formatShortDateTime(resolvedPoll.startsAt)}</p>
                              <p className="muted-text">Ends: {formatShortDateTime(resolvedPoll.endsAt)}</p>
                              <p className="muted-text">Questions: {resolvedPoll.questionIds.length}</p>
                              <p className="muted-text">Poll link: Open for all</p>
                              <p className="muted-text">Anonymity: {resolvedPoll.anonymous ? "Anonymous" : "Named"}</p>
                              {showResolvedPollAccessDetails ? (
                                <div className="form-stack">
                                  <div className="inline-actions">
                                    <button
                                      className="button-secondary small-button"
                                      type="button"
                                      onClick={() =>
                                        resolvedPollAccessUrl
                                          ? void handleCopyLink(`open-poll-${resolvedPoll.id}`, resolvedPollAccessUrl)
                                          : undefined
                                      }
                                    >
                                      {copiedLinkKey === `open-poll-${resolvedPoll.id}` ? "Copied" : "Copy link"}
                                    </button>
                                  </div>
                                  {pollQrCodes[resolvedPoll.id] ? (
                                    <img alt={`QR code for ${resolvedPoll.title}`} height={180} src={pollQrCodes[resolvedPoll.id]} width={180} />
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                }

                return (
                  <details className="question-card result-card" key={`merged-poll-${poll.id}`}>
                    <summary className="result-card-summary">
                      <div className="result-card-summary-main">
                        <strong>{resolvedPoll.title}</strong>
                        <span className="result-card-summary-meta">{formatShortDateTime(resolvedPoll.startsAt)}</span>
                      </div>
                      <span className={`status-chip ${resolvedPoll.status === "live" ? "success" : "warning"}`}>
                        {resolvedPoll.status}
                      </span>
                    </summary>
                    <div className="result-card-body">
                      {resolvedPoll.branding?.imageDataUrl || resolvedPoll.branding?.instituteName ? (
                        <div className="assessment-branding">
                          {resolvedPoll.branding.imageDataUrl ? (
                            <img alt="Institute branding" className="assessment-branding-image" src={resolvedPoll.branding.imageDataUrl} />
                          ) : null}
                          {resolvedPoll.branding.instituteName ? (
                            <div>
                              <p className="eyebrow">Institute</p>
                              <strong>{resolvedPoll.branding.instituteName}</strong>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                      <div className="question-head">
                        <strong>{resolvedPoll.title}</strong>
                        <div className="inline-actions">
                          <span className="status-chip success">{scopeLabel}</span>
                          <span className={`status-chip ${resolvedPoll.status === "live" ? "success" : "warning"}`}>
                            {resolvedPoll.status}
                          </span>
                        </div>
                      </div>
                      <p className="muted-text">Starts: {formatShortDateTime(resolvedPoll.startsAt)}</p>
                      <p className="muted-text">Ends: {formatShortDateTime(resolvedPoll.endsAt)}</p>
                      <p className="muted-text">Questions: {resolvedPoll.questionIds.length}</p>
                      <p className="muted-text">Poll link: {resolvedPoll.shareCode ? (resolvedPoll.openPollRequiresRegistration ? "Open, registration required" : "Open, guest responses allowed") : "Use group link"}</p>
                      <p className="muted-text">Anonymity: {resolvedPoll.anonymous ? "Anonymous" : "Named"}</p>
                      {resolvedPoll.participantType === "registered" ? (
                        <p className="muted-text">
                          Groups: {resolvedPoll.participantGroupIds.length
                            ? resolvedPoll.participantGroupIds
                                .map((groupId) => participantGroups.find((group) => group.id === groupId)?.name ?? "Unknown group")
                                .join(", ")
                            : "None"}
                        </p>
                      ) : null}
                      {showResolvedPollOpenAction || showResolvedPollAccessDetails ? (
                        <div className="form-stack">
                          <div className="inline-actions">
                            {showResolvedPollAccessDetails ? (
                              <button
                                className="button-secondary small-button"
                                type="button"
                                onClick={() =>
                                  resolvedPollAccessUrl
                                    ? void handleCopyLink(`results-poll-${resolvedPoll.id}`, resolvedPollAccessUrl)
                                    : undefined
                                }
                              >
                                {copiedLinkKey === `results-poll-${resolvedPoll.id}` ? "Copied" : "Copy link"}
                              </button>
                            ) : null}
                            {showResolvedPollOpenAction ? (
                            <a
                              className="button-secondary small-button"
                              href={resolvedPollAccessUrl ?? undefined}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {resolvedPoll.status === "live" ? "Respond to poll" : "Open poll page"}
                            </a>
                            ) : null}
                          </div>
                          {showResolvedPollAccessDetails && pollQrCodes[resolvedPoll.id] ? (
                            <img alt={`QR code for ${resolvedPoll.title}`} height={180} src={pollQrCodes[resolvedPoll.id]} width={180} />
                          ) : null}
                        </div>
                      ) : null}
                      {pollResultsCopy ? <p className="muted-text">{pollResultsCopy}</p> : null}
                    </div>
                  </details>
                );
              })}
            </div>
            </div>
          ) : (
            <div className="empty-state">
              <p className="muted-text">No polls match this view yet.</p>
            </div>
          )}
        </div>
      </CollapsibleWorkspaceSection>
            </>
          )}

        </div>
      </div>

    </div>
  );
}
