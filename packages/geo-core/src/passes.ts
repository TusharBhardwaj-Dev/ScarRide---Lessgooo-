// ---------------------------------------------------------------------------
// Pass advice (R11): pay per trip, or buy a pass? Prices from config/passes.yaml.
// ---------------------------------------------------------------------------

export interface PassPrice {
  id: string;
  price: number;
  days: number;
}

export interface PassAdvice {
  id: string;
  /** Money for the passes that cover the period. */
  cost: number;
  /** How many have to be bought. */
  passes: number;
  /** Against paying for every trip; below 0 the pass costs more. */
  saves: number;
  /** Trips in one pass period from which the pass is cheaper. */
  fromTrips: number;
}

/**
 * `tripsPerWeek` at `fare` rupees each, over `weeks`. A pass longer than the period still has to be
 * bought whole.
 */
export function passAdvice(
  passes: readonly PassPrice[],
  use: { fare: number; tripsPerWeek: number; weeks?: number },
): { perTrip: number; advice: PassAdvice[] } {
  const weeks = use.weeks ?? 4;
  const perTrip = Math.round(use.fare * use.tripsPerWeek * weeks);
  const advice = passes.map((p) => {
    // A day pass is only bought on days with travel: two trips each, there and back.
    const days = p.days === 1 ? Math.min(7, Math.ceil(use.tripsPerWeek / 2)) * weeks : weeks * 7;
    const count = Math.max(1, Math.ceil(days / p.days));
    const cost = count * p.price;
    return {
      id: p.id,
      cost,
      passes: count,
      saves: perTrip - cost,
      fromTrips: use.fare > 0 ? Math.floor(p.price / use.fare) + 1 : Infinity,
    };
  });
  return { perTrip, advice: advice.sort((a, b) => b.saves - a.saves) };
}
