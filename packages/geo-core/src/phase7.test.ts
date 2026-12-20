import { describe, expect, it } from 'vitest';
import { passAdvice } from './passes.js';
import { nearestStations, parkRideLots, type StationParking } from './rail.js';
import { calendarFile, reminderState } from './reminders.js';

describe('leave-by', () => {
  const r = {
    id: 'a1',
    title: 'Leave for मियापुर, now; please',
    body: `Line one\nLine two ${'लंबा '.repeat(30)}`,
    leaveAt: '2026-12-21T09:30:00+05:30',
    arriveAt: '2026-12-21T10:15:00+05:30',
    alertMin: 10,
  };

  it('writes a calendar file that follows RFC 5545', () => {
    const ics = calendarFile(r, Date.parse('2026-12-20T00:00:00Z'));
    expect(ics).toContain('DTSTART:20261221T040000Z\r\n');
    expect(ics).toContain('DTEND:20261221T044500Z\r\n');
    expect(ics).toContain('TRIGGER:-PT10M\r\n');
    expect(ics).toContain('SUMMARY:Leave for मियापुर\\, now\\; please');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    for (const line of ics.split('\r\n'))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    // Unfolding gives the text back, so no letter was cut in two.
    expect(ics.replace(/\r\n /g, '')).toContain(`Line one\\nLine two ${'लंबा '.repeat(30)}`);
  });

  it('knows when to speak up', () => {
    const at = (t: string) => reminderState(r, Date.parse(`2026-12-21T${t}:00+05:30`));
    expect([at('09:19'), at('09:20'), at('09:35'), at('09:40')]).toEqual([
      'waiting',
      'due',
      'due',
      'past',
    ]);
  });
});

describe('pass advice', () => {
  const passes = [
    { id: 'day', price: 40, days: 1 },
    { id: 'month', price: 800, days: 30 },
  ];
  it('compares a month of trips with what passes cost', () => {
    const { perTrip, advice } = passAdvice(passes, { fare: 15, tripsPerWeek: 20 });
    expect(perTrip).toBe(1200);
    expect(advice[0]).toEqual({ id: 'month', cost: 800, passes: 1, saves: 400, fromTrips: 54 });
    expect(advice[1]).toMatchObject({ id: 'day', cost: 1120, passes: 28 });
  });
  it('buys a day pass only for days with travel', () => {
    const { advice } = passAdvice(passes, { fare: 15, tripsPerWeek: 10 });
    expect(advice.find((a) => a.id === 'day')).toMatchObject({ passes: 20, cost: 800 });
  });
  it('says when a pass costs more', () => {
    const { advice } = passAdvice(passes, { fare: 10, tripsPerWeek: 4 });
    expect(advice.every((a) => a.saves < 0)).toBe(true);
  });
});

describe('stations and car parks', () => {
  const lot = (id: string, x: number, station: string, forStation = false): StationParking => ({
    id,
    at: [x, 17],
    station,
    stationM: 50,
    forStation,
    fee: 'unknown',
  });
  it('nearest first', () => {
    const s = (id: string, x: number) => ({ id, name: { en: id }, at: [x, 17] as const });
    expect(nearestStations([78.1, 17], [s('far', 78.5), s('near', 78.12)], 1)).toMatchObject([
      { id: 'near', meters: 2127 },
    ]);
  });
  it('offers only car parks on the way, one per station', () => {
    const lots = [
      lot('at home', 78.001, 'Home'),
      lot('behind', 77.9, 'Behind'),
      lot('street', 78.05, 'Middle'),
      lot('own', 78.055, 'Middle', true),
      lot('at the goal', 78.295, 'Goal'),
      lot('later', 78.15, 'Later'),
    ];
    expect(parkRideLots([78, 17], [78.3, 17], lots).map((l) => l.id)).toEqual(['own', 'later']);
  });
});
