// The same visitors for k6 (https://k6.io), to run against staging from another machine:
//   k6 run -e URL=https://api.staging.example infra/load/k6.js
// Not run yet: k6 isn't installed here. The numbers in docs come from load.mjs.
import { check, sleep } from 'k6';
import http from 'k6/http';
import { requestsFor, TRIPS } from './trips.mjs';

export const options = {
  stages: [
    { duration: '1m', target: 20 },
    { duration: '3m', target: 20 },
    { duration: '1m', target: 60 },
    { duration: '1m', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:road route}': ['p(95)<800'],
    'http_req_duration{kind:public transport}': ['p(95)<800'],
    'http_req_duration{kind:place search}': ['p(95)<400'],
  },
};
const base = __ENV.URL || 'http://localhost:4100';
const post = (kind, path, body) =>
  http.post(base + path, JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
    tags: { kind },
  });

export default function visit() {
  const trip = TRIPS[Math.floor(Math.random() * TRIPS.length)];
  const s = post('map session', '/v1/map/session', { region: trip.region });
  if (!check(s, { 'map session': (r) => r.status === 200 })) return;
  const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  for (const [kind, path, body] of requestsFor(
    trip,
    s.json('sessionId'),
    `${day}T10:00:00+05:30`,
  )) {
    check(post(kind, path, body), { [kind]: (r) => r.status === 200 });
    sleep(1 + Math.random() * 3);
  }
}
