import type { Organization } from '@scarride/geo-core';

/**
 * The demonstration organization (simulated). Its key is public on purpose: it only exists on
 * Demo servers, and POST /v1/demo/reset puts it back as it was.
 */
export const DEMO_ORG_KEY = 'demo-campus-key';

const WEEK = [1, 2, 3, 4, 5];
const GATE = { name: 'Demo Campus, main gate', at: [77.1855, 28.5456] as [number, number] };

export const demoOrg = (): Organization => ({
  code: 'DEMOCAMPUS',
  name: 'Demo Campus (simulated)',
  region: 'in-dl-delhi',
  gate: GATE,
  shifts: [
    { id: 'early', name: 'Early classes', start: '08:00', end: '14:00', people: 220 },
    { id: 'day', name: 'Day classes and offices', start: '09:30', end: '17:30', people: 900 },
    { id: 'late', name: 'Late labs', start: '11:00', end: '19:00', people: 180 },
  ],
  shuttles: [
    {
      id: 'north',
      name: 'Demo Shuttle North',
      seats: 40,
      days: WEEK,
      stops: [
        { name: 'Karol Bagh stop', at: [77.1905, 28.6514] },
        { name: 'Dhaula Kuan stop', at: [77.1614, 28.5921] },
        GATE,
      ],
      trips: [
        { direction: 'to', times: ['07:00', '07:22', '07:40'] },
        { direction: 'to', times: ['08:25', '08:52', '09:15'] },
        { direction: 'to', times: ['08:40', '09:05', '09:25'] },
        { direction: 'from', times: ['17:45', '18:10', '18:40'] },
        { direction: 'from', times: ['19:15', '19:38', '20:05'] },
      ],
    },
    {
      id: 'east',
      name: 'Demo Shuttle East',
      seats: 30,
      days: WEEK,
      stops: [
        { name: 'India Gate stop', at: [77.2295, 28.6129] },
        { name: 'Lajpat Nagar stop', at: [77.2373, 28.5677] },
        GATE,
      ],
      trips: [
        { direction: 'to', times: ['08:20', '08:45', '09:20'] },
        { direction: 'to', times: ['10:00', '10:20', '10:50'] },
        { direction: 'from', times: ['17:40', '18:10', '18:40'] },
      ],
    },
  ],
  updatedAt: '2026-12-20T00:00:00.000Z',
  demo: true,
});
