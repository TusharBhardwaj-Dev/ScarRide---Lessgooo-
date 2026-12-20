// ---------------------------------------------------------------------------
// Leave-by assistant (R4): when to be told, and a calendar file that works without us.
// ---------------------------------------------------------------------------

export interface LeaveBy {
  id: string;
  title: string;
  body: string;
  /** ISO times. */
  leaveAt: string;
  arriveAt: string;
  /** Minutes before leaving. */
  alertMin: number;
  place?: string;
  url?: string;
}

const stamp = (iso: string | number) =>
  new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
/** RFC 5545 text: escapes, then folds at 75 octets without splitting a letter. */
const escape = (s: string) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/([,;])/g, '\\$1');
function fold(line: string): string {
  const out: string[] = [];
  let part = '';
  let size = 0;
  for (const ch of line) {
    const bytes = new TextEncoder().encode(ch).length;
    if (size + bytes > 74) {
      out.push(part);
      part = '';
      size = 0;
    }
    part += ch;
    size += bytes;
  }
  return [...out, part].join('\r\n ');
}

/** An .ics file with an alarm. Any calendar app can open it. */
export function calendarFile(r: LeaveBy, now = Date.now()): string {
  return (
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ScarRide//Leave-by//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:${escape(r.id)}@scarride`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(r.leaveAt)}`,
      `DTEND:${stamp(r.arriveAt)}`,
      `SUMMARY:${escape(r.title)}`,
      `DESCRIPTION:${escape(r.body)}`,
      ...(r.place ? [`LOCATION:${escape(r.place)}`] : []),
      ...(r.url ? [`URL:${r.url}`] : []),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escape(r.title)}`,
      `TRIGGER:-PT${Math.max(0, Math.round(r.alertMin))}M`,
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ]
      .map(fold)
      .join('\r\n') + '\r\n'
  );
}

/** When to speak up, and whether it is still worth it. */
export function reminderState(
  r: { leaveAt: string; alertMin: number },
  now: number,
): 'waiting' | 'due' | 'past' {
  const leave = Date.parse(r.leaveAt);
  if (now >= leave + 10 * 60_000) return 'past';
  return now >= leave - r.alertMin * 60_000 ? 'due' : 'waiting';
}
