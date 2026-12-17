import { z } from 'zod';

export const ContactSchema = z.object({
  phone: z.object({
    display: z.string().min(1),
    /** E.164, used for tel: links */
    e164: z.string().regex(/^\+[1-9]\d{7,14}$/),
  }),
  email: z.email(),
  links: z.object({
    privacy: z.string().startsWith('/'),
    terms: z.string().startsWith('/'),
    help: z.string().startsWith('/'),
    limits: z.string().startsWith('/'),
    attributions: z.string().startsWith('/'),
  }),
});
export type Contact = z.infer<typeof ContactSchema>;

export const LimitsContentSchema = z.object({
  lang: z.string().min(2),
  /** true while a native speaker has not reviewed the text */
  needsReview: z.boolean().default(false),
  title: z.string(),
  intro: z.string(),
  items: z.array(z.object({ id: z.string(), heading: z.string(), body: z.string() })).min(1),
  legend: z.object({
    title: z.string(),
    live: z.string(),
    estimated: z.string(),
    demo: z.string(),
    unavailable: z.string(),
  }),
});
export type LimitsContent = z.infer<typeof LimitsContentSchema>;
