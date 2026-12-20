import { describe, expect, it } from 'vitest';
import type { LngLat } from './maps.js';
import { orgProblems, orgReport, shuttleRides, type Organization } from './organizations.js';

const GATE = { name: 'Gate', at: [77.1855, 28.5456] as LngLat };
const A = { name: 'A', at: [77.1905, 28.6514] as LngLat };
const B = { name: 'B', at: [77.1614, 28.5921] as LngLat };
const shift = { id: 'day', name: 'Day', start: '09:30', end: '17:30', people: 300 };
const org: Pick<Organization, 'gate' | 'shifts' | 'shuttles'> = {
  gate: GATE,
  shifts: [shift],
  shuttles: [
    {
      id: 'n',
      name: 'North',
      seats: 40,
      days: [1, 2, 3, 4, 5],
      stops: [A, B, GATE],
      trips: [
        { direction: 'to', times: ['07:00', '07:22', '07:40'] },
        { direction: 'to', times: ['08:25', '08:52', '09:15'] },
        { direction: 'to', times: ['08:45', '09:10', '09:30'] },
        { direction: 'from', times: ['17:30', '17:50', '18:15'] },
        { direction: 'from', times: ['17:45', '18:10', '18:40'] },
      ],
    },
  ],
};
// 2026-12-21 is a Monday.
const q = { home: B.at, date: '2026-12-21', shift } as const;

describe('shuttles for a shift', () => {
  it('takes the last one that is at the gate five minutes early, from the nearest stop', () => {
    const [r] = shuttleRides(org, { ...q, direction: 'to' });
    expect(r).toMatchObject({
      board: { name: 'B' },
      alight: { name: 'Gate' },
      departAt: '2026-12-21T03:22:00.000Z',
      arriveAt: '2026-12-21T03:45:00.000Z',
      stopDistanceM: 0,
    });
  });
  it('takes the first one home after the shift, with the stops the other way round', () => {
    const [r] = shuttleRides(org, { ...q, direction: 'from' });
    expect(r).toMatchObject({
      board: { name: 'Gate' },
      alight: { name: 'B' },
      departAt: '2026-12-21T12:15:00.000Z',
      arriveAt: '2026-12-21T12:40:00.000Z',
    });
  });
  it('has none on a day it does not run, nor hours before the shift', () => {
    expect(shuttleRides(org, { ...q, direction: 'to', date: '2026-12-20' })).toEqual([]);
    const noon = { ...shift, start: '12:00' };
    expect(shuttleRides(org, { ...q, direction: 'to', shift: noon })).toEqual([]);
  });
});

describe('the dashboard', () => {
  it('counts seats that come in time, each once', () => {
    const early = { ...shift, id: 'early', start: '08:00', people: 30 };
    const { shifts } = orgReport({ ...org, shifts: [shift, early] });
    // 07:40 serves the early shift, 09:15 the day shift; 09:30 is too late for both.
    expect(shifts.map((s) => [s.shift.id, s.seats, s.short])).toEqual([
      ['early', 30, 0],
      ['day', 40, 260],
    ]);
  });
  it('suggests moving half of the biggest group when that lowers the peak', () => {
    const { stagger, arrivals } = orgReport(org);
    expect(arrivals).toEqual([
      { at: '09:00', people: 100 },
      { at: '09:15', people: 200 },
    ]);
    expect(stagger).toEqual({
      shiftId: 'day',
      people: 150,
      start: '10:00',
      peakNow: 200,
      peakThen: 100,
    });
  });
  it('suggests nothing when groups already come apart, and survives an empty organization', () => {
    const at = (start: string) => ({ ...shift, id: start, start, people: 100 });
    const spread = [at('09:00'), at('09:30'), at('10:00')];
    expect(orgReport({ shifts: spread, shuttles: [] }).stagger).toBeUndefined();
    expect(orgReport({ shifts: [], shuttles: [] })).toEqual({ arrivals: [], shifts: [] });
  });
});

describe('checks before publishing', () => {
  it('passes a good schedule and names each fault', () => {
    expect(orgProblems(org)).toEqual([]);
    const [s] = org.shuttles;
    if (!s) throw new Error('no shuttle');
    const bad = {
      ...org,
      shuttles: [
        { ...s, trips: [{ direction: 'to' as const, times: ['07:00', '06:50', '07:40'] }] },
        { ...s, stops: [A, GATE, B], trips: [{ direction: 'to' as const, times: ['07:00'] }] },
      ],
    };
    expect(orgProblems(bad).map((p) => p.problem)).toEqual([
      'same-id',
      'times-order',
      'last-stop',
      'times-count',
    ]);
  });
});
