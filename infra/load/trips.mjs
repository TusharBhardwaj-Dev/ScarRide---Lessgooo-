// The trips both load tools ask for: real places, so the engines do real work.
export const TRIPS = [
  { region: 'in-dl-delhi', from: [77.1907, 28.6441], to: [77.2295, 28.6129], q: 'India Gate' },
  { region: 'in-dl-delhi', from: [77.209, 28.6328], to: [77.0688, 28.5921], q: 'Dwarka' },
  { region: 'in-dl-delhi', from: [77.2773, 28.6468], to: [77.1025, 28.7041], q: 'Rohini' },
  { region: 'in-up-noida', from: [77.391, 28.5355], to: [77.3261, 28.5708], q: 'Sector 18' },
  { region: 'in-tg-hyderabad', from: [78.373, 17.4965], to: [78.4483, 17.4375], q: 'Ameerpet' },
  { region: 'in-tg-hyderabad', from: [78.3772, 17.4422], to: [78.501, 17.4337], q: 'Charminar' },
  { region: 'in-tg-hyderabad', from: [78.5522, 17.3457], to: [78.4747, 17.3616], q: 'Nampally' },
];
/** One visitor: a map, two searches, then a comparison of every way to go. */
export function requestsFor(trip, sessionId, at) {
  const { from, to, q } = trip;
  const sessionToken = 'load-test-token';
  const time = { type: 'depart', at };
  return [
    ['place search', '/v1/places/search', { sessionId, q: q.slice(0, 4), sessionToken }],
    ['place search', '/v1/places/search', { sessionId, q, sessionToken }],
    ['road route', '/v1/routes', { sessionId, stops: [from, to], mode: 'car' }],
    ['public transport', '/v1/transit/plan', { sessionId, from, to, time }],
  ];
}
