export const MIN_OPTION_COUNT = 2;
export const MAX_OPTION_COUNT = 10;
export const GAME_QUESTION_COUNT = 20;
export const LEGACY_GAME_QUESTION_DURATION_MS = 15_000;
export const GAME_QUESTION_DURATION_MS = 30_000;
export const GAME_LAUNCH_COUNTDOWN_MS = 60_000;
export const GAME_QUESTION_READY_FALLBACK_MS = 5_000;
export const GAME_CORRECT_POINTS = [50, 30, 10, 5, 5] as const;
export const GAME_INCORRECT_POINTS = -5;

function getParticipantIdentifierCandidates(value: string) {
  const normalized = (value ?? "").trim().toLowerCase();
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

export function participantIdentifiersMatch(left: string, right: string) {
  const leftCandidates = getParticipantIdentifierCandidates(left ?? "");

  return Array.from(getParticipantIdentifierCandidates(right ?? "")).some((candidate) =>
    leftCandidates.has(candidate),
  );
}

export function dedupeParticipantIdentifiers(identifiers: string[]) {
  return identifiers.reduce<string[]>((uniqueIdentifiers, identifier) => {
    const normalizedIdentifier = (identifier ?? "").trim();

    if (
      normalizedIdentifier
      && !uniqueIdentifiers.some((candidate) =>
        participantIdentifiersMatch(candidate, normalizedIdentifier),
      )
    ) {
      uniqueIdentifiers.push(normalizedIdentifier);
    }

    return uniqueIdentifiers;
  }, []);
}

export type QuestionType = "objective" | "ordering";

// A single-answer question stores one option index; multi-answer and ordering questions store an array of option indexes.
export type AnswerValue = number | number[];

export type ObjectiveQuestion = {
  correctOptionIndex: number;
  // All correct options for multi-answer objective questions. Always includes correctOptionIndex.
  correctOptionIndexes?: number[];
  id: string;
  imageDataUrl?: string | null;
  options: string[];
  prompt: string;
  // "ordering" questions store their options in the correct order.
  questionType?: QuestionType;
};

export type QuestionDraft = {
  correctOptionIndex: number;
  correctOptionIndexes?: number[];
  imageDataUrl?: string | null;
  options: string[];
  prompt: string;
  questionType?: QuestionType;
};

export function getQuestionType(question: Pick<ObjectiveQuestion, "questionType">): QuestionType {
  return question.questionType === "ordering" ? "ordering" : "objective";
}

export function getCorrectOptionIndexes(
  question: Pick<ObjectiveQuestion, "correctOptionIndex" | "correctOptionIndexes" | "options" | "questionType">,
): number[] {
  if (getQuestionType(question) === "ordering") {
    return question.options.map((_, index) => index);
  }

  const indexes = (question.correctOptionIndexes ?? []).filter(
    (index) => Number.isInteger(index) && index >= 0 && index < question.options.length,
  );

  return indexes.length ? Array.from(new Set(indexes)).sort((left, right) => left - right) : [question.correctOptionIndex];
}

export function allowsMultipleAnswers(question: Pick<ObjectiveQuestion, "correctOptionIndex" | "correctOptionIndexes" | "options" | "questionType">) {
  return getQuestionType(question) === "objective" && getCorrectOptionIndexes(question).length > 1;
}

export function isAnswerProvided(answer: AnswerValue | undefined | null) {
  return typeof answer === "number" || (Array.isArray(answer) && answer.length > 0);
}

export function isAnswerCorrect(
  question: Pick<ObjectiveQuestion, "correctOptionIndex" | "correctOptionIndexes" | "options" | "questionType">,
  answer: AnswerValue | undefined | null,
) {
  if (!isAnswerProvided(answer)) {
    return false;
  }

  if (getQuestionType(question) === "ordering") {
    return Array.isArray(answer)
      && answer.length === question.options.length
      && answer.every((optionIndex, position) => optionIndex === position);
  }

  const correctIndexes = getCorrectOptionIndexes(question);
  const selectedIndexes = Array.isArray(answer) ? answer : [answer as number];

  return correctIndexes.length === new Set(selectedIndexes).size
    && selectedIndexes.every((index) => correctIndexes.includes(index));
}

export function isAnswerValidForQuestion(
  question: Pick<ObjectiveQuestion, "correctOptionIndex" | "correctOptionIndexes" | "options" | "questionType">,
  answer: unknown,
) {
  const optionCount = question.options.length;
  const isOptionIndex = (value: unknown): value is number =>
    typeof value === "number" && Number.isInteger(value) && value >= 0 && value < optionCount;

  if (getQuestionType(question) === "ordering") {
    return Array.isArray(answer)
      && answer.length === optionCount
      && answer.every(isOptionIndex)
      && new Set(answer).size === optionCount;
  }

  if (Array.isArray(answer)) {
    return allowsMultipleAnswers(question)
      && answer.length > 0
      && answer.every(isOptionIndex)
      && new Set(answer).size === answer.length;
  }

  return isOptionIndex(answer);
}

// Deterministic participant-specific order for ordering questions; never returns the correct order.
export function shuffleOrderingIndexesWithSeed(optionCount: number, seedInput: string) {
  const identity = Array.from({ length: optionCount }, (_, index) => index);

  if (optionCount < 2) {
    return identity;
  }

  let shuffled = shuffleWithSeed(identity, seedInput);

  for (let attempt = 1; shuffled.every((value, index) => value === index) && attempt < 8; attempt += 1) {
    shuffled = shuffleWithSeed(identity, `${seedInput}:${attempt}`);
  }

  return shuffled.every((value, index) => value === index) ? [...identity.slice(1), identity[0]] : shuffled;
}

export type TestResult = {
  correctMarks?: number;
  attemptedCount: number;
  assignedParticipantCount?: number;
  correctCount: number;
  elapsedMs: number;
  incorrectCount: number;
  rank?: number;
  rankedParticipantCount?: number;
  totalCount: number;
};

export type QuestionImportSource = "manual" | "ocr-import" | "sample";

export type PersistentQuestion = ObjectiveQuestion & {
  createdAt: string;
  createdBy: string | null;
  isTaggedIncorrect?: boolean;
  poolIds: string[];
  source: QuestionImportSource;
  tagDescription?: string | null;
  updatedAt: string;
};

export type QuestionPool = {
  createdAt: string;
  createdBy: string | null;
  description: string;
  id: string;
  name: string;
  questionIds: string[];
  sharedWithIdentifiers: string[];
  updatedAt: string;
};

export type PollQuestionDraft = {
  // A data URL when uploading; the saved image link afterwards.
  imageUrl?: string | null;
  options: string[];
  prompt: string;
  // "ordering" polls ask respondents to rank every option.
  questionType?: QuestionType;
  topic: string;
};

export type PollQuestionReport = {
  createdAt: string;
  pollId: string;
  reason: string;
  reporterIdentifier: string;
  resolvedAt: string | null;
};

export type PersistentPollQuestion = PollQuestionDraft & {
  createdAt: string;
  createdBy: string | null;
  id: string;
  isTagged?: boolean;
  reports?: PollQuestionReport[];
  // Set when a reported question was edited for future polls; the old version stays hidden.
  retiredAt?: string | null;
  updatedAt: string;
};

export type PollParticipantType = "open" | "registered";

export type PollResponseMode =
  | "groups-named"
  | "groups-anonymous"
  | "open-registered-anonymous"
  | "open-unregistered-anonymous";

export type PollRecurrenceFrequency = "weekly" | "biweekly" | "four-weekly" | "monthly" | "quarterly";

// A repeating poll runs exactly this many back-to-back instances.
export const POLL_SERIES_INSTANCE_COUNT = 10;
// A single poll closes one week after it is scheduled if never started, and one week after it is started.
export const POLL_MAX_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

export type PollRecurrenceCycle = {
  cycleIndex: number;
  endsAt: string;
  startsAt: string;
};

export type AppointmentDailyHours = {
  weekday: number;
  workingHours: string;
  workingHoursSecondWindow: string;
};

export type AppointmentLocation = {
  address: string;
  dailyHours?: AppointmentDailyHours[];
  id: string;
  locationLink?: string;
  name: string;
  workingHours: string;
  workingHoursSecondWindow: string;
  workingDays: string;
};

export type AppointmentLocationHoursOverride = {
  locationId: string;
  workingHours: string;
  workingHoursSecondWindow: string;
};

export type AppointmentDateHoursOverride = {
  dateKey: string;
  locations: AppointmentLocationHoursOverride[];
};

export type AppointmentWeeklyHoursOverride = {
  locations: AppointmentLocationHoursOverride[];
  weekday: number;
};

export type WorkspaceBranding = {
  address: string;
  advanceBookingWeeks: number | null;
  appointmentDateOverrides?: {
    closedDateKeys: string[];
    openedDateKeys: string[];
  };
  appointmentShareCode: string | null;
  appointmentDateHoursOverrides?: AppointmentDateHoursOverride[];
  appointmentLocations?: AppointmentLocation[];
  appointmentNotesPrompt: string;
  appointmentWeeklyHoursOverrides?: AppointmentWeeklyHoursOverride[];
  appointmentsPerSlot: number | null;
  breakHours: string;
  createdAt?: string | null;
  imageDataUrl: string | null;
  instituteName: string;
  justAddToList: boolean;
  profileImageDataUrl: string | null;
  promotionalImageDataUrls?: string[];
  recurringBookingLimit?: number | null;
  recurringBookingsEnabled?: boolean;
  showRemainingBookings: boolean;
  slotDurationMinutes: number | null;
  workingHoursSecondWindow: string;
  workingDays: string;
  workingHours: string;
};

export type ScheduledPoll = {
  anonymous: boolean;
  branding?: WorkspaceBranding | null;
  createdAt: string;
  createdBy: string | null;
  creatorDisplayName?: string | null;
  creatorIdentifier?: string | null;
  endsAt: string;
  groupNames?: string[];
  hasSubmitted?: boolean;
  isLocked?: boolean;
  id: string;
  // Single polls are started by the creator; until then they stay "scheduled" and close after one week.
  manualStart?: boolean;
  startedAt?: string | null;
  stoppedAt?: string | null;
  openPollRequiresRegistration?: boolean;
  participantGroupIds: string[];
  participantType: PollParticipantType;
  questionIds: string[];
  recurrenceCycleCount?: number | null;
  recurrenceCycleIndex?: number | null;
  recurrenceFrequency?: PollRecurrenceFrequency | null;
  responseMode?: PollResponseMode;
  seriesId?: string | null;
  shareCode: string | null;
  startsAt: string;
  status: ScheduledTestStatus;
  title: string;
  totalResponses?: number;
  updatedAt: string;
};

export type PollAttempt = {
  // An option index, or for ordering questions the option indexes from first to last choice.
  answers: Record<string, AnswerValue | undefined>;
  completedAt: string;
  id: string;
  participantName?: string;
  pollId: string;
  startedAt: string;
  userId: string;
};

export type ParticipantProfile = {
  createdAt: string;
  id: string;
  identifier: string;
  label: string;
  updatedAt: string;
};

export type ParticipantGroup = {
  adminIdentifiers?: string[];
  adminShareCodesByIdentifier?: Record<string, string>;
  attendanceTrackingEnabled?: boolean;
  createdAt: string;
  creatorPayoutReady?: boolean;
  description: string;
  id: string;
  inviteJoinMode: ParticipantGroupInviteJoinMode;
  linkedPayoutAccountId?: string | null;
  monthlyPaymentAmountInr?: number | null;
  name: string;
  ownerIdentifier: string | null;
  ownerLabel?: string | null;
  participantIds: string[];
  paymentTrackingEnabled?: boolean;
  paymentCommitment?: string | null;
  shareCode: string | null;
  updatedAt: string;
};

export const GROUP_PAYMENT_COMMITMENT_MAX_LENGTH = 100;

export const GROUP_PAYMENT_DEFAULT_COMMITMENT = "The group creator has not added a commitment note yet.";

// Razorpay settles on a T+2 working-day cycle; weekends are skipped. Bank holidays can add a day.
export function estimateGroupPaymentSettlementAt(paidAtIso: string, workingDays = 2) {
  const date = new Date(paidAtIso);
  let remaining = workingDays;

  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    const weekday = date.getUTCDay();

    if (weekday !== 0 && weekday !== 6) {
      remaining -= 1;
    }
  }

  return date.toISOString();
}

export function normalizeGroupPaymentCommitment(value: unknown) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, GROUP_PAYMENT_COMMITMENT_MAX_LENGTH) : "";
}

export type ParticipantGroupInviteJoinMode = "approval-required" | "automatic";

export type GroupJoinRequestStatus = "pending" | "accepted" | "rejected";

export type GroupJoinRequestType = "admin-invite" | "user-request";

export type GroupJoinRequest = {
  adminGroupId: string;
  adminIdentifier: string;
  adminGroupName: string;
  adminLabel: string;
  id: string;
  introducedByAdminIdentifier?: string | null;
  introducedByAdminLabel?: string | null;
  requestedAt: string;
  requesterId: string;
  requesterLabel: string;
  resolvedAt: string | null;
  status: GroupJoinRequestStatus;
  requestType: GroupJoinRequestType;
};

export type GroupMembershipStatus =
  | "creator"
  | "member"
  | "requested"
  | "left"
  | "removed"
  | "rejected";

export type GroupAttendanceStatus = "present" | "absent";

export type GroupPaymentSettlementStatus = "processing" | "settled";

export type GroupMonthlyPaymentRecord = {
  amountInr: number;
  commitmentText?: string | null;
  estimatedSettlementAt?: string | null;
  orderId?: string | null;
  paidAt: string;
  paymentId?: string | null;
  // Records created before settlement tracking have no status and count as settled.
  settledAt?: string | null;
  settlementId?: string | null;
  settlementStatus?: GroupPaymentSettlementStatus;
  transactionId?: string | null;
  transferId?: string | null;
};

export type GroupMembershipRecord = {
  attendanceByDateKey?: Record<string, GroupAttendanceStatus>;
  autopayCancelledAt?: string | null;
  autopayEnabled?: boolean;
  autopayExpiresAt?: string | null;
  autopayMonths?: number | null;
  autopayStartedAt?: string | null;
  autopayStatus?: "active" | "cancelled" | null;
  autopaySubscriptionId?: string | null;
  createdAt: string;
  endedAt: string | null;
  groupId: string;
  groupName: string;
  id: string;
  introducedByAdminIdentifier?: string | null;
  introducedByAdminLabel?: string | null;
  isGroupAdmin?: boolean;
  joinedAt: string | null;
  ownerIdentifier: string;
  ownerLabel: string;
  paymentsByMonthKey?: Record<string, GroupMonthlyPaymentRecord>;
  requestId?: string | null;
  status: GroupMembershipStatus;
  updatedAt: string;
  userIdentifier: string;
  userLabel: string;
};

export type ScheduledTestStatus = "scheduled" | "live" | "completed";

export type ScheduledTestInviteJoinMode = "approval-required" | "automatic";

export type AnswerKeyChange = {
  changedAt: string;
  changedByLabel: string;
  id: string;
  newKey: string;
  previousKey: string;
  questionId: string;
  questionPrompt: string;
};

export type ScheduledTest = {
  answerKeyChanges?: AnswerKeyChange[];
  assessmentKind?: "standard" | "instant";
  rulesVersion?: 2;
  countdownStartedAt?: string | null;
  startedAt?: string | null;
  participantSessions?: TestParticipantSession[];
  branding?: WorkspaceBranding | null;
  createdAt: string;
  createdBy: string | null;
  creatorDisplayName?: string | null;
  creatorIdentifier?: string | null;
  durationMinutes: number;
  id: string;
  inviteJoinMode: ScheduledTestInviteJoinMode;
  participantGroupIds: string[];
  participantIds: string[];
  poolId: string;
  questionIds: string[];
  questionCount: number;
  resolvedParticipantIdentifiers: string[];
  sendWhatsAppNotification?: boolean;
  seriesId?: string | null;
  repeatStepDays?: number | null;
  shareCode: string | null;
  startsAt: string;
  status: ScheduledTestStatus;
  title: string;
  updatedAt: string;
  whatsAppReminderSentAt?: string | null;
};

export type TestParticipantSession = {
  identifier: string;
  participantName: string;
  joinedAt: string;
  startedAt: string | null;
  answers: Record<string, AnswerValue | undefined>;
  elapsedMs?: number;
  updatedAt?: string;
  revision: number;
  submittedAt: string | null;
};

export type ScheduledGameStatus = "upcoming" | "countdown" | "ongoing" | "completed";

export type GameCreatorRole = "participant" | "spectator";

export type GameAnswerKind = "submitted" | "timeout";

export type GameParticipant = {
  acceptedAt: string | null;
  identifier: string;
  label: string;
  questionStartedAt?: string[];
};

export type GameAnswer = {
  answeredAt: string;
  elapsedMs?: number;
  kind?: GameAnswerKind;
  isCorrect: boolean;
  optionIndex: number | null;
  participantIdentifier: string;
  points: number;
  questionIndex: number;
  responsePosition?: number | null;
};

export type GamePresentedQuestion = {
  correctOptionIndex: number;
  id: string;
  imageDataUrl?: string | null;
  options: string[];
  originalOptionIndexes: number[];
  prompt: string;
};

export type ScheduledGame = {
  answers: GameAnswer[];
  completedAt: string | null;
  countdownStartedAt?: string | null;
  createdAt: string;
  createdBy: string | null;
  creatorRole?: GameCreatorRole | null;
  creatorIdentifier: string;
  id: string;
  participantGroupId: string;
  participantGroupIds?: string[];
  participants: GameParticipant[];
  poolId: string;
  presentedQuestions?: GamePresentedQuestion[];
  questionPreparedAt?: string[];
  questionReadyParticipantIdentifiers?: string[][];
  questionStartedAt?: string[];
  questionIds: string[];
  rulesVersion?: 1 | 2 | 3 | 4;
  sendWhatsAppNotification?: boolean;
  startedAt: string | null;
  title: string;
  updatedAt: string;
};

export type GameLeaderboardEntry = {
  participantIdentifier: string;
  participantLabel: string;
  points: number;
  rank: number;
};

export type TestAttempt = {
  answers: Record<string, AnswerValue | undefined>;
  completedAt: string;
  id: string;
  participantName?: string;
  result: TestResult;
  startedAt: string;
  testId: string;
  userId: string;
};

export type TestQuestionReport = {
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

export type TestHistoryEntry = {
  attemptId: string;
  completedAt: string;
  correctCount: number;
  elapsedMs: number;
  incorrectCount: number;
  participantId: string;
  participantName?: string;
  rank?: number;
  status: "missed" | "submitted";
  testId: string;
  testTitle: string;
  totalCount: number;
};

export type TestLeaderboardEntry = {
  attemptId: string;
  completedAt: string;
  correctCount: number;
  elapsedMs: number;
  incorrectCount: number;
  marks: number;
  participantId: string;
  participantName?: string;
  rank: number;
  totalCount: number;
  unansweredCount: number;
};

export type TestLeaderboard = {
  assignedParticipantCount: number;
  endsAt: string;
  entries: TestLeaderboardEntry[];
  startsAt: string;
  submittedCount: number;
  testId: string;
  testTitle: string;
};

export type TestingWorkspaceState = {
  apportionDirectory?: import("./apportion").ApportionDirectory;
  attempts: TestAttempt[];
  games: ScheduledGame[];
  groupJoinRequests: GroupJoinRequest[];
  groupMemberships?: GroupMembershipRecord[];
  pollAttempts: PollAttempt[];
  participantGroups: ParticipantGroup[];
  participants: ParticipantProfile[];
  pollQuestions: PersistentPollQuestion[];
  pools: QuestionPool[];
  questions: PersistentQuestion[];
  questionReports: TestQuestionReport[];
  scheduledPolls: ScheduledPoll[];
  scheduledTests: ScheduledTest[];
  workspaceAppointmentShareCodesByActor: Record<string, string>;
  workspaceBranding: WorkspaceBranding | null;
  workspaceBrandingByActor: Record<string, WorkspaceBranding>;
};

export function getGameQuestionPoints(correctPosition: number | null) {
  if (correctPosition === null) {
    return GAME_INCORRECT_POINTS;
  }

  return GAME_CORRECT_POINTS[correctPosition] ?? 0;
}

export function getRapidGameDeadline(game: Pick<ScheduledGame, "countdownStartedAt">) {
  return game.countdownStartedAt
    ? Date.parse(game.countdownStartedAt) + GAME_LAUNCH_COUNTDOWN_MS + GAME_QUESTION_COUNT * GAME_QUESTION_DURATION_MS
    : null;
}

export function getRapidParticipantQuestionIndex(game: ScheduledGame, participant: GameParticipant, nowMs = Date.now()) {
  if (getGameStatus(game, nowMs) !== "ongoing" || !participant.acceptedAt) return null;
  const starts = participant.questionStartedAt ?? [];
  const answeredIndices = new Set(
    game.answers
      .filter((answer) => participantIdentifiersMatch(answer.participantIdentifier, participant.identifier))
      .map((answer) => answer.questionIndex),
  );
  for (let index = 0; index < GAME_QUESTION_COUNT; index += 1) {
    if (answeredIndices.has(index)) continue;
    if (!starts[index] || nowMs < Date.parse(starts[index]) + GAME_QUESTION_DURATION_MS) return index;
  }
  return null;
}

export function reconcileRapidGame(game: ScheduledGame, nowMs = Date.now()) {
  if (game.rulesVersion !== 4 || game.completedAt || !game.countdownStartedAt) return;
  const launch = Date.parse(game.countdownStartedAt) + GAME_LAUNCH_COUNTDOWN_MS;
  if (nowMs < launch) return;
  const previous = JSON.stringify(game);
  game.startedAt = new Date(launch).toISOString();
  const globalDeadline = getRapidGameDeadline(game)!;
  const participants = game.participants.filter((participant) => participant.acceptedAt);
  for (const participant of participants) {
    for (let index = 0; index < GAME_QUESTION_COUNT; index += 1) {
      const start = participant.questionStartedAt?.[index];
      const deadline = start ? Math.min(Date.parse(start) + GAME_QUESTION_DURATION_MS, globalDeadline) : globalDeadline;
      if (nowMs < deadline || game.answers.some((answer) =>
        answer.questionIndex === index && participantIdentifiersMatch(answer.participantIdentifier, participant.identifier))) continue;
      game.answers.push({
        answeredAt: new Date(deadline).toISOString(), elapsedMs: start ? deadline - Date.parse(start) : 0,
        kind: "timeout", isCorrect: false, optionIndex: null, participantIdentifier: participant.identifier,
        points: GAME_INCORRECT_POINTS, questionIndex: index, responsePosition: null,
      });
    }
  }
  for (let index = 0; index < GAME_QUESTION_COUNT; index += 1) {
    const correct = game.answers.filter((answer) => answer.questionIndex === index && answer.isCorrect)
      .sort((left, right) => (left.elapsedMs ?? 0) - (right.elapsedMs ?? 0)
        || left.participantIdentifier.localeCompare(right.participantIdentifier));
    correct.forEach((answer, position) => {
      answer.responsePosition = position + 1;
      answer.points = getGameQuestionPoints(position);
    });
  }
  const allResolved = participants.length > 0 && participants.every((participant) =>
    game.answers.filter((answer) => participantIdentifiersMatch(answer.participantIdentifier, participant.identifier)).length === GAME_QUESTION_COUNT);
  if (nowMs >= globalDeadline || allResolved) game.completedAt = new Date(Math.min(nowMs, globalDeadline)).toISOString();
  if (previous !== JSON.stringify(game)) game.updatedAt = new Date(nowMs).toISOString();
}

export function getGameQuestionDurationMs(game: Pick<ScheduledGame, "rulesVersion">) {
  return game.rulesVersion === 2 || game.rulesVersion === 3 || game.rulesVersion === 4
    ? GAME_QUESTION_DURATION_MS
    : LEGACY_GAME_QUESTION_DURATION_MS;
}

export function getNextGameQuestionStartedAt(
  transitionAtMs: number,
  observedAtMs: number,
) {
  return new Date(Math.max(transitionAtMs, observedAtMs)).toISOString();
}

export function getGameStatus(
  game: Pick<ScheduledGame, "completedAt" | "countdownStartedAt" | "questionPreparedAt" | "questionStartedAt" | "rulesVersion" | "startedAt">,
  nowMs = Date.now(),
): ScheduledGameStatus {
  if (game.completedAt) {
    return "completed";
  }

  if (game.rulesVersion === 4) {
    if (!game.countdownStartedAt) return "upcoming";
    const launch = Date.parse(game.countdownStartedAt) + GAME_LAUNCH_COUNTDOWN_MS;
    if (nowMs < launch) return "countdown";
    return nowMs >= launch + GAME_QUESTION_COUNT * GAME_QUESTION_DURATION_MS ? "completed" : "ongoing";
  }

  if ((game.rulesVersion === 2 || game.rulesVersion === 3) && game.countdownStartedAt && !game.startedAt) {
    if (game.rulesVersion === 3 && game.questionPreparedAt?.length) {
      return "ongoing";
    }
    return "countdown";
  }

  if (!game.startedAt) {
    return "upcoming";
  }

  if (game.rulesVersion === 2 || game.rulesVersion === 3) {
    const finalQuestionStartedAt = game.questionStartedAt?.[GAME_QUESTION_COUNT - 1];
    return finalQuestionStartedAt
      && nowMs >= new Date(finalQuestionStartedAt).getTime() + GAME_QUESTION_DURATION_MS
      ? "completed"
      : "ongoing";
  }

  const endsAt = new Date(game.startedAt).getTime()
    + GAME_QUESTION_COUNT * getGameQuestionDurationMs(game);

  return nowMs >= endsAt ? "completed" : "ongoing";
}

export function getGameQuestionIndex(
  game: Pick<ScheduledGame, "completedAt" | "countdownStartedAt" | "questionPreparedAt" | "questionStartedAt" | "rulesVersion" | "startedAt">,
  nowMs = Date.now(),
) {
  if (!game.startedAt || getGameStatus(game, nowMs) !== "ongoing") {
    return null;
  }

  if (game.rulesVersion === 2 || game.rulesVersion === 3) {
    const questionStartedAt = game.questionStartedAt ?? [];

    for (let index = Math.min(questionStartedAt.length, GAME_QUESTION_COUNT) - 1; index >= 0; index -= 1) {
      if (new Date(questionStartedAt[index]).getTime() <= nowMs) {
        return index;
      }
    }

    return null;
  }

  return Math.min(
    GAME_QUESTION_COUNT - 1,
    Math.floor((nowMs - new Date(game.startedAt).getTime()) / getGameQuestionDurationMs(game)),
  );
}

export function getGamePresentedQuestionIndex(
  game: Pick<ScheduledGame, "completedAt" | "countdownStartedAt" | "questionPreparedAt" | "questionStartedAt" | "rulesVersion" | "startedAt">,
  nowMs = Date.now(),
) {
  if (game.rulesVersion !== 3) {
    return getGameQuestionIndex(game, nowMs);
  }

  if (game.completedAt || getGameStatus(game, nowMs) !== "ongoing") {
    return null;
  }

  return game.questionPreparedAt?.length
    ? Math.min(game.questionPreparedAt.length, GAME_QUESTION_COUNT) - 1
    : null;
}

export function getGameQuestionDeadline(
  game: Pick<ScheduledGame, "completedAt" | "countdownStartedAt" | "questionPreparedAt" | "questionStartedAt" | "rulesVersion" | "startedAt">,
  questionIndex: number,
) {
  if (game.rulesVersion === 2 || game.rulesVersion === 3) {
    const questionStartedAt = game.questionStartedAt?.[questionIndex];
    return questionStartedAt
      ? new Date(new Date(questionStartedAt).getTime() + GAME_QUESTION_DURATION_MS).toISOString()
      : null;
  }

  return game.startedAt
    ? new Date(
        new Date(game.startedAt).getTime()
        + (questionIndex + 1) * getGameQuestionDurationMs(game),
      ).toISOString()
    : null;
}

export function buildGameLeaderboard(
  game: Pick<ScheduledGame, "answers" | "participants">,
): GameLeaderboardEntry[] {
  const pointsByParticipant = new Map<string, number>();

  for (const answer of game.answers) {
    pointsByParticipant.set(
      answer.participantIdentifier,
      (pointsByParticipant.get(answer.participantIdentifier) ?? 0) + answer.points,
    );
  }

  return game.participants
    .filter((participant) => participant.acceptedAt)
    .map((participant) => ({
      participantIdentifier: participant.identifier,
      participantLabel: participant.label,
      points: pointsByParticipant.get(participant.identifier) ?? 0,
      rank: 0,
    }))
    .sort((left, right) =>
      right.points - left.points
      || left.participantLabel.localeCompare(right.participantLabel),
    )
    .map((entry, _index, entries) => ({
      ...entry,
      rank: entries.findIndex((candidate) => candidate.points === entry.points) + 1,
    }));
}

export type ImportIssue = {
  code:
    | "answer"
    | "format"
    | "options"
    | "prompt"
    | "validation";
  message: string;
};

export type ImportCandidate = {
  draft: QuestionDraft;
  id: string;
  issues: ImportIssue[];
  rawText: string;
  valid: boolean;
};

export type BulkImportPreview = {
  candidates: ImportCandidate[];
  invalidCount: number;
  totalCount: number;
  validCount: number;
};

export type PollImportCandidate = {
  draft: PollQuestionDraft;
  id: string;
  issues: ImportIssue[];
  rawText: string;
  valid: boolean;
};

export type PollBulkImportPreview = {
  candidates: PollImportCandidate[];
  invalidCount: number;
  totalCount: number;
  validCount: number;
};

export const sampleQuestions: ObjectiveQuestion[] = [
  {
    correctOptionIndex: 1,
    id: "sample-1",
    options: [
      "HyperText Transfer Protocol",
      "HyperText Markup Language",
      "High Transfer Machine Language",
      "Home Tool Markup Language",
    ],
    prompt: "What does HTML stand for?",
  },
  {
    correctOptionIndex: 2,
    id: "sample-2",
    options: [
      "A database migration file",
      "A CSS reset sheet",
      "A function that returns a new array from an existing array",
      "A React component lifecycle hook",
    ],
    prompt: "In JavaScript, what does the `map` method do?",
  },
];

export function createQuestionId() {
  return `question-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createPollQuestionId() {
  return `poll-question-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createEntityId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function hashSeed(input: string) {
  let hash = 0;

  for (let index = 0; index < input.length; index += 1) {
    hash = (hash * 31 + input.charCodeAt(index)) >>> 0;
  }

  return hash;
}

function createSeededRandom(seedInput: string) {
  let seed = hashSeed(seedInput) || 1;

  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

function shuffleWithRandom<T>(items: T[], random: () => number) {
  const nextItems = [...items];

  for (let currentIndex = nextItems.length - 1; currentIndex > 0; currentIndex -= 1) {
    const swapIndex = Math.floor(random() * (currentIndex + 1));
    const nextItem = nextItems[currentIndex];
    nextItems[currentIndex] = nextItems[swapIndex];
    nextItems[swapIndex] = nextItem;
  }

  return nextItems;
}

export function shuffleWithSeed<T>(items: T[], seedInput: string) {
  return shuffleWithRandom(items, createSeededRandom(seedInput));
}

function isTailLockedOption(option: string) {
  return /^(all\s+of\s+the\s+above|both\s+[a-e]\s+and\s+[a-e])\b/i.test((option ?? "").trim());
}

export function shuffleOptionIndexesWithSeed(options: string[], seedInput: string): number[] {
  const fixedTailIndexes = options
    .map((option, optionIndex) => ({ option, optionIndex }))
    .filter(({ option }) => isTailLockedOption(option))
    .map(({ optionIndex }) => optionIndex);
  const movableIndexes = options
    .map((_, optionIndex) => optionIndex)
    .filter((optionIndex) => !fixedTailIndexes.includes(optionIndex));

  return [...shuffleWithSeed(movableIndexes, seedInput), ...fixedTailIndexes];
}

export type PresentedQuestion = {
  correctOptionIndex: number;
  displayOptions: string[];
  originalOptionIndexes: number[];
  question: ObjectiveQuestion;
};

export function selectQuestionIdsForScheduledTest(
  questionIds: string[],
  questionCount: number,
  seedInput: string,
) {
  if (questionCount >= questionIds.length) {
    return shuffleWithRandom(questionIds, createSeededRandom(seedInput));
  }

  const random = createSeededRandom(seedInput);
  const selectedQuestionIds = Array.from({ length: questionCount }, (_, bucketIndex) => {
    const startIndex = Math.floor((bucketIndex * questionIds.length) / questionCount);
    const endIndex = Math.floor(((bucketIndex + 1) * questionIds.length) / questionCount);
    const segment = questionIds.slice(startIndex, Math.max(startIndex + 1, endIndex));

    return segment[Math.floor(random() * segment.length)];
  });

  return shuffleWithRandom(selectedQuestionIds, random);
}

export function createPresentedQuestions(
  questions: ObjectiveQuestion[],
  seedInput: string,
): PresentedQuestion[] {
  const random = createSeededRandom(seedInput);
  const correctAnswerUsage = new Map<number, number>();
  const orderedQuestions = shuffleWithSeed(questions, `${seedInput}:question-order`);

  return orderedQuestions.map((question) => {
    if (getQuestionType(question) === "ordering") {
      const orderingIndexes = shuffleOrderingIndexesWithSeed(question.options.length, `${seedInput}:${question.id}:ordering`);

      return {
        correctOptionIndex: 0,
        displayOptions: orderingIndexes.map((optionIndex) => question.options[optionIndex]),
        originalOptionIndexes: orderingIndexes,
        question,
      } satisfies PresentedQuestion;
    }

    if (allowsMultipleAnswers(question)) {
      const multiIndexes = shuffleOptionIndexesWithSeed(question.options, `${seedInput}:${question.id}:multi`);

      return {
        correctOptionIndex: multiIndexes.indexOf(question.correctOptionIndex),
        displayOptions: multiIndexes.map((optionIndex) => question.options[optionIndex]),
        originalOptionIndexes: multiIndexes,
        question,
      } satisfies PresentedQuestion;
    }

    const fixedTailIndexes = question.options
      .map((option, optionIndex) => ({ option, optionIndex }))
      .filter(({ option }) => isTailLockedOption(option))
      .map(({ optionIndex }) => optionIndex);
    const movableIndexes = question.options
      .map((_, optionIndex) => optionIndex)
      .filter((optionIndex) => !fixedTailIndexes.includes(optionIndex));
    const correctOptionIsTailLocked = fixedTailIndexes.includes(question.correctOptionIndex);
    const tailIndexes = [...fixedTailIndexes];
    let frontIndexes: number[];
    let correctOptionIndex: number;

    if (correctOptionIsTailLocked) {
      frontIndexes = shuffleWithRandom(movableIndexes, random);
      correctOptionIndex = frontIndexes.length + tailIndexes.indexOf(question.correctOptionIndex);
    } else {
      const movableIndexesWithoutCorrect = movableIndexes.filter(
        (optionIndex) => optionIndex !== question.correctOptionIndex,
      );
      const shuffledOtherIndexes = shuffleWithRandom(movableIndexesWithoutCorrect, random);
      const candidatePositions = movableIndexes.map((_, position) => position);
      const lowestUsage = Math.min(
        ...candidatePositions.map((position) => correctAnswerUsage.get(position) ?? 0),
      );
      const leastUsedPositions = candidatePositions.filter(
        (position) => (correctAnswerUsage.get(position) ?? 0) === lowestUsage,
      );
      const targetPosition =
        leastUsedPositions[Math.floor(random() * leastUsedPositions.length)] ?? 0;

      frontIndexes = [];

      for (const position of candidatePositions) {
        if (position === targetPosition) {
          frontIndexes.push(question.correctOptionIndex);
          continue;
        }

        const nextOptionIndex = shuffledOtherIndexes.shift();

        if (typeof nextOptionIndex === "number") {
          frontIndexes.push(nextOptionIndex);
        }
      }

      correctOptionIndex = targetPosition;
    }

    correctAnswerUsage.set(correctOptionIndex, (correctAnswerUsage.get(correctOptionIndex) ?? 0) + 1);

    const originalOptionIndexes = [...frontIndexes, ...tailIndexes];

    return {
      correctOptionIndex,
      displayOptions: originalOptionIndexes.map((optionIndex) => question.options[optionIndex]),
      originalOptionIndexes,
      question,
    } satisfies PresentedQuestion;
  });
}

export function createQuestionFromDraft(draft: QuestionDraft): ObjectiveQuestion {
  const normalized = normalizeDraft(draft);

  return {
    correctOptionIndex: normalized.correctOptionIndex,
    ...(normalized.correctOptionIndexes ? { correctOptionIndexes: normalized.correctOptionIndexes } : {}),
    id: createQuestionId(),
    ...(normalized.imageDataUrl !== undefined ? { imageDataUrl: normalized.imageDataUrl } : {}),
    options: normalized.options,
    prompt: normalized.prompt,
    ...(normalized.questionType ? { questionType: normalized.questionType } : {}),
  };
}

export function createPersistentQuestion(
  draft: QuestionDraft,
  config?: {
    createdBy?: string | null;
    poolIds?: string[];
    source?: QuestionImportSource;
  },
): PersistentQuestion {
  const baseQuestion = createQuestionFromDraft(draft);
  const timestamp = new Date().toISOString();

  return {
    ...baseQuestion,
    createdAt: timestamp,
    createdBy: config?.createdBy ?? null,
    isTaggedIncorrect: false,
    poolIds: config?.poolIds ?? [],
    source: config?.source ?? "manual",
    updatedAt: timestamp,
  };
}

export function normalizePollQuestionDraft(draft: PollQuestionDraft): PollQuestionDraft {
  return {
    imageUrl: draft.imageUrl?.trim() || null,
    options: draft.options.map((option) => option.trim()),
    prompt: draft.prompt.trim(),
    questionType: draft.questionType === "ordering" ? "ordering" : "objective",
    topic: draft.topic.trim(),
  };
}

export function validatePollQuestionDraft(draft: PollQuestionDraft): string | null {
  const normalized = normalizePollQuestionDraft(draft);

  if (!normalized.prompt) {
    return "Poll question text is required.";
  }

  if (normalized.options.length < MIN_OPTION_COUNT) {
    return "Poll questions must include at least 2 options.";
  }

  if (normalized.options.length > MAX_OPTION_COUNT) {
    return "Poll questions can have at most 10 options (A to J).";
  }

  if (normalized.options.some((option) => !option)) {
    return "Each poll option must be filled in.";
  }

  return null;
}

export function createPersistentPollQuestion(
  draft: PollQuestionDraft,
  config?: {
    createdBy?: string | null;
  },
): PersistentPollQuestion {
  const normalized = normalizePollQuestionDraft(draft);
  const timestamp = new Date().toISOString();

  return {
    createdAt: timestamp,
    createdBy: config?.createdBy ?? null,
    id: createPollQuestionId(),
    imageUrl: normalized.imageUrl,
    options: normalized.options,
    prompt: normalized.prompt,
    questionType: normalized.questionType,
    topic: normalized.topic,
    updatedAt: timestamp,
  };
}

export function normalizeWorkspaceBranding(
  branding: WorkspaceBranding | null | undefined,
): WorkspaceBranding | null {
  if (!branding) {
    return null;
  }

  const instituteName = branding.instituteName?.trim() ?? "";
  const address = branding.address?.trim() ?? "";
  const imageDataUrl = branding.imageDataUrl?.trim() ?? null;
  const profileImageDataUrl = branding.profileImageDataUrl?.trim() ?? null;
  const promotionalImageDataUrls = (branding.promotionalImageDataUrls ?? [])
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, 4);
  const advanceBookingWeeks = [1, 2, 3, 4].includes(branding.advanceBookingWeeks ?? 0)
    ? branding.advanceBookingWeeks
    : null;
  const appointmentShareCode = branding.appointmentShareCode?.trim() || null;
  const validDateKey = /^\d{4}-\d{2}-\d{2}$/;
  const closedDateKeys = Array.from(new Set(
    (branding.appointmentDateOverrides?.closedDateKeys ?? [])
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.trim())
      .filter((value) => validDateKey.test(value)),
  ));
  const openedDateKeys = Array.from(new Set(
    (branding.appointmentDateOverrides?.openedDateKeys ?? [])
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.trim())
      .filter((value) => validDateKey.test(value) && !closedDateKeys.includes(value)),
  ));
  const appointmentNotesPrompt = branding.appointmentNotesPrompt?.trim() || "Share a brief about appointment purpose";
  const breakHours = branding.breakHours?.trim() ?? "";
  const justAddToList = branding.justAddToList === true;
  const recurringBookingsEnabled = branding.recurringBookingsEnabled === true;
  const recurringBookingLimit = recurringBookingsEnabled
    && Number.isInteger(branding.recurringBookingLimit)
    && (branding.recurringBookingLimit ?? 0) >= 1
    && (branding.recurringBookingLimit ?? 0) <= 12
    ? branding.recurringBookingLimit ?? 6
    : recurringBookingsEnabled
      ? 6
      : null;
  const workingDays = branding.workingDays?.trim() ?? "";
  const workingHours = branding.workingHours?.trim() ?? "";
  const workingHoursSecondWindow = branding.workingHoursSecondWindow?.trim() ?? "";
  const appointmentLocations = (branding.appointmentLocations?.length
    ? branding.appointmentLocations
    : address || workingDays || workingHours || workingHoursSecondWindow
      ? [{
        address,
        id: "location-1",
        name: "Location 1",
        workingDays,
        workingHours,
        workingHoursSecondWindow,
      }]
      : [])
    .slice(0, 2)
    .map((location, index) => ({
      address: location.address?.trim() ?? "",
      ...(location.dailyHours ? {
        dailyHours: location.dailyHours
          .filter((dailyHours) => Number.isInteger(dailyHours.weekday) && dailyHours.weekday >= 0 && dailyHours.weekday <= 6)
          .map((dailyHours) => ({
            weekday: dailyHours.weekday,
            workingHours: dailyHours.workingHours?.trim() ?? "",
            workingHoursSecondWindow: dailyHours.workingHoursSecondWindow?.trim() ?? "",
          }))
          .filter((dailyHours, dailyIndex, values) =>
            values.findIndex((candidate) => candidate.weekday === dailyHours.weekday) === dailyIndex,
          ),
      } : {}),
      id: location.id?.trim() || `location-${index + 1}`,
      ...(location.locationLink?.trim() ? { locationLink: location.locationLink.trim() } : {}),
      name: location.name?.trim() || `Location ${index + 1}`,
      workingDays: location.workingDays?.trim() ?? "",
      workingHours: location.workingHours?.trim() ?? "",
      workingHoursSecondWindow: location.workingHoursSecondWindow?.trim() ?? "",
    }));
  const locationIds = new Set(appointmentLocations.map((location) => location.id));
  const normalizeOverrideLocations = (locations: AppointmentLocationHoursOverride[] | undefined) =>
    (locations ?? [])
      .map((location) => ({
        locationId: location.locationId?.trim() ?? "",
        workingHours: location.workingHours?.trim() ?? "",
        workingHoursSecondWindow: location.workingHoursSecondWindow?.trim() ?? "",
      }))
      .filter((location, index, values) =>
        locationIds.has(location.locationId)
        && Boolean(location.workingHours)
        && values.findIndex((candidate) => candidate.locationId === location.locationId) === index,
      );
  const appointmentDateHoursOverrides = (branding.appointmentDateHoursOverrides ?? [])
    .map((override) => ({
      dateKey: override.dateKey?.trim() ?? "",
      locations: normalizeOverrideLocations(override.locations),
    }))
    .filter((override, index, values) =>
      validDateKey.test(override.dateKey)
      && override.locations.length > 0
      && values.findIndex((candidate) => candidate.dateKey === override.dateKey) === index,
    );
  const appointmentWeeklyHoursOverrides = (branding.appointmentWeeklyHoursOverrides ?? [])
    .map((override) => ({
      locations: normalizeOverrideLocations(override.locations),
      weekday: Number.isInteger(override.weekday) ? override.weekday : -1,
    }))
    .filter((override, index, values) =>
      override.weekday >= 0
      && override.weekday <= 6
      && override.locations.length > 0
      && values.findIndex((candidate) => candidate.weekday === override.weekday) === index,
    );
  const primaryLocation = appointmentLocations[0];
  const showRemainingBookings = branding.showRemainingBookings === true;
  const appointmentsPerSlot = Number.isFinite(branding.appointmentsPerSlot) && branding.appointmentsPerSlot && branding.appointmentsPerSlot > 0
    ? Math.floor(branding.appointmentsPerSlot)
    : null;
  const slotDurationMinutes = [5, 10, 15, 30, 45, 60, 120, 180, 240, 1440].includes(branding.slotDurationMinutes ?? 0)
    ? branding.slotDurationMinutes
    : null;
  const createdAt = branding.createdAt?.trim() || null;

  if (!instituteName && !address && !imageDataUrl && !profileImageDataUrl && !promotionalImageDataUrls.length && !breakHours && !workingDays && !workingHours && !workingHoursSecondWindow && !appointmentLocations.length && advanceBookingWeeks === null && appointmentsPerSlot === null && slotDurationMinutes === null && !justAddToList && !recurringBookingsEnabled) {
    return null;
  }

  return {
    address: primaryLocation?.address ?? address,
    advanceBookingWeeks,
		appointmentDateOverrides: { closedDateKeys, openedDateKeys },
		appointmentDateHoursOverrides,
		appointmentLocations,
    appointmentShareCode,
    appointmentNotesPrompt,
		appointmentWeeklyHoursOverrides,
    appointmentsPerSlot,
    breakHours,
    ...(createdAt ? { createdAt } : {}),
    imageDataUrl,
    instituteName,
    justAddToList,
    profileImageDataUrl,
    promotionalImageDataUrls,
    recurringBookingLimit,
    recurringBookingsEnabled,
    showRemainingBookings,
    slotDurationMinutes,
    workingHoursSecondWindow: primaryLocation?.workingHoursSecondWindow ?? workingHoursSecondWindow,
    workingDays: primaryLocation?.workingDays ?? workingDays,
    workingHours: primaryLocation?.workingHours ?? workingHours,
  };
}

export function resolveScheduledPollStatus(
  poll: Pick<ScheduledPoll, "endsAt" | "startsAt"> & Partial<Pick<ScheduledPoll, "manualStart" | "startedAt">>,
): ScheduledPoll["status"] {
  const startsAtMs = new Date(poll.startsAt).getTime();
  const endsAtMs = new Date(poll.endsAt).getTime();

  if (poll.manualStart && !poll.startedAt) {
    return Date.now() >= endsAtMs ? "completed" : "scheduled";
  }

  if (startsAtMs > Date.now()) {
    return "scheduled";
  }

  if (Date.now() >= endsAtMs) {
    return "completed";
  }

  return "live";
}

function addPollRecurrencePeriod(value: Date, frequency: PollRecurrenceFrequency, periods = 1) {
  const next = new Date(value);

  if (frequency === "weekly" || frequency === "biweekly" || frequency === "four-weekly") {
    next.setUTCDate(next.getUTCDate() + periods * (frequency === "weekly" ? 7 : frequency === "biweekly" ? 14 : 28));
    return next;
  }

  // Monthly keeps the same calendar day; quarterly repeats on the same day of every fourth month.
  // Counting from the first start avoids drifting after a short month clamps the day.
  const monthStep = (frequency === "quarterly" ? 4 : 1) * periods;
  const originalDay = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + monthStep);
  const finalDayOfMonth = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(originalDay, finalDayOfMonth));
  return next;
}

export function buildPollRecurrenceCycles(input: {
  cycleCount: number;
  frequency: PollRecurrenceFrequency;
  startsAt: string;
}): PollRecurrenceCycle[] {
  const firstStart = new Date(input.startsAt);

  if (Number.isNaN(firstStart.getTime())) {
    throw new Error("Choose a valid poll start date and time.");
  }

  if (!Number.isInteger(input.cycleCount) || input.cycleCount < 1) {
    throw new Error("Recurring polls require at least one cycle.");
  }

  const cycles: PollRecurrenceCycle[] = [];
  let cycleStart = firstStart;

  for (let cycleIndex = 0; cycleIndex < input.cycleCount; cycleIndex += 1) {
    // Quarterly counts from the first start so a short month never shifts the day of later instances.
    const isQuarterly = input.frequency === "quarterly";
    const start = isQuarterly ? addPollRecurrencePeriod(firstStart, input.frequency, cycleIndex) : cycleStart;
    const cycleEnd = isQuarterly
      ? addPollRecurrencePeriod(firstStart, input.frequency, cycleIndex + 1)
      : addPollRecurrencePeriod(cycleStart, input.frequency);
    cycles.push({
      cycleIndex,
      endsAt: cycleEnd.toISOString(),
      startsAt: start.toISOString(),
    });
    cycleStart = cycleEnd;
  }

  return cycles;
}

// Legacy single polls were scheduled for a future time; they now wait for their creator to start them.
export function normalizeLegacyScheduledPoll<T extends ScheduledPoll>(poll: T): T {
  if (poll.seriesId || poll.manualStart || poll.recurrenceFrequency || new Date(poll.startsAt).getTime() <= Date.now()) {
    return poll;
  }

  return {
    ...poll,
    endsAt: new Date(new Date(poll.createdAt).getTime() + POLL_MAX_DURATION_MS).toISOString(),
    manualStart: true,
    startedAt: null,
    startsAt: poll.createdAt,
  };
}

// Starts a single poll that is waiting for its creator: it runs until stopped or for at most one week.
export function buildPollStartUpdate(
  poll: Pick<ScheduledPoll, "endsAt" | "manualStart" | "startedAt">,
  nowMs = Date.now(),
) {
  if (!poll.manualStart) {
    throw new Error("Repeating polls start automatically.");
  }

  if (poll.startedAt) {
    throw new Error("This poll has already been started.");
  }

  if (nowMs >= new Date(poll.endsAt).getTime()) {
    throw new Error("This poll closed because it was not started within one week of scheduling.");
  }

  const startedAt = new Date(nowMs).toISOString();

  return {
    endsAt: new Date(nowMs + POLL_MAX_DURATION_MS).toISOString(),
    startedAt,
    startsAt: startedAt,
  };
}

// Stopping ends the running instance now and removes instances that have not started, which ends a repeating series.
export function planPollStop(polls: ScheduledPoll[], target: ScheduledPoll, nowMs = Date.now()) {
  const related = target.seriesId ? polls.filter((poll) => poll.seriesId === target.seriesId) : [target];
  const nowIso = new Date(nowMs).toISOString();
  const isWaitingForStart = (poll: ScheduledPoll) => Boolean(poll.manualStart && !poll.startedAt);
  const removeIds = related
    .filter((poll) => !isWaitingForStart(poll) && new Date(poll.startsAt).getTime() > nowMs)
    .map((poll) => poll.id);
  const updates = related
    .filter((poll) => !removeIds.includes(poll.id) && new Date(poll.endsAt).getTime() > nowMs)
    .map((poll) => ({ ...poll, endsAt: nowIso, stoppedAt: nowIso, updatedAt: nowIso }));

  if (!updates.length && !removeIds.length) {
    throw new Error("This poll has already ended.");
  }

  return { removeIds, updates };
}

export function findActivePollRecurrenceCycle(
  cycles: PollRecurrenceCycle[],
  nowMs = Date.now(),
) {
  return cycles.find((cycle) => {
    const startsAtMs = new Date(cycle.startsAt).getTime();
    const endsAtMs = new Date(cycle.endsAt).getTime();
    return startsAtMs <= nowMs && nowMs < endsAtMs;
  }) ?? null;
}

export function countPendingPollRecurrenceCycles(
  cycles: PollRecurrenceCycle[],
  nowMs = Date.now(),
) {
  return cycles.filter((cycle) => new Date(cycle.startsAt).getTime() > nowMs).length;
}

export function createParticipantProfile(input: {
  identifier: string;
  label?: string;
}): ParticipantProfile {
  const timestamp = new Date().toISOString();
  const identifier = input.identifier.trim();

  return {
    createdAt: timestamp,
    id: createEntityId("participant"),
    identifier,
    label: input.label?.trim() || identifier,
    updatedAt: timestamp,
  };
}

export function createParticipantGroup(input: {
  attendanceTrackingEnabled?: boolean;
  description?: string;
  inviteJoinMode?: ParticipantGroupInviteJoinMode;
  name: string;
  ownerIdentifier?: string | null;
  ownerLabel?: string | null;
  participantIds: string[];
  shareCode?: string | null;
}): ParticipantGroup {
  const timestamp = new Date().toISOString();

  return {
    attendanceTrackingEnabled: Boolean(input.attendanceTrackingEnabled),
    createdAt: timestamp,
    description: input.description?.trim() ?? "",
    id: createEntityId("group"),
    inviteJoinMode: input.inviteJoinMode ?? "approval-required",
    name: input.name.trim(),
    ownerIdentifier: input.ownerIdentifier?.trim() || null,
    ownerLabel: input.ownerLabel?.trim() || null,
    participantIds: Array.from(new Set(input.participantIds)),
    shareCode: input.shareCode?.trim() || null,
    updatedAt: timestamp,
  };
}

export function createGroupJoinRequest(input: {
  adminGroupId: string;
  adminIdentifier: string;
  adminGroupName: string;
  adminLabel: string;
  requestType?: GroupJoinRequestType;
  requesterId: string;
  requesterLabel: string;
}): GroupJoinRequest {
  return {
    adminGroupId: input.adminGroupId,
    adminIdentifier: input.adminIdentifier.trim(),
    adminGroupName: input.adminGroupName.trim(),
    adminLabel: input.adminLabel.trim(),
    id: createEntityId("group-request"),
    requestedAt: new Date().toISOString(),
    requestType: input.requestType ?? "user-request",
    requesterId: input.requesterId.trim(),
    requesterLabel: input.requesterLabel.trim(),
    resolvedAt: null,
    status: "pending",
  };
}

export function resolveScheduledTestStatus(
  test: Pick<ScheduledTest, "durationMinutes" | "resolvedParticipantIdentifiers" | "startsAt" | "assessmentKind" | "rulesVersion" | "startedAt">,
  attempts: Array<Pick<TestAttempt, "testId" | "userId">>,
  testId: string,
): ScheduledTestStatus {
  if (test.assessmentKind === "instant" && !test.startedAt) return "scheduled";
  const startsAtMs = new Date(test.startsAt).getTime();
  const endsAtMs = startsAtMs + test.durationMinutes * 60 * 1000;

  if (startsAtMs - (test.rulesVersion === 2 ? 60_000 : 0) > Date.now()) {
    return "scheduled";
  }

  if (Date.now() >= endsAtMs) {
    return "completed";
  }

  return "live";
}

export function getScheduledTestEndTime(
  test: Pick<ScheduledTest, "durationMinutes" | "startsAt">,
) {
  return new Date(
    new Date(test.startsAt).getTime() + test.durationMinutes * 60 * 1000,
  ).toISOString();
}

export function normalizeDraft(draft: QuestionDraft): QuestionDraft {
  const imageDataUrl = typeof draft.imageDataUrl === "string"
    ? draft.imageDataUrl.trim() || null
    : draft.imageDataUrl === null
      ? null
      : undefined;
  const options = (draft.options ?? []).map((option) => (option ?? "").trim());
  const questionType: QuestionType = draft.questionType === "ordering" ? "ordering" : "objective";
  const correctIndexes = questionType === "objective"
    ? Array.from(new Set([draft.correctOptionIndex, ...(draft.correctOptionIndexes ?? [])]
        .filter((index): index is number => Number.isInteger(index))))
        .sort((left, right) => left - right)
    : [];
  const hasMultipleCorrect = correctIndexes.length > 1 && (draft.correctOptionIndexes?.length ?? 0) > 1;

  return {
    correctOptionIndex: questionType === "ordering"
      ? 0
      : hasMultipleCorrect ? correctIndexes[0] : draft.correctOptionIndex,
    ...(hasMultipleCorrect ? { correctOptionIndexes: correctIndexes } : {}),
    ...(imageDataUrl !== undefined ? { imageDataUrl } : {}),
    options,
    prompt: (draft.prompt ?? "").trim(),
    ...(questionType === "ordering" ? { questionType } : {}),
  };
}

export function validateQuestionDraft(draft: QuestionDraft): string | null {
  const normalized = normalizeDraft(draft);

  if (!normalized.prompt) {
    return "Question text is required.";
  }

  if (
    normalized.options.length < MIN_OPTION_COUNT ||
    normalized.options.length > MAX_OPTION_COUNT
  ) {
    return `Questions must have ${MIN_OPTION_COUNT} to ${MAX_OPTION_COUNT} options.`;
  }

  if (normalized.options.some((option) => !option)) {
    return "Each option must be filled in.";
  }

  if (normalized.questionType === "ordering") {
    return null;
  }

  const correctIndexes = normalized.correctOptionIndexes ?? [normalized.correctOptionIndex];

  if (
    correctIndexes.some((index) => index < 0 || index >= normalized.options.length)
  ) {
    return "Select the correct answer.";
  }

  return null;
}

export function scoreObjectiveTest(
  questions: ObjectiveQuestion[],
  answers: Record<string, AnswerValue | undefined>,
  startedAt: number,
  completedAt: number,
): TestResult {
  const attemptedCount = questions.filter(
    (question) => isAnswerProvided(answers[question.id]),
  ).length;
  const correctCount = questions.filter(
    (question) => isAnswerCorrect(question, answers[question.id]),
  ).length;

  return {
    attemptedCount,
    correctCount,
    elapsedMs: Math.max(0, completedAt - startedAt),
    incorrectCount: Math.max(0, attemptedCount - correctCount),
    totalCount: questions.length,
  };
}

export function getIncorrectCount(
  result: Pick<TestResult, "attemptedCount" | "correctCount" | "incorrectCount">,
) {
  return typeof result.incorrectCount === "number"
    ? result.incorrectCount
    : Math.max(0, result.attemptedCount - result.correctCount);
}

export function getUnansweredCount(
  result: Pick<TestResult, "attemptedCount" | "totalCount">,
) {
  return Math.max(0, result.totalCount - result.attemptedCount);
}

export function getTestMarks(
  result: Pick<TestResult, "attemptedCount" | "correctCount" | "incorrectCount" | "totalCount" | "correctMarks">,
) {
  return (result.correctCount * (result.correctMarks ?? 4)) - getIncorrectCount(result) - getUnansweredCount(result);
}

export function compareTestResults(
  left: Pick<TestResult, "attemptedCount" | "correctCount" | "elapsedMs" | "incorrectCount" | "totalCount" | "correctMarks">,
  right: Pick<TestResult, "attemptedCount" | "correctCount" | "elapsedMs" | "incorrectCount" | "totalCount" | "correctMarks">,
) {
  const leftMarks = getTestMarks(left);
  const rightMarks = getTestMarks(right);

  if (leftMarks !== rightMarks) {
    return rightMarks - leftMarks;
  }

  const leftPenaltyCount = getIncorrectCount(left) + getUnansweredCount(left);
  const rightPenaltyCount = getIncorrectCount(right) + getUnansweredCount(right);

  if (leftPenaltyCount !== rightPenaltyCount) {
    return leftPenaltyCount - rightPenaltyCount;
  }

  if (left.elapsedMs !== right.elapsedMs) {
    return left.elapsedMs - right.elapsedMs;
  }

  return 0;
}

export function buildTestLeaderboards(
  attempts: TestAttempt[],
  tests: ScheduledTest[] = [],
): TestLeaderboard[] {
  return tests.map((test) => {
    const sortedAttempts = attempts
      .filter((attempt) => attempt.testId === test.id)
      .sort((left, right) => {
        const resultComparison = compareTestResults(left.result, right.result);

        if (resultComparison !== 0) {
          return resultComparison;
        }

        return new Date(left.completedAt).getTime() - new Date(right.completedAt).getTime();
      });

    const entries: TestLeaderboardEntry[] = [];

    for (const [index, attempt] of sortedAttempts.entries()) {
      const previousEntry = entries[index - 1];
      const previousAttempt = sortedAttempts[index - 1];
      const rank =
        index === 0
          ? 1
          : previousAttempt && compareTestResults(attempt.result, previousAttempt.result) === 0
            ? previousEntry.rank
            : index + 1;

      entries.push({
        attemptId: attempt.id,
        completedAt: attempt.completedAt,
        correctCount: attempt.result.correctCount,
        elapsedMs: attempt.result.elapsedMs,
        incorrectCount: getIncorrectCount(attempt.result),
        marks: getTestMarks(attempt.result),
        participantId: attempt.userId,
        participantName: attempt.participantName,
        rank,
        totalCount: attempt.result.totalCount,
        unansweredCount: getUnansweredCount(attempt.result),
      });
    }

    return {
      assignedParticipantCount: test.resolvedParticipantIdentifiers.length,
      endsAt: getScheduledTestEndTime(test),
      entries,
      startsAt: test.startsAt,
      submittedCount: entries.length,
      testId: test.id,
      testTitle: test.title,
    } satisfies TestLeaderboard;
  });
}

export function formatElapsedTime(elapsedMs: number) {
  const totalSeconds = Math.max(0, Math.round(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
}

export function createEmptyTestingWorkspaceState(): TestingWorkspaceState {
  return {
    attempts: [],
    games: [],
    groupJoinRequests: [],
    groupMemberships: [],
    pollAttempts: [],
    participantGroups: [],
    participants: [],
    pollQuestions: [],
    pools: [],
    questions: [],
    questionReports: [],
    scheduledPolls: [],
    scheduledTests: [],
    workspaceAppointmentShareCodesByActor: {},
    workspaceBranding: null,
    workspaceBrandingByActor: {},
  };
}

function createEmptyDraft(): QuestionDraft {
  return {
    correctOptionIndex: -1,
    options: [],
    prompt: "",
  };
}

function resolveAnswerIndex(answerToken: string, options: string[]) {
  const normalizedAnswer = answerToken.trim();

  if (!normalizedAnswer) {
    return -1;
  }

  const letterMatch = normalizedAnswer.match(/^([A-J])$/i);

  if (letterMatch) {
    return letterMatch[1].toUpperCase().charCodeAt(0) - 65;
  }

  const numericMatch = normalizedAnswer.match(/^([1-9])$/);

  if (numericMatch) {
    return Number(numericMatch[1]) - 1;
  }

  return options.findIndex(
    (option) => option.trim().toLowerCase() === normalizedAnswer.toLowerCase(),
  );
}

// Accepts "B", "A, C", "A and C", "A;C" or "AC" and returns every matched option index (-1 for unmatched tokens).
function resolveAnswerIndexes(answerToken: string, options: string[]) {
  const trimmedToken = answerToken.trim();
  const wholeMatch = resolveAnswerIndex(trimmedToken, options);

  if (wholeMatch >= 0) {
    return [wholeMatch];
  }

  const tokens = /^[A-J]{2,}$/i.test(trimmedToken)
    ? trimmedToken.split("")
    : trimmedToken.split(/\s*(?:,|;|&|\band\b)\s*|\s+/i).filter(Boolean);
  const indexes = tokens.map((token) => resolveAnswerIndex(token, options));

  return indexes.length ? Array.from(new Set(indexes)).sort((left, right) => left - right) : [-1];
}

function parseQuestionBlock(block: string, index: number): ImportCandidate {
  const lines = block
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const issues: ImportIssue[] = [];
  const optionEntries: Array<{ key: string; value: string }> = [];
  const promptParts: string[] = [];
  let answerToken = "";

  for (const line of lines) {
    if (/^(answer|correct answer)\s*[:\-]/i.test(line)) {
      answerToken = line.replace(/^(answer|correct answer)\s*[:\-]\s*/i, "");
      continue;
    }

    if (/^(question|q)\s*[:\-]/i.test(line)) {
      promptParts.push(line.replace(/^(question|q)\s*[:\-]\s*/i, ""));
      continue;
    }

    const optionMatch = line.match(/^(?:option\s*)?([A-J1-9])[\).:\-]\s*(.+)$/i);

    if (optionMatch) {
      optionEntries.push({
        key: optionMatch[1].toUpperCase(),
        value: optionMatch[2].trim(),
      });
      continue;
    }

    promptParts.push(line);
  }

  const orderedOptions = optionEntries
    .sort((left, right) => left.key.localeCompare(right.key))
    .map((entry) => entry.value);
  const answerIndexes = answerToken ? resolveAnswerIndexes(answerToken, orderedOptions) : [-1];
  const hasUnmatchedAnswer = answerIndexes.some((answerIndex) => answerIndex < 0 || answerIndex >= orderedOptions.length);
  const draft: QuestionDraft = {
    correctOptionIndex: answerIndexes[0] ?? -1,
    ...(answerIndexes.length > 1 && !hasUnmatchedAnswer ? { correctOptionIndexes: answerIndexes } : {}),
    options: orderedOptions,
    prompt: promptParts.join(" ").trim(),
  };

  if (!draft.prompt) {
    issues.push({
      code: "prompt",
      message: "Question text could not be detected.",
    });
  }

  if (!orderedOptions.length) {
    issues.push({
      code: "options",
      message: "No answer options were detected in this block.",
    });
  }

  if (!answerToken) {
    issues.push({
      code: "answer",
      message: "Correct answer marker is missing.",
    });
  }

  if (orderedOptions.length && answerToken && hasUnmatchedAnswer) {
    issues.push({
      code: "answer",
      message: "Correct answer did not match any detected option.",
    });
  }

  const validationError = validateQuestionDraft(draft);

  if (validationError) {
    issues.push({
      code: "validation",
      message: validationError,
    });
  }

  if (!lines.length) {
    issues.push({
      code: "format",
      message: "This block is empty.",
    });
  }

  return {
    draft: lines.length ? draft : createEmptyDraft(),
    id: `import-${index + 1}`,
    issues,
    rawText: block,
    valid: issues.length === 0,
  };
}

function parsePollQuestionBlock(block: string, index: number): PollImportCandidate {
  const lines = block
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const promptLine = lines.find((line) => /^question\s*:/i.test(line))
    ?? lines.find((line) => !/^option\s*[a-z0-9]+\s*:/i.test(line) && !/^topic\s*:/i.test(line))
    ?? "";
  const topicLine = lines.find((line) => /^topic\s*:/i.test(line)) ?? "";
  const optionLines = lines.filter((line) => /^option\s*[a-z0-9]+\s*:/i.test(line));
  const prompt = promptLine.replace(/^question\s*:/i, "").trim();
  const topic = topicLine.replace(/^topic\s*:/i, "").trim();
  const draft: PollQuestionDraft = {
    options: optionLines
      .map((line) => line.replace(/^option\s*[a-z0-9]+\s*:/i, "").trim())
      .filter(Boolean),
    prompt,
    topic,
  };
  const issues: ImportIssue[] = [];

  if (!prompt) {
    issues.push({
      code: "prompt",
      message: "Question text is missing.",
    });
  }

  if (optionLines.length < 2) {
    issues.push({
      code: "options",
      message: "At least 2 option lines are required.",
    });
  }

  if (!lines.length) {
    issues.push({
      code: "format",
      message: "This block is empty.",
    });
  }

  const validationError = validatePollQuestionDraft(draft);

  if (validationError) {
    issues.push({
      code: "validation",
      message: validationError,
    });
  }

  return {
    draft: lines.length ? draft : { options: [], prompt: "", topic: "" },
    id: `poll-import-${index + 1}`,
    issues,
    rawText: block,
    valid: issues.length === 0,
  };
}

export function previewQuestionImport(text: string): BulkImportPreview {
  const blocks = text
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter(Boolean);
  const candidates = blocks.map((block, index) => parseQuestionBlock(block, index));

  return {
    candidates,
    invalidCount: candidates.filter((candidate) => !candidate.valid).length,
    totalCount: candidates.length,
    validCount: candidates.filter((candidate) => candidate.valid).length,
  };
}

export function previewPollQuestionImport(text: string): PollBulkImportPreview {
  const blocks = text
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter(Boolean);
  const candidates = blocks.map((block, index) => parsePollQuestionBlock(block, index));

  return {
    candidates,
    invalidCount: candidates.filter((candidate) => !candidate.valid).length,
    totalCount: candidates.length,
    validCount: candidates.filter((candidate) => candidate.valid).length,
  };
}

export function summarizeTestHistory(
  attempts: TestAttempt[],
  tests: ScheduledTest[] = [],
): TestHistoryEntry[] {
  const rankByAttemptId = new Map(
    buildTestLeaderboards(attempts, tests)
      .flatMap((leaderboard) => leaderboard.entries)
      .map((entry) => [entry.attemptId, entry.rank]),
  );

  return attempts.map((attempt) => ({
    attemptId: attempt.id,
    completedAt: attempt.completedAt,
    correctCount: attempt.result.correctCount,
    elapsedMs: attempt.result.elapsedMs,
    incorrectCount: getIncorrectCount(attempt.result),
    participantId: attempt.userId,
    participantName: attempt.participantName,
    rank: rankByAttemptId.get(attempt.id),
    status: "submitted",
    testId: attempt.testId,
    testTitle:
      tests.find((test) => test.id === attempt.testId)?.title ?? "Scheduled test",
    totalCount: attempt.result.totalCount,
  }));
}