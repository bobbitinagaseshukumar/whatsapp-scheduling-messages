import { BadRequestError } from './appError';

export const DEFAULT_SCHEDULING_TIMEZONE = 'Asia/Kolkata';

export interface TimezoneOption {
  value: string;
  label: string;
}

export const COMMON_SCHEDULING_TIMEZONES: readonly TimezoneOption[] = [
  { value: 'Asia/Kolkata', label: 'India Standard Time (Asia/Kolkata, IST +05:30)' },
  { value: 'UTC', label: 'Coordinated Universal Time (UTC +00:00)' },
  { value: 'Asia/Dubai', label: 'Gulf Standard Time (Asia/Dubai, GST +04:00)' },
  { value: 'Asia/Singapore', label: 'Singapore Time (Asia/Singapore, SGT +08:00)' },
  { value: 'Europe/London', label: 'United Kingdom (Europe/London, GMT/BST)' },
  { value: 'America/New_York', label: 'Eastern Time (America/New_York, ET)' },
  { value: 'America/Los_Angeles', label: 'Pacific Time (America/Los_Angeles, PT)' },
  { value: 'Australia/Sydney', label: 'Australian Eastern Time (Australia/Sydney, AET)' },
] as const;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})$/;
const MAX_SCHEDULE_HORIZON_DAYS = 365;
const MIN_FUTURE_LEAD_MS = 30_000;

export function isValidIanaTimezone(timeZone: string): boolean {
  const trimmed = timeZone.trim();
  if (!trimmed) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

function extractWallClockParts(
  utcMillis: number,
  timeZone: string,
): { year: number; month: number; day: number; hour: number; minute: number } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const parts = formatter.formatToParts(new Date(utcMillis));
  const lookup: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      lookup[part.type] = Number(part.value);
    }
  }
  const rawHour = lookup.hour ?? 0;
  return {
    year: lookup.year ?? 0,
    month: lookup.month ?? 0,
    day: lookup.day ?? 0,
    hour: rawHour === 24 ? 0 : rawHour,
    minute: lookup.minute ?? 0,
  };
}

/**
 * Converts a user-selected calendar date (YYYY-MM-DD), 24h local time (HH:mm),
 * and IANA timezone into an authoritative UTC Date, rejecting invalid calendar dates
 * and nonexistent DST spring-forward gap times.
 */
export function convertLocalDateTimeToUtc(
  scheduledDate: string,
  scheduledTime: string,
  timeZone: string,
): Date {
  if (!isValidIanaTimezone(timeZone)) {
    throw new BadRequestError('Unsupported or invalid IANA timezone identifier.', [
      { field: 'timezone', message: 'Select a valid IANA timezone (e.g. Asia/Kolkata).' },
    ]);
  }

  const dateMatch = DATE_PATTERN.exec(scheduledDate.trim());
  const timeMatch = TIME_PATTERN.exec(scheduledTime.trim());
  if (!dateMatch || !timeMatch) {
    throw new BadRequestError('Invalid scheduled date or time format.', [
      { field: 'scheduledDate', message: 'Expected YYYY-MM-DD date and HH:mm 24-hour time.' },
    ]);
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    throw new BadRequestError('Scheduled date or time is out of valid calendar bounds.');
  }

  const targetWallUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const probeDate = new Date(targetWallUtc);
  if (
    probeDate.getUTCFullYear() !== year ||
    probeDate.getUTCMonth() !== month - 1 ||
    probeDate.getUTCDate() !== day
  ) {
    throw new BadRequestError(
      'Selected calendar date does not exist (e.g., invalid day for month).',
    );
  }

  let utcEstimate = targetWallUtc;
  for (let i = 0; i < 3; i++) {
    const observed = extractWallClockParts(utcEstimate, timeZone);
    const observedWallUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      0,
      0,
    );
    const diff = targetWallUtc - observedWallUtc;
    if (diff === 0) break;
    utcEstimate += diff;
  }

  const finalCheck = extractWallClockParts(utcEstimate, timeZone);
  if (
    finalCheck.year !== year ||
    finalCheck.month !== month ||
    finalCheck.day !== day ||
    finalCheck.hour !== hour ||
    finalCheck.minute !== minute
  ) {
    throw new BadRequestError(
      `The selected local time (${scheduledDate} ${scheduledTime}) does not exist in ${timeZone} due to a daylight saving transition.`,
    );
  }

  return new Date(utcEstimate);
}

/**
 * Validates that a future schedule timestamp is strictly in the future against the server's
 * authoritative UTC clock and within the allowed 365-day scheduling horizon.
 */
export function resolveAuthoritativeScheduleUtc(params: {
  scheduleMode: 'NOW' | 'LATER';
  scheduledDate?: string;
  scheduledTime?: string;
  timezone?: string;
  nowMs?: number;
}): { scheduledForUtc: Date; timezone: string } {
  const timezone = params.timezone?.trim() || DEFAULT_SCHEDULING_TIMEZONE;
  if (!isValidIanaTimezone(timezone)) {
    throw new BadRequestError('Invalid IANA timezone identifier.');
  }

  const authoritativeNowMs = params.nowMs ?? Date.now();
  if (params.scheduleMode === 'NOW') {
    return {
      scheduledForUtc: new Date(authoritativeNowMs),
      timezone,
    };
  }

  if (!params.scheduledDate || !params.scheduledTime) {
    throw new BadRequestError('Scheduled date and time are required when scheduling for later.', [
      { field: 'scheduledDate', message: 'Provide both scheduledDate and scheduledTime.' },
    ]);
  }

  const scheduledForUtc = convertLocalDateTimeToUtc(
    params.scheduledDate,
    params.scheduledTime,
    timezone,
  );

  if (scheduledForUtc.getTime() <= authoritativeNowMs + MIN_FUTURE_LEAD_MS) {
    throw new BadRequestError(
      'Scheduled execution time must be at least 1 minute in the future (evaluated in server UTC time).',
      [{ field: 'scheduledTime', message: 'Choose a future date and time.' }],
    );
  }

  const maxFutureMs = authoritativeNowMs + MAX_SCHEDULE_HORIZON_DAYS * 24 * 60 * 60 * 1000;
  if (scheduledForUtc.getTime() > maxFutureMs) {
    throw new BadRequestError(
      `Messages can be scheduled at most ${MAX_SCHEDULE_HORIZON_DAYS} days in advance.`,
    );
  }

  return { scheduledForUtc, timezone };
}
