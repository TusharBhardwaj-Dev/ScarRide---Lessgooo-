/**
 * Door-to-door allowances (R2, ADR-007). Timetables say nothing about the minutes
 * spent inside a station or buying a ticket, so ScarRide adds these documented
 * allowances and labels them Estimated. They are explained on the Trust center
 * (/trust#door-to-door) and only change with a note in its change log.
 */
export const ALLOWANCES = {
  /**
   * Per metro or rail ride: from the street, through security and down to the
   * platform, and back up at the other end. Fixed until station gate data is wired in.
   */
  inStationSecPerStationRide: 4 * 60,
  /** Once per trip that uses metro or rail: token machine or card top-up queue. */
  ticketingSec: 2 * 60,
} as const;

export function allowanceMethod(kind: 'inStation' | 'ticketing'): string {
  return `/trust#door-to-door-${kind === 'inStation' ? 'in-station' : 'ticketing'}`;
}
