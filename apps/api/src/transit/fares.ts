import type { FareTable } from '@scarride/config';
import type { Sourced } from '@scarride/geo-core';
import type { EngineLeg } from './compose.js';

/**
 * Fares from the operators' own station-to-station tables.
 *
 * One ticket runs from the first station of a chain of rides to the last, as long as the
 * rider changes inside the same station or over a walkway the table lists. An unknown pair is
 * "not available": adding up two shorter tickets would show a price nobody pays.
 */
export class FareBook {
  private readonly byFeed: Map<string, { table: FareTable; index: Map<string, number> }>;

  constructor(tables: FareTable[]) {
    this.byFeed = new Map(
      tables.map((t) => [t.feed, { table: t, index: new Map(t.stations.map((n, i) => [n, i])) }]),
    );
  }

  /** Rupees, or null when the table has no fare for the pair. */
  lookup(feed: string, from: string, to: string): number | null {
    const book = this.byFeed.get(feed);
    const a = book?.index.get(from);
    const b = book?.index.get(to);
    if (!book || a === undefined || b === undefined || a === b) return null;
    return book.table.rows[Math.min(a, b)]?.[Math.abs(a - b) - 1] ?? null;
  }

  /** The fare on the first ride of each ticket; 'included' on its later rides. */
  tickets(rides: EngineLeg[], asOf: string): Map<EngineLeg, Sourced<number> | 'included'> {
    const out = new Map<EngineLeg, Sourced<number> | 'included'>();
    for (let i = 0; i < rides.length;) {
      const first = rides[i];
      const feed = first?.route?.gtfsId.split(':')[0] ?? '';
      const book = this.byFeed.get(feed);
      if (!first || !book) {
        i++;
        continue;
      }
      let last = first;
      let j = i + 1;
      for (; j < rides.length; j++) {
        const next = rides[j];
        if (!next || next.route?.gtfsId.split(':')[0] !== feed) break;
        if (!this.sameTicket(book.table, last.to.name, next.from.name)) break;
        out.set(next, 'included');
        last = next;
      }
      const value = this.lookup(feed, first.from.name, last.to.name);
      out.set(
        first,
        value === null
          ? {
              value: null,
              provenance: 'unavailable',
              source: 'The operator publishes no reliable fare for this trip',
              asOf,
            }
          : {
              value,
              provenance: 'official',
              source: book.table.source,
              asOf: book.table.checkedOn,
            },
      );
      i = j;
    }
    return out;
  }

  private sameTicket(t: FareTable, arrive: string, leave: string): boolean {
    return (
      arrive === leave ||
      t.interchanges.some(
        ([a, b]) => (a === arrive && b === leave) || (b === arrive && a === leave),
      )
    );
  }
}
