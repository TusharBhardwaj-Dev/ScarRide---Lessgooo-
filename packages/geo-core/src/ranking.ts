/**
 * Cost-versus-time ranking (R7, ADR-003 §3). No hidden weights: the user picks
 * what an hour of their time is worth, and optionally a running cost per km.
 *
 *   cost to you = money (tolls + running cost) + minutes × (value of an hour ÷ 60)
 *
 * An option whose money cost is unknown (e.g. a toll fee we have no official
 * source for) is never ranked as if it were free: it is listed, unranked.
 */
export interface RankInput {
  id: string;
  minutes: number;
  /** Rupees, or null when unknown. */
  money: number | null;
}

export interface Ranked {
  id: string;
  /** 1 = best for the chosen value of time; null when it cannot be ranked. */
  rank: number | null;
  /** Rupees, rounded; null when money is unknown. */
  costToYou: number | null;
  /** Versus the fastest option: extra minutes and rupees saved. */
  vsFastest?: { extraMinutes: number; saves: number; perMinute: number | null };
}

export interface RankOptions {
  /** Rupees per hour, 0 or more. */
  valueOfHour: number;
  /** Rupees per km, added to money when set. */
  runningCostPerKm?: number;
}

export function moneyFor(
  tolls: number | null,
  distanceM: number,
  runningCostPerKm?: number,
): number | null {
  if (tolls === null) return null;
  return tolls + (runningCostPerKm ? (distanceM / 1000) * runningCostPerKm : 0);
}

export function rankOptions(items: readonly RankInput[], opts: RankOptions): Ranked[] {
  if (opts.valueOfHour < 0 || !Number.isFinite(opts.valueOfHour))
    throw new RangeError('valueOfHour must be >= 0');
  const perMin = opts.valueOfHour / 60;
  const fastest = items.reduce<RankInput | undefined>(
    (f, i) => (!f || i.minutes < f.minutes ? i : f),
    undefined,
  );
  const known = items
    .filter((i) => i.money !== null)
    .map((i) => ({ id: i.id, cost: (i.money ?? 0) + i.minutes * perMin, minutes: i.minutes }))
    // Ties: the faster one wins, then input order.
    .sort((a, b) => a.cost - b.cost || a.minutes - b.minutes);
  const rankOf = new Map(known.map((k, i) => [k.id, i + 1]));
  return items.map((i) => {
    const out: Ranked = {
      id: i.id,
      rank: rankOf.get(i.id) ?? null,
      costToYou: i.money === null ? null : Math.round(i.money + i.minutes * perMin),
    };
    if (fastest && i.id !== fastest.id) {
      const extraMinutes = Math.round(i.minutes - fastest.minutes);
      const saves =
        i.money !== null && fastest.money !== null ? Math.round(fastest.money - i.money) : NaN;
      if (!Number.isNaN(saves)) {
        out.vsFastest = {
          extraMinutes,
          saves,
          perMinute: extraMinutes > 0 ? Math.round((saves / extraMinutes) * 10) / 10 : null,
        };
      }
    }
    return out;
  });
}

/** The value of an hour above which the faster option wins (break-even). Null if one dominates. */
export function breakEvenValueOfHour(
  fast: { minutes: number; money: number },
  slow: { minutes: number; money: number },
): number | null {
  const extra = slow.minutes - fast.minutes;
  const saves = fast.money - slow.money;
  if (extra <= 0 || saves <= 0) return null;
  return Math.round((saves / extra) * 60);
}
