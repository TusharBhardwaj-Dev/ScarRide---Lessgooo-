import { z } from 'zod';

/** Where a demo is in its script. Ignored in Live mode. */
export const Replay = z
  .strictObject({
    scenario: z.string().regex(/^[a-z-]{1,40}$/),
    minute: z.number().int().min(0).max(1440),
  })
  .optional();
