export function isSameLocalCalendarDay(startIso?: string | null, endIso?: string | null): boolean {
  if (!startIso || !endIso) return true;
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return true;
  return (
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth() &&
    start.getDate() === end.getDate()
  );
}

export function formatBookingDateRange(startIso?: string | null, endIso?: string | null): string {
  if (!startIso) return '—';
  const start = new Date(startIso);
  if (isNaN(start.getTime())) return '—';

  if (!endIso || isSameLocalCalendarDay(startIso, endIso)) {
    return start.toLocaleDateString([], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  const end = new Date(endIso);
  if (isNaN(end.getTime())) {
    return start.toLocaleDateString([], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  const sameYear = start.getFullYear() === end.getFullYear();
  const startStr = start.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const endStr = end.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return `${startStr} → ${endStr}`;
}

export function formatBookingTimeRange(startIso?: string | null, endIso?: string | null): string {
  if (!startIso) return '—';
  const start = new Date(startIso);
  if (isNaN(start.getTime())) return '—';

  const startTime = start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (!endIso) return startTime;

  const end = new Date(endIso);
  if (isNaN(end.getTime())) return startTime;

  const endTime = end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  if (isSameLocalCalendarDay(startIso, endIso)) {
    return `${startTime} - ${endTime}`;
  }

  const startDay = start.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const endDay = end.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${startDay}, ${startTime} → ${endDay}, ${endTime}`;
}
