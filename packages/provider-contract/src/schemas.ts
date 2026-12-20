import { z } from 'zod';

/**
 * The ScarRide Partner API, version 1 (docs/partners/api-reference.md). A partner offers these
 * answers; ScarRide asks. Every class has the same base: `GET /v1/info`, a key in the
 * `X-Api-Key` header, and errors as `{ code, message }`.
 *
 * Unknown fields in answers are allowed, so that partners can add to them.
 */
export const PARTNER_CLASSES = ['cab', 'ticketing', 'rail'] as const;
export type PartnerClass = (typeof PARTNER_CLASSES)[number];

const When = z.iso.datetime({ offset: true });
const Id = z.string().min(1).max(200);
const Rupees = z.number().nonnegative().max(1_000_000);
/** [longitude, latitude], WGS 84. */
export const PointSchema = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);

export const InfoSchema = z.object({
  name: z.string().min(1),
  class: z.enum(PARTNER_CLASSES),
  version: z.literal('1'),
  environment: z.enum(['sandbox', 'production']),
  /** Where our engineers reach yours. */
  support: z.string().min(3),
  /** Longest time the answer to a search may be shown. */
  cacheSeconds: z.number().int().min(0).max(600),
});
export type PartnerInfo = z.infer<typeof InfoSchema>;

export const ErrorSchema = z.object({ code: z.string().min(1), message: z.string().min(1) });

// --- Cabs, autos and bikes ---------------------------------------------------

export const CabQuoteRequestSchema = z.object({
  from: PointSchema,
  to: PointSchema,
  at: When,
  distanceM: z.number().int().nonnegative(),
  durationSec: z.number().int().nonnegative(),
});
export type CabQuoteRequest = z.infer<typeof CabQuoteRequestSchema>;

export const CabQuoteSchema = z.object({
  id: Id,
  /** Stable name of the product: "mini", "auto". */
  service: Id,
  name: z.string().min(1).max(60),
  kind: z.enum(['auto', 'taxi', 'cab', 'bike']),
  fare: z.object({ low: Rupees, high: Rupees, currency: z.literal('INR') }),
  /** Null when you don't know. Never a guess. */
  pickupMin: z.number().int().min(0).max(180).nullable(),
  availability: z.enum(['good', 'moderate', 'low']).nullable(),
  /** Times the normal fare, already in `fare`. */
  surge: z.number().min(1).max(5).optional(),
  expiresAt: When,
});
export const CabQuotesSchema = z.object({ quotes: z.array(CabQuoteSchema).max(20) });

// --- Bookings and tickets ----------------------------------------------------

export const OrderSchema = z.object({
  id: Id,
  status: z.enum(['active', 'cancelled', 'complete', 'failed']),
  total: z.object({ amount: Rupees, currency: z.literal('INR') }),
  /** What cancelling costs now; null when it can't be cancelled any more. */
  cancelFee: z.object({ amount: Rupees, currency: z.literal('INR') }).nullable(),
  /** What the gate or the driver needs. */
  code: z.string().min(1).max(4000).optional(),
  validTo: When.optional(),
});
export type PartnerOrder = z.infer<typeof OrderSchema>;

export const TicketRequestSchema = z.object({
  from: PointSchema,
  to: PointSchema,
  at: When,
  count: z.number().int().min(1).max(6),
});
export const TicketOfferSchema = z.object({
  id: Id,
  title: z.string().min(1).max(80),
  price: z.object({ amount: Rupees, currency: z.literal('INR') }),
  count: z.number().int().min(1).max(6),
  expiresAt: When,
});
export const TicketOffersSchema = z.object({ offers: z.array(TicketOfferSchema).max(20) });

// --- Trains ------------------------------------------------------------------

const Call = z.object({
  code: Id,
  name: z.string().min(1),
  at: When,
  platform: z.string().min(1).max(10).nullable(),
});
export const StationsSchema = z.object({
  stations: z.array(z.object({ code: Id, name: z.string().min(1) })).min(2),
});
export const TrainSchema = z.object({
  number: Id,
  name: z.string().min(1),
  from: Call,
  to: Call,
  classes: z
    .array(
      z.object({
        code: Id,
        fare: Rupees.nullable(),
        /** Null when not known, as for unreserved coaches. */
        seats: z.number().int().min(0).nullable(),
        /** People on the waiting list; only when `seats` is 0. */
        waiting: z.number().int().min(1).optional(),
      }),
    )
    .min(1),
});
export const TrainsSchema = z.object({ asOf: When, trains: z.array(TrainSchema).max(200) });
