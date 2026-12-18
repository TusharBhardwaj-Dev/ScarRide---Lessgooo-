import { encodePolyline, type LngLat } from '@scarride/geo-core';

/** A minimal Valhalla /route response in the documented shape, for unit tests. */
export function encodeValhallaFixture(
  points: LngLat[],
  timeSec: number,
  lengthKm: number,
  hasToll = false,
) {
  return {
    trip: {
      legs: [
        {
          shape: encodePolyline(points, 6),
          maneuvers: [
            {
              instruction: 'Drive south.',
              length: lengthKm,
              time: timeSec,
              street_names: ['Test Road'],
              ...(hasToll ? { toll: true } : {}),
            },
            { instruction: 'You have arrived at your destination.', length: 0, time: 0 },
          ],
        },
      ],
      summary: { time: timeSec, length: lengthKm, has_toll: hasToll },
    },
  };
}
