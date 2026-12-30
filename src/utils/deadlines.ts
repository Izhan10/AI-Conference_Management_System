const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Today's calendar date in the browser's local timezone, formatted as YYYY-MM-DD. */
export const currentLocalDate = (now: Date = new Date()): string => {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const isCalendarDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !DATE_ONLY_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
};

/**
 * Converts a CFP deadline to an instant using the same semantics as the
 * server's paperService.deadlineFor(): date-only values close at the end of
 * that UTC day, while full timestamps keep their exact instant.
 */
export const deadlineInstant = (deadline: string | undefined | null): number | null => {
  const value = deadline?.trim();
  if (!value) return null;
  const parsed = DATE_ONLY_PATTERN.test(value)
    ? Date.parse(`${value}T23:59:59.999Z`)
    : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const isDeadlinePassed = (
  deadline: string | undefined | null,
  options: {
    /** Use the real clock (server-backed author deadlines). */
    useRealDate?: boolean;
    /** Demo timeline date used for local prototype records. */
    simulatedDate?: string;
    now?: number;
  } = {}
): boolean => {
  const value = deadline?.trim();
  if (!value) return false;

  if (options.useRealDate) {
    const instant = deadlineInstant(value);
    return instant !== null && (options.now ?? Date.now()) > instant;
  }

  if (DATE_ONLY_PATTERN.test(value)) {
    const calendarDate = options.simulatedDate || currentLocalDate(new Date(options.now ?? Date.now()));
    if (isCalendarDate(calendarDate)) return calendarDate > value;
  }

  const instant = deadlineInstant(value);
  return instant !== null && (options.now ?? Date.now()) > instant;
};
