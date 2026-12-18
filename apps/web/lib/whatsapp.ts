import "server-only";

import { formatShortDateTimeIst } from "./date-format";

const DEFAULT_GRAPH_API_VERSION = "v21.0";
const DEFAULT_COUNTRY_CODE = "91";
const DEFAULT_BOOKED_TEMPLATE = "appointment_booked_on_trapit";
const DEFAULT_INVITATION_TEMPLATE = "appointment_invitation_on_trapit";
const DEFAULT_INSTANT_TEST_TEMPLATE = "instant_test_scheduled_on_trapit";
const DEFAULT_RAPID_TEST_TEMPLATE = "rapid_test_scheduled";
const DEFAULT_SCHEDULED_TEST_TEMPLATE = "test_scheduled_on_trapit";
const DEFAULT_TEMPLATE_LANGUAGE = "en";

const DEFAULT_BOOKED_PARAM_NAMES = [
  "owner_staff_name",
  "requester_name",
  "requester_phone_number",
  "date_and_time",
  "service_name",
  "address",
  "notes",
] as const;

const DEFAULT_CANCELLED_BY_USER_TEMPLATE = "appointment_cancelled_by_user";
const DEFAULT_CANCELLED_BY_OWNER_TEMPLATE = "appointment_cancelled_by_owner";
const DEFAULT_PAYMENT_PROCESSED_TEMPLATE = "payment_processed_on_trapit";

// {{reason}} follows {{address}} in both cancellation templates.
const DEFAULT_CANCELLED_BY_USER_PARAM_NAMES = [
  "owner_staff_name",
  "requester_name",
  "requester_phone_number",
  "date_and_time",
  "service_name",
  "address",
  "reason",
] as const;

const DEFAULT_CANCELLED_BY_OWNER_PARAM_NAMES = [
  "requester_name",
  "owner_staff_name",
  "owner_staff_number",
  "date_and_time",
  "service_name",
  "address",
  "reason",
] as const;

const DEFAULT_PAYMENT_PROCESSED_PARAM_NAMES = [
  "participant_name",
  "group_name",
  "amount",
  "transaction_id",
] as const;

const DEFAULT_INVITATION_PARAM_NAMES = [
  "requester_name",
  "owner_staff_name",
  "owner_staff_number",
  "date_and_time",
  "service_name",
  "address",
] as const;

const DEFAULT_INSTANT_TEST_PARAM_NAMES = [
  "participant_name",
  "test_creator_name",
  "test_creator_number",
  "test_name",
  "test_group",
  "test_link",
  "group_link",
] as const;

const DEFAULT_RAPID_TEST_PARAM_NAMES = [
  "participant_name",
  "test_creator_name",
  "test_creator_number",
  "test_name",
  "test_group",
  "test_link",
  "group_link",
] as const;

const DEFAULT_SCHEDULED_TEST_PARAM_NAMES = [
  "participant_name",
  "test_creator_name",
  "test_creator_number",
  "date_and_time",
  "test_name",
  "test_group",
  "test_link",
  "group_link",
] as const;

export type WhatsAppSendResult = {
  sent: boolean;
  messageId?: string | null;
  reason?: string;
  error?: string;
};

type CachedTemplateMetadata = {
  fetchedAt: number;
  status?: string;
  language: string;
  parameterFormat: "NAMED" | "POSITIONAL";
  bodyParamNames: string[];
  hasLocationHeader?: boolean;
};

const templateMetadataCache = new Map<string, CachedTemplateMetadata>();
const TEMPLATE_CACHE_TTL_MS = 10 * 60 * 1000;
const PENDING_TEMPLATE_CACHE_TTL_MS = 30 * 1000;

function getWhatsAppConfig() {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || "";
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || "";
  const businessAccountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() || "";
  const apiVersion = process.env.WHATSAPP_API_VERSION?.trim() || DEFAULT_GRAPH_API_VERSION;
  const countryCode = (
    process.env.WHATSAPP_DEFAULT_COUNTRY_CODE?.trim()
    || process.env.RENFLAIR_COUNTRY_CODE?.trim()
    || DEFAULT_COUNTRY_CODE
  ).replace(/^\+/, "");
  const templateLanguage = process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || DEFAULT_TEMPLATE_LANGUAGE;
  const bookedTemplate = process.env.WHATSAPP_TEMPLATE_BOOKED?.trim() || DEFAULT_BOOKED_TEMPLATE;
  const invitationTemplate = process.env.WHATSAPP_TEMPLATE_INVITATION?.trim() || DEFAULT_INVITATION_TEMPLATE;
  const instantTestTemplate = process.env.WHATSAPP_TEMPLATE_INSTANT_TEST?.trim() || DEFAULT_INSTANT_TEST_TEMPLATE;
  const rapidTestTemplate = process.env.WHATSAPP_TEMPLATE_RAPID_TEST?.trim() || DEFAULT_RAPID_TEST_TEMPLATE;
  const scheduledTestTemplate = process.env.WHATSAPP_TEMPLATE_SCHEDULED_TEST?.trim() || DEFAULT_SCHEDULED_TEST_TEMPLATE;
  const paramFormatEnv = process.env.WHATSAPP_PARAM_FORMAT?.trim().toUpperCase();
  const parameterFormat: "NAMED" | "POSITIONAL" = paramFormatEnv === "POSITIONAL" ? "POSITIONAL" : "NAMED";

  return {
    accessToken,
    apiVersion,
    bookedTemplate,
    businessAccountId,
    configured: Boolean(phoneNumberId && accessToken),
    countryCode,
    instantTestTemplate,
    invitationTemplate,
    parameterFormat,
    phoneNumberId,
    rapidTestTemplate,
    scheduledTestTemplate,
    templateLanguage,
  };
}

export function isWhatsAppConfigured(): boolean {
  return getWhatsAppConfig().configured;
}

/**
 * Normalizes a phone number into Meta WhatsApp Cloud API format (digits only with country code, e.g. "919876543210").
 */
export function normalizeWhatsAppPhone(
  phone: string | null | undefined,
  defaultCountryCode?: string,
): string | null {
  if (!phone || typeof phone !== "string") {
    return null;
  }

  const trimmed = phone.trim();
  if (!trimmed) {
    return null;
  }

  const hasPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) {
    return null;
  }

  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (!hasPlus && digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }

  const countryCode = (defaultCountryCode || getWhatsAppConfig().countryCode || DEFAULT_COUNTRY_CODE).replace(/\D/g, "");
  if (digits.length === 10 && countryCode) {
    digits = `${countryCode}${digits}`;
  }

  if (digits.length < 8 || digits.length > 15) {
    return null;
  }

  return digits;
}

/**
 * Meta WhatsApp Cloud API rejects template parameters containing newlines, tabs, or >4 consecutive spaces (#132018).
 */
export function sanitizeWhatsAppTemplateParam(value: string | null | undefined, fallback = "—"): string {
  const cleaned = (value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || fallback;
}

function parseConfiguredParamNames(envValue: string | undefined, defaults: readonly string[]): string[] {
  if (!envValue?.trim()) {
    return [...defaults];
  }
  const parsed = envValue
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return parsed.length === defaults.length ? parsed : [...defaults];
}

async function resolveTemplateMetadataFromWaba(
  templateName: string,
  config: ReturnType<typeof getWhatsAppConfig>,
): Promise<CachedTemplateMetadata | null> {
  if (!config.businessAccountId || !config.accessToken) {
    return null;
  }

  const cached = templateMetadataCache.get(templateName);
  const ttl = cached?.status === "APPROVED" && cached.bodyParamNames.length >= 5
    ? TEMPLATE_CACHE_TTL_MS
    : PENDING_TEMPLATE_CACHE_TTL_MS;
  if (cached && Date.now() - cached.fetchedAt < ttl) {
    return cached;
  }

  try {
    const url = `https://graph.facebook.com/${encodeURIComponent(config.apiVersion)}/${encodeURIComponent(config.businessAccountId)}/message_templates?name=${encodeURIComponent(templateName)}&fields=name,language,parameter_format,components,status`;
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        Accept: "application/json",
      },
      method: "GET",
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as {
      data?: Array<{
        name?: string;
        status?: string;
        language?: string;
        parameter_format?: string;
        components?: Array<{
          type?: string;
          format?: string;
          text?: string;
          example?: {
            body_text_named_params?: Array<{ param_name?: string }>;
          };
        }>;
      }>;
    };

    const match = payload.data?.find((entry) => entry.name === templateName) ?? payload.data?.[0];
    if (!match) {
      return null;
    }

    const headerComponent = match.components?.find((comp) => comp.type?.toUpperCase() === "HEADER");
    const hasLocationHeader = headerComponent?.format?.toUpperCase() === "LOCATION";
    const bodyComponent = match.components?.find((comp) => comp.type?.toUpperCase() === "BODY");
    const explicitNamedParams = (bodyComponent?.example?.body_text_named_params ?? [])
      .map((entry) => entry.param_name?.trim() || "")
      .filter(Boolean);
    const bodyText = bodyComponent?.text ?? "";
    const regexMatches = Array.from(bodyText.matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/g)).map((item) => item[1].trim());
    const variableMatches = explicitNamedParams.length > 0 ? explicitNamedParams : regexMatches;
    const isPositional = match.parameter_format?.toUpperCase() === "POSITIONAL"
      || (variableMatches.length > 0 && variableMatches.every((name) => /^\d+$/.test(name)));

    const metadata: CachedTemplateMetadata = {
      fetchedAt: Date.now(),
      status: match.status?.toUpperCase(),
      language: match.language || config.templateLanguage,
      parameterFormat: isPositional ? "POSITIONAL" : "NAMED",
      bodyParamNames: variableMatches,
      hasLocationHeader,
    };
    templateMetadataCache.set(templateName, metadata);
    return metadata;
  } catch {
    return null;
  }
}

type TemplateParameterInput = {
  name: string;
  value: string;
};

type TemplateLocationHeaderInput = {
  address: string;
  latitude: number;
  longitude: number;
  name: string;
};

function parseCoordinatesFromLocationLink(locationLink?: string | null): { latitude: number; longitude: number } | null {
  const link = locationLink?.trim() || "";
  if (!link) return null;

  const patterns = [
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
    /[?&](?:q|query|ll)=(-?\d{1,2}\.\d+)(?:%2C|,)(-?\d{1,3}\.\d+)/i,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  ];

  for (const pattern of patterns) {
    const match = link.match(pattern);
    if (match) {
      const latitude = Number.parseFloat(match[1]);
      const longitude = Number.parseFloat(match[2]);
      if (Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
        return { latitude, longitude };
      }
    }
  }

  return null;
}

function buildLocationHeaderInput(
  locationName: string | null | undefined,
  locationAddress: string | null | undefined,
  locationLink?: string | null,
): TemplateLocationHeaderInput {
  const parsedCoords = parseCoordinatesFromLocationLink(locationLink);
  const name = sanitizeWhatsAppTemplateParam(locationName || locationAddress || "TRAPit Appointment Location", "TRAPit Appointment Location");
  const address = sanitizeWhatsAppTemplateParam(
    locationLink?.trim()
      ? `${locationAddress?.trim() || locationName?.trim() || "Location"} (${locationLink.trim()})`
      : (locationAddress?.trim() || locationName?.trim() || "Appointment Location"),
    "Appointment Location",
  );

  return {
    address,
    latitude: parsedCoords?.latitude ?? 20.5937,
    longitude: parsedCoords?.longitude ?? 78.9629,
    name,
  };
}

async function postWhatsAppTemplateMessage(options: {
  to: string;
  templateName: string;
  languageCode: string;
  parameters: TemplateParameterInput[];
  parameterFormat: "NAMED" | "POSITIONAL";
  locationHeader?: TemplateLocationHeaderInput | null;
  config: ReturnType<typeof getWhatsAppConfig>;
}): Promise<{ ok: boolean; status: number; messageId?: string | null; errorCode?: number; errorMessage?: string }> {
  const { config, languageCode, locationHeader, parameterFormat, parameters, templateName, to } = options;
  const endpoint = `https://graph.facebook.com/${encodeURIComponent(config.apiVersion)}/${encodeURIComponent(config.phoneNumberId)}/messages`;

  const bodyParameters = parameters.map((param) =>
    parameterFormat === "NAMED"
      ? {
          type: "text",
          parameter_name: param.name,
          text: sanitizeWhatsAppTemplateParam(param.value),
        }
      : {
          type: "text",
          text: sanitizeWhatsAppTemplateParam(param.value),
        },
  );

  const components: Array<Record<string, unknown>> = [];
  if (locationHeader) {
    components.push({
      type: "header",
      parameters: [
        {
          type: "location",
          location: {
            latitude: String(locationHeader.latitude),
            longitude: String(locationHeader.longitude),
            name: locationHeader.name,
            address: locationHeader.address,
          },
        },
      ],
    });
  }
  if (bodyParameters.length) {
    components.push({
      type: "body",
      parameters: bodyParameters,
    });
  }

  const requestBody = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: {
      name: templateName,
      language: {
        code: languageCode,
      },
      components,
    },
  };

  const response = await fetch(endpoint, {
    body: JSON.stringify(requestBody),
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    method: "POST",
  });

  const payload = (await response.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>;
    error?: { code?: number; message?: string; error_data?: { details?: string } };
  };

  if (response.ok) {
    return {
      ok: true,
      status: response.status,
      messageId: payload.messages?.[0]?.id ?? null,
    };
  }

  const details = payload.error?.error_data?.details;
  const errorMessage = details
    ? `${payload.error?.message || "WhatsApp API error"} (${details})`
    : payload.error?.message || `WhatsApp API failed with HTTP ${response.status}`;

  return {
    ok: false,
    status: response.status,
    errorCode: payload.error?.code,
    errorMessage,
  };
}

export async function sendWhatsAppTemplateMessage(input: {
  recipientPhone: string | null | undefined;
  templateName: string;
  parameters: TemplateParameterInput[];
  languageCode?: string;
  locationHeader?: TemplateLocationHeaderInput | null;
}): Promise<WhatsAppSendResult> {
  const config = getWhatsAppConfig();
  if (!config.configured) {
    return { sent: false, reason: "unconfigured" };
  }

  const normalizedPhone = normalizeWhatsAppPhone(input.recipientPhone, config.countryCode);
  if (!normalizedPhone) {
    return { sent: false, reason: "invalid-phone" };
  }

  try {
    const discovered = await resolveTemplateMetadataFromWaba(input.templateName, config);
    if (discovered?.status && discovered.status !== "APPROVED") {
      console.warn(
        `WhatsApp template "${input.templateName}" currently has status "${discovered.status}" in Meta (must be APPROVED before Meta can deliver it).`,
      );
    }
    const initialLanguage = input.languageCode?.trim() || discovered?.language || config.templateLanguage;
    const initialFormat = discovered?.parameterFormat || config.parameterFormat;
    const resolvedParameters = discovered && discovered.bodyParamNames.length > 0
      ? discovered.bodyParamNames.map((discoveredName, index) => {
          const byExactName = input.parameters.find((param) => param.name === discoveredName);
          return {
            name: discoveredName,
            value: byExactName?.value ?? input.parameters[index]?.value ?? "—",
          };
        })
      : input.parameters;
    const effectiveLocationHeader = discovered
      ? (discovered.hasLocationHeader ? input.locationHeader ?? null : null)
      : (input.locationHeader ?? null);

    let attempt = await postWhatsAppTemplateMessage({
      config,
      languageCode: initialLanguage,
      locationHeader: effectiveLocationHeader,
      parameterFormat: initialFormat,
      parameters: resolvedParameters,
      templateName: input.templateName,
      to: normalizedPhone,
    });

    // If WABA wasn't queried and locationHeader caused a header mismatch error (or vice versa), retry without/with locationHeader
    if (!attempt.ok && !discovered && input.locationHeader && (attempt.errorCode === 132000 || attempt.errorCode === 132012 || attempt.errorCode === 131008 || attempt.errorCode === 100)) {
      const withoutHeaderAttempt = await postWhatsAppTemplateMessage({
        config,
        languageCode: initialLanguage,
        locationHeader: null,
        parameterFormat: initialFormat,
        parameters: resolvedParameters,
        templateName: input.templateName,
        to: normalizedPhone,
      });
      if (withoutHeaderAttempt.ok) {
        attempt = withoutHeaderAttempt;
      }
    }

    // Fallback if language code in Meta is "en_US" instead of "en" (or vice versa) — Error #132001
    if (!attempt.ok && attempt.errorCode === 132001) {
      const fallbackLanguage = initialLanguage === "en" ? "en_US" : initialLanguage === "en_US" ? "en" : null;
      if (fallbackLanguage) {
        attempt = await postWhatsAppTemplateMessage({
          config,
          languageCode: fallbackLanguage,
          locationHeader: effectiveLocationHeader,
          parameterFormat: initialFormat,
          parameters: resolvedParameters,
          templateName: input.templateName,
          to: normalizedPhone,
        });
      }
    }

    // Only fallback to POSITIONAL when WABA metadata wasn't available to confirm NAMED format
    if (!attempt.ok && !discovered && initialFormat === "NAMED" && (attempt.errorCode === 132000 || attempt.errorCode === 100)) {
      const positionalAttempt = await postWhatsAppTemplateMessage({
        config,
        languageCode: initialLanguage,
        locationHeader: null,
        parameterFormat: "POSITIONAL",
        parameters: resolvedParameters,
        templateName: input.templateName,
        to: normalizedPhone,
      });
      if (positionalAttempt.ok) {
        attempt = positionalAttempt;
      }
    }

    if (attempt.ok) {
      return {
        sent: true,
        messageId: attempt.messageId,
      };
    }

    console.warn(`Unable to send WhatsApp template "${input.templateName}" to ${normalizedPhone}: ${attempt.errorMessage}`);
    return {
      sent: false,
      reason: "api-error",
      error: attempt.errorMessage,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown WhatsApp network error";
    console.warn(`Unable to send WhatsApp template "${input.templateName}":`, error);
    return {
      sent: false,
      reason: "network-error",
      error: message,
    };
  }
}

function formatLocationDisplay(
  locationName: string | null | undefined,
  locationAddress: string | null | undefined,
  locationLink?: string | null,
): string {
  const name = locationName?.trim() || "";
  const address = locationAddress?.trim() || "";
  const rawLink = locationLink?.trim() || "";
  const normalizedLink = rawLink
    ? (/^https?:\/\//i.test(rawLink) ? rawLink : `https://${rawLink}`)
    : "";
  const baseLocation = name && address && name.toLowerCase() !== address.toLowerCase()
    ? `${name}, ${address}`
    : address || name || "Business location";
  return normalizedLink ? `${baseLocation} - ${normalizedLink}` : baseLocation;
}

function formatAppointmentDateTime(startsAt: string, justAddToList?: boolean, bookedQueuePosition?: number): string {
  const formatted = formatShortDateTimeIst(startsAt);
  if (justAddToList && bookedQueuePosition && bookedQueuePosition > 0) {
    return `${formatted} (Queue #${bookedQueuePosition})`;
  }
  return formatted;
}

/**
 * Sends Template 1 (`appointment_booked_on_trapit`) to the Assigned Staff (if assigned) or the Business Owner.
 *
 * Template body:
 * *Appointment Booked on TRAPit.in*
 * Hello {{owner_staff_name}}, a new appointment has been scheduled by {{requester_name}} ({{requester_phone_number}}),
 * Scheduled for: {{date_and_time}}
 * Purpose: {{service_name}}
 * Location: {{address}}
 * Sign in to TRAPit.in to manage this appointment.
 */
export async function sendAppointmentBookedWhatsAppNotification(appointment: {
  assignedStaffIdentifier?: string | null;
  assignedStaffName?: string | null;
  assignedStaffPhone?: string | null;
  bookedQueuePosition?: number;
  justAddToList?: boolean;
  locationAddress: string;
  locationLink?: string | null;
  locationName: string;
  ownerIdentifier: string;
  ownerName: string | null;
  requesterIdentifier: string;
  requesterName: string;
  requesterPhone: string | null;
  serviceName?: string | null;
  startsAt: string;
  notes?: string | null;
}): Promise<WhatsAppSendResult> {
  const config = getWhatsAppConfig();
  if (!config.configured) {
    return { sent: false, reason: "unconfigured" };
  }

  const hasAssignedStaff = Boolean(appointment.assignedStaffIdentifier?.trim());
  const recipientPhone = hasAssignedStaff
    ? appointment.assignedStaffPhone?.trim() || appointment.assignedStaffIdentifier?.trim()
    : appointment.ownerIdentifier.trim();

  const recipientDisplayName = hasAssignedStaff
    ? appointment.assignedStaffName?.trim() || appointment.ownerName?.trim() || "Team Member"
    : appointment.ownerName?.trim() || appointment.assignedStaffName?.trim() || "Business Owner";

  const paramNames = parseConfiguredParamNames(
    process.env.WHATSAPP_BOOKED_PARAM_NAMES,
    DEFAULT_BOOKED_PARAM_NAMES,
  );

  const values = [
    recipientDisplayName,
    appointment.requesterName?.trim() || "Customer",
    appointment.requesterPhone?.trim() || appointment.requesterIdentifier.trim(),
    formatAppointmentDateTime(appointment.startsAt, appointment.justAddToList, appointment.bookedQueuePosition),
    appointment.serviceName?.trim() || "Consultation",
    formatLocationDisplay(appointment.locationName, appointment.locationAddress, appointment.locationLink),
    sanitizeWhatsAppTemplateParam(appointment.notes, "No notes"),
  ];

  return sendWhatsAppTemplateMessage({
    recipientPhone,
    templateName: config.bookedTemplate,
    parameters: paramNames.map((name, index) => ({
      name,
      value: values[index] ?? "—",
    })),
  });
}

/**
 * Sends Template 2 (`appointment_invitation_on_trapit`) to the invited business user.
 *
 * Template body:
 * Hello {{requester_name}}, {{owner_staff_name}} ({{owner_staff_number}}) has invited you for an appointment,
 * Scheduled for: {{date_and_time}}.
 * Purpose: {{service_name}}
 * Location: {{address}}
 * Please sign in to TRAPit.in to accept or decline this invitation before it expires.
 * *Appointment Invitation on TRAPit.in*
 */
export async function sendAppointmentInvitationWhatsAppNotification(invitation: {
  assignedStaffIdentifier?: string | null;
  assignedStaffName?: string | null;
  assignedStaffPhone?: string | null;
  locationAddress: string;
  locationLink?: string | null;
  locationName: string;
  occurrences: Array<{ serviceDateKey: string; startsAt: string }>;
  ownerIdentifier: string;
  ownerName: string | null;
  requesterIdentifier: string;
  requesterName: string;
  requesterPhone?: string | null;
  serviceName: string;
}): Promise<WhatsAppSendResult> {
  const config = getWhatsAppConfig();
  if (!config.configured) {
    return { sent: false, reason: "unconfigured" };
  }

  const recipientPhone = invitation.requesterPhone?.trim() || invitation.requesterIdentifier.trim();
  const inviterDisplayName = invitation.ownerName?.trim()
    || invitation.assignedStaffName?.trim()
    || "Business Owner";
  const inviterPhoneNumber = invitation.assignedStaffPhone?.trim()
    || invitation.assignedStaffIdentifier?.trim()
    || invitation.ownerIdentifier?.trim()
    || "—";

  const firstOccurrence = invitation.occurrences[0];
  const baseSchedule = firstOccurrence
    ? formatShortDateTimeIst(firstOccurrence.startsAt)
    : "Scheduled slot";
  const scheduleDisplay = invitation.occurrences.length > 1
    ? `${baseSchedule} (+${invitation.occurrences.length - 1} more slot${invitation.occurrences.length - 1 === 1 ? "" : "s"})`
    : baseSchedule;

  const paramNames = parseConfiguredParamNames(
    process.env.WHATSAPP_INVITATION_PARAM_NAMES,
    DEFAULT_INVITATION_PARAM_NAMES,
  );

  const rawRequesterName = invitation.requesterName?.trim() || "";
  const resolvedRequesterName = !rawRequesterName || rawRequesterName.toLowerCase() === "unregistered"
    ? "There"
    : rawRequesterName;

  const effectiveLocationLink = invitation.locationLink?.trim()
    || (invitation.locationAddress?.trim()
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(invitation.locationAddress.trim())}`
      : null);

  const values = [
    resolvedRequesterName,
    inviterDisplayName,
    inviterPhoneNumber,
    scheduleDisplay,
    invitation.serviceName?.trim() || "Consultation",
    formatLocationDisplay(invitation.locationName, invitation.locationAddress, effectiveLocationLink),
  ];

  return sendWhatsAppTemplateMessage({
    locationHeader: buildLocationHeaderInput(invitation.locationName, invitation.locationAddress, effectiveLocationLink),
    recipientPhone,
    templateName: config.invitationTemplate,
    parameters: paramNames.map((name, index) => ({
      name,
      value: values[index] ?? "—",
    })),
  });
}

/**
 * Sends `instant_test_scheduled_on_trapit` when an Instant Test is scheduled.
 */
export async function sendInstantTestScheduledWhatsAppNotification(input: {
  groupLink?: string | null;
  participantName: string;
  participantPhone: string;
  testCreatorName: string;
  testCreatorNumber: string;
  testGroup: string;
  testLink?: string | null;
  testName: string;
}): Promise<WhatsAppSendResult> {
  const config = getWhatsAppConfig();
  if (!config.configured) {
    return { sent: false, reason: "unconfigured" };
  }

  const paramNames = parseConfiguredParamNames(
    process.env.WHATSAPP_INSTANT_TEST_PARAM_NAMES,
    DEFAULT_INSTANT_TEST_PARAM_NAMES,
  );

  const values = [
    input.participantName?.trim() || "Participant",
    input.testCreatorName?.trim() || "Test Creator",
    input.testCreatorNumber?.trim() || "—",
    input.testName?.trim() || "Instant Test",
    input.testGroup?.trim() || "Group",
    input.testLink?.trim() || "—",
    input.groupLink?.trim() || "—",
  ];

  return sendWhatsAppTemplateMessage({
    recipientPhone: input.participantPhone,
    templateName: config.instantTestTemplate,
    parameters: paramNames.map((name, index) => ({
      name,
      value: values[index] ?? "—",
    })),
  });
}

/**
 * Sends `rapid_test_scheduled` when a Rapid Test is scheduled.
 */
export async function sendRapidTestScheduledWhatsAppNotification(input: {
  groupLink?: string | null;
  participantName: string;
  participantPhone: string;
  testCreatorName: string;
  testCreatorNumber: string;
  testGroup: string;
  testLink?: string | null;
  testName: string;
}): Promise<WhatsAppSendResult> {
  const config = getWhatsAppConfig();
  if (!config.configured) {
    return { sent: false, reason: "unconfigured" };
  }

  const paramNames = parseConfiguredParamNames(
    process.env.WHATSAPP_RAPID_TEST_PARAM_NAMES,
    DEFAULT_RAPID_TEST_PARAM_NAMES,
  );

  const values = [
    input.participantName?.trim() || "Participant",
    input.testCreatorName?.trim() || "Test Creator",
    input.testCreatorNumber?.trim() || "—",
    input.testName?.trim() || "Rapid Test",
    input.testGroup?.trim() || "Group",
    input.testLink?.trim() || "—",
    input.groupLink?.trim() || "—",
  ];

  return sendWhatsAppTemplateMessage({
    recipientPhone: input.participantPhone,
    templateName: config.rapidTestTemplate,
    parameters: paramNames.map((name, index) => ({
      name,
      value: values[index] ?? "—",
    })),
  });
}

/**
 * Sends `test_scheduled_on_trapit` for a Standard Test (20 minutes before scheduled start time).
 */
export async function sendStandardTestScheduledWhatsAppNotification(input: {
  groupLink?: string | null;
  participantName: string;
  participantPhone: string;
  startsAt: string;
  testCreatorName: string;
  testCreatorNumber: string;
  testGroup: string;
  testLink?: string | null;
  testName: string;
}): Promise<WhatsAppSendResult> {
  const config = getWhatsAppConfig();
  if (!config.configured) {
    return { sent: false, reason: "unconfigured" };
  }

  const paramNames = parseConfiguredParamNames(
    process.env.WHATSAPP_SCHEDULED_TEST_PARAM_NAMES,
    DEFAULT_SCHEDULED_TEST_PARAM_NAMES,
  );

  const values = [
    input.participantName?.trim() || "Participant",
    input.testCreatorName?.trim() || "Test Creator",
    input.testCreatorNumber?.trim() || "—",
    formatShortDateTimeIst(input.startsAt),
    input.testName?.trim() || "Scheduled Test",
    input.testGroup?.trim() || "Group",
    input.testLink?.trim() || "—",
    input.groupLink?.trim() || "—",
  ];

  return sendWhatsAppTemplateMessage({
    recipientPhone: input.participantPhone,
    templateName: config.scheduledTestTemplate,
    parameters: paramNames.map((name, index) => ({
      name,
      value: values[index] ?? "—",
    })),
  });
}

/**
 * Sends a free-form reply. Meta only delivers these inside the 24-hour customer service window
 * that opens when the user last messaged the TRAPit number.
 */
export async function sendWhatsAppTextMessage(input: {
  body: string;
  recipientPhone: string;
}): Promise<WhatsAppSendResult> {
  const config = getWhatsAppConfig();
  if (!config.configured) {
    return { sent: false, reason: "unconfigured" };
  }

  const to = normalizeWhatsAppPhone(input.recipientPhone, config.countryCode);
  if (!to) {
    return { sent: false, reason: "invalid-phone" };
  }

  try {
    const response = await fetch(
      `https://graph.facebook.com/${encodeURIComponent(config.apiVersion)}/${encodeURIComponent(config.phoneNumberId)}/messages`,
      {
        body: JSON.stringify({
          messaging_product: "whatsapp",
          text: { body: input.body, preview_url: true },
          to,
          type: "text",
        }),
        headers: { Authorization: `Bearer ${config.accessToken}`, "Content-Type": "application/json" },
        method: "POST",
      },
    );
    const payload = (await response.json().catch(() => ({}))) as {
      error?: { message?: string };
      messages?: Array<{ id?: string }>;
    };

    if (!response.ok) {
      return { sent: false, reason: "api-error", error: payload.error?.message || `WhatsApp API failed with HTTP ${response.status}` };
    }

    return { sent: true, messageId: payload.messages?.[0]?.id ?? null };
  } catch (error) {
    return { sent: false, reason: "network-error", error: error instanceof Error ? error.message : "Unknown WhatsApp network error" };
  }
}

type CancelledAppointmentInput = {
  assignedStaffIdentifier?: string | null;
  assignedStaffName?: string | null;
  assignedStaffPhone?: string | null;
  locationAddress: string;
  locationLink?: string | null;
  locationName: string;
  ownerIdentifier: string;
  ownerName: string | null;
  reason: string;
  requesterIdentifier: string;
  requesterName: string;
  requesterPhone?: string | null;
  serviceName?: string | null;
  startsAt: string;
};

/**
 * Sends `appointment_cancelled_by_user` to the assigned staff (or the owner) when the requester cancels.
 * Body variables, in order: owner_staff_name, requester_name, requester_phone_number, date_and_time, service_name, address, reason.
 */
export async function sendAppointmentCancelledByUserWhatsAppNotification(appointment: CancelledAppointmentInput): Promise<WhatsAppSendResult> {
  const hasAssignedStaff = Boolean(appointment.assignedStaffIdentifier?.trim());
  const recipientPhone = hasAssignedStaff
    ? appointment.assignedStaffPhone?.trim() || appointment.assignedStaffIdentifier?.trim()
    : appointment.ownerIdentifier.trim();
  const recipientName = hasAssignedStaff
    ? appointment.assignedStaffName?.trim() || appointment.ownerName?.trim() || "Team Member"
    : appointment.ownerName?.trim() || "Business Owner";
  const paramNames = parseConfiguredParamNames(
    process.env.WHATSAPP_CANCELLED_BY_USER_PARAM_NAMES,
    DEFAULT_CANCELLED_BY_USER_PARAM_NAMES,
  );
  const values = [
    recipientName,
    appointment.requesterName?.trim() || "Customer",
    appointment.requesterPhone?.trim() || appointment.requesterIdentifier.trim(),
    formatShortDateTimeIst(appointment.startsAt),
    appointment.serviceName?.trim() || "Consultation",
    formatLocationDisplay(appointment.locationName, appointment.locationAddress, appointment.locationLink),
    sanitizeWhatsAppTemplateParam(appointment.reason),
  ];

  return sendWhatsAppTemplateMessage({
    recipientPhone,
    templateName: process.env.WHATSAPP_TEMPLATE_CANCELLED_BY_USER?.trim() || DEFAULT_CANCELLED_BY_USER_TEMPLATE,
    parameters: paramNames.map((name, index) => ({ name, value: values[index] ?? "—" })),
  });
}

/**
 * Sends `appointment_cancelled_by_owner` to the requester when the owner or staff cancels.
 * Body variables, in order: requester_name, owner_staff_name, owner_staff_number, date_and_time, service_name, address, reason.
 */
export async function sendAppointmentCancelledByOwnerWhatsAppNotification(appointment: CancelledAppointmentInput): Promise<WhatsAppSendResult> {
  const requesterName = appointment.requesterName?.trim();
  const senderName = appointment.assignedStaffName?.trim() || appointment.ownerName?.trim() || "Business Owner";
  const senderNumber = appointment.assignedStaffPhone?.trim()
    || appointment.assignedStaffIdentifier?.trim()
    || appointment.ownerIdentifier.trim()
    || "—";
  const paramNames = parseConfiguredParamNames(
    process.env.WHATSAPP_CANCELLED_BY_OWNER_PARAM_NAMES,
    DEFAULT_CANCELLED_BY_OWNER_PARAM_NAMES,
  );
  const values = [
    !requesterName || requesterName.toLowerCase() === "unregistered" ? "There" : requesterName,
    senderName,
    senderNumber,
    formatShortDateTimeIst(appointment.startsAt),
    appointment.serviceName?.trim() || "Consultation",
    formatLocationDisplay(appointment.locationName, appointment.locationAddress, appointment.locationLink),
    sanitizeWhatsAppTemplateParam(appointment.reason),
  ];

  return sendWhatsAppTemplateMessage({
    recipientPhone: appointment.requesterPhone?.trim() || appointment.requesterIdentifier,
    templateName: process.env.WHATSAPP_TEMPLATE_CANCELLED_BY_OWNER?.trim() || DEFAULT_CANCELLED_BY_OWNER_TEMPLATE,
    parameters: paramNames.map((name, index) => ({ name, value: values[index] ?? "—" })),
  });
}

/**
 * Sends `payment_processed_on_trapit` once a group payment has settled.
 * Body variables, in order: participant_name, group_name, amount, transaction_id.
 */
export async function sendGroupPaymentProcessedWhatsAppNotification(input: {
  amountInr: number;
  groupName: string;
  participantName: string | null;
  participantPhone: string;
  transactionId: string | null;
}): Promise<WhatsAppSendResult> {
  const paramNames = parseConfiguredParamNames(
    process.env.WHATSAPP_PAYMENT_PROCESSED_PARAM_NAMES,
    DEFAULT_PAYMENT_PROCESSED_PARAM_NAMES,
  );
  const values = [
    input.participantName?.trim() || "Participant",
    input.groupName?.trim() || "Group",
    `INR ${input.amountInr}`,
    input.transactionId?.trim() || "—",
  ];

  return sendWhatsAppTemplateMessage({
    recipientPhone: input.participantPhone,
    templateName: process.env.WHATSAPP_TEMPLATE_PAYMENT_PROCESSED?.trim() || DEFAULT_PAYMENT_PROCESSED_TEMPLATE,
    parameters: paramNames.map((name, index) => ({ name, value: values[index] ?? "—" })),
  });
}
