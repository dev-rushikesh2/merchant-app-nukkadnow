export function formatOrderInboxCode(code: string): string {
  return code.toUpperCase();
}

export function parseOrderTimestamp(raw: unknown): Date | null {
  if (!raw) return null;
  const parsed = raw instanceof Date ? raw : new Date(String(raw));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** Formats real clock time (e.g., "08:45 PM") from an order timestamp. */
export function formatOrderClockTime(
  order: { time?: string; createdAt?: string | Date },
  fallback = ''
): string {
  const date = parseOrderTimestamp(order?.createdAt);
  if (date) {
    return date.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  }
  return order?.time || fallback;
}

/** Formats calendar label ("Today", "Yesterday", or "25 Nov 2026") from an order timestamp. */
export function formatOrderDateLabel(
  order: { date?: string; createdAt?: string | Date },
  fallback = ''
): string {
  const date = parseOrderTimestamp(order?.createdAt);
  if (date) {
    const now = new Date();
    if (isSameCalendarDay(date, now)) return 'Today';

    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (isSameCalendarDay(date, yesterday)) return 'Yesterday';

    return date.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  return order?.date || fallback;
}

/** Formats live elapsed + real clock time (e.g., "2m ago • 01:22 PM" or "25 Nov, 08:45 PM"). */
export function formatOrderLiveTimestamp(
  order: { time?: string; createdAt?: string | Date },
  nowMs = Date.now()
): string {
  const date = parseOrderTimestamp(order?.createdAt);
  if (!date) return order?.time || '';

  const clock = date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const now = new Date(nowMs);
  const diffMs = nowMs - date.getTime();

  if (isSameCalendarDay(date, now) && diffMs >= 0) {
    if (diffMs < 60_000) return `Just now • ${clock}`;
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 60) return `${mins}m ago • ${clock}`;
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ago • ${clock}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameCalendarDay(date, yesterday)) {
    return `Yesterday, ${clock}`;
  }

  const dayMonth = date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
  });
  return `${dayMonth}, ${clock}`;
}

/** Formats full date & time string (e.g., "25 Nov 2026, 08:45 PM" or "Today, 01:22 PM"). */
export function formatOrderDateTimeFull(
  order: { time?: string; date?: string; createdAt?: string | Date },
  fallback = ''
): string {
  const date = parseOrderTimestamp(order?.createdAt);
  if (date) {
    const datePart = formatOrderDateLabel({ createdAt: date });
    const timePart = formatOrderClockTime({ createdAt: date });
    return `${datePart}, ${timePart}`;
  }
  return order?.time || order?.date || fallback;
}
