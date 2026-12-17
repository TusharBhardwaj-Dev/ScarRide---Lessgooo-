# ADR-004: Live / Estimated / Demo provenance and Demo mode

- Status: Proposed (awaiting owner approval with Phase 0)
- Date: 2026-12-17

## Context

Principle 1 of the brief: never present invented data as real. Demo mode (brief §9) must show the full experience to companies before partnerships exist, without any risk of a simulated value being mistaken for a real one, in the UI, in screenshots or in analytics.

## Decision

### 1. Every displayed figure carries provenance

```ts
type Provenance = 'live' | 'official' | 'scheduled' | 'estimated' | 'demo' | 'unavailable';

interface Sourced<T> {
  value: T | null;          // null only when provenance is 'unavailable'
  provenance: Provenance;
  source: string;           // e.g. "DMRC fare table", "Google Routes", "cab-demo"
  asOf: string;             // ISO time the value was produced or last confirmed
  method?: string;          // link to Trust center entry for estimates/demo
}
```

- UI components for numbers (`<Figure>`, `<Price>`, `<Duration>`, `<CountBadge>`) accept **only** `Sourced<T>`. A lint rule bans rendering raw price/time/count props outside these components.
- Each component shows the chip (Live / Estimated / Demo; Scheduled and Official read as Live-equivalent "Official" or "Scheduled" text), the source and freshness ("Updated 2 min ago · Source: …"), and a link to Limits & Disclaimers for Estimated and Demo.
- Combining values (totals, rankings) uses the weakest provenance of the inputs.

### 2. Two switches, one rule

- **`APP_MODE`** (`live` | `demo`), environment variable, default `live`.
- **Capability flags** per region and capability: `live` | `demo` | `off`, in `config/flags.yaml`, overridable from the admin console (every change audit-logged).
- Rule: a `*-demo` adapter can only be selected when `APP_MODE=demo`. In `live` mode the flag resolver rejects `demo` and falls back to `off` → "Not available".
- **Production guard:** the API refuses to start with `APP_MODE=demo` unless `DEPLOY_ENV` is `demo` or `dev`. Demo runs on its own hostname (e.g. `demo.<domain>`) with its own database, never on the production host.

### 3. What Demo mode looks like

- Persistent top banner: "Demo mode: prices, availability, tickets and delays are simulated."
- Demo chip on every simulated value (enforced by `Sourced<T>`).
- Watermark "DEMO" on generated share images, PDFs and itineraries.
- Limits page item 9 highlighted.
- Presenter panel (demo + presenter role only): reset data, set time of day, trigger delay, switch language/theme, switch or kill a map profile.

### 4. Demo adapters

- Live in `packages/adapters/<name>-demo`, implement the same interface as the real adapter and pass the same conformance suite (`provider-contract`), so swapping to a partner is a config change.
- Seeded and deterministic (seed per scenario) so demo walkthroughs repeat exactly.
- Never use a real operator's logo or ticket design as if issued by that operator.

### 5. Demo tickets

- `tickets.is_demo = true`, enforced by a DB check constraint tied to the environment.
- Ticket face and QR payload both carry "DEMO TICKET, NOT VALID FOR TRAVEL"; QR payload is prefixed `SCARRIDE-DEMO:` and is not a format any operator gate reads.

### 6. Analytics

Demo traffic goes to a separate analytics project/stream; events carry `app_mode`. Dashboards for real usage filter on `app_mode = live`.

## Consequences

- Provenance becomes part of the type system, so most honesty bugs are compile-time errors.
- Slightly more verbose code for every figure; worth it.
- Demo and production are separate deployments, which costs a little more hosting but removes a whole class of leaks.

## Test obligations

- Unit: flag resolver never returns a demo adapter in `live`.
- E2E: in Demo mode, every visible price/time/count element has a chip; in Live mode, no element has a Demo chip.
- Startup test: API exits non-zero with `APP_MODE=demo` + `DEPLOY_ENV=production`.
