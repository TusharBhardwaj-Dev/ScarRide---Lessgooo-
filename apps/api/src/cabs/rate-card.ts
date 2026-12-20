import type { FareCard } from '@scarride/config';
import {
  fareRange,
  isNight,
  type CabProvider,
  type CabQuote,
  type CabTrip,
} from '@scarride/geo-core';

const METHOD = '/trust#cabs';
const BY_KIND = { auto: 'Auto, by the meter', taxi: 'Taxi, by the meter', cab: 'Cab' } as const;

/**
 * What an auto, taxi or cab should cost by the fares an authority has notified. It is our own
 * estimate, so it is never called a quote and can't be booked. Nobody shares pick-up times or
 * how many vehicles are near, so those are "not available" rather than a guess.
 */
export class RateCardProvider implements CabProvider {
  readonly id = 'notified-fares';
  constructor(private readonly cards: FareCard[]) {}

  async quotes(trip: CabTrip): Promise<CabQuote[]> {
    const at = Date.parse(trip.at);
    const asOf = new Date().toISOString();
    return this.cards.map((c) => {
      const { note, ...source } = c.source;
      return {
        id: `fare-${c.id}`,
        provider: { id: this.id, name: BY_KIND[c.vehicle] },
        kind: c.vehicle,
        fare: {
          value: fareRange(c, { ...trip, at }),
          provenance: 'estimated',
          source: `${c.authority}, in force from ${c.effective}`,
          asOf,
          method: METHOD,
        },
        pickupMin: { value: null, provenance: 'unavailable', source: '', asOf },
        availability: { value: null, provenance: 'unavailable', source: '', asOf },
        ...(isNight(c, at) ? { night: true as const } : {}),
        basis: {
          authority: c.authority,
          effective: c.effective,
          ...source,
          ...(note ? { note } : {}),
        },
      };
    });
  }
}
