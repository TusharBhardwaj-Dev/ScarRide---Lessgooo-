# Phase 6 report: cabs, tickets and open mobility

Date: 2026-12-20. Brief: "every price carries a Live/Estimated/Demo chip; no fabricated counts in Live mode."

**Short version:** both acceptance points hold and are covered by automated tests. Live shows no real cab company's price and sells no real ticket, because both need a partner.

| Feature | Live | Demo |
|---|---|---|
| Auto and taxi fares | Range from the fare the authority set, "Estimated": Delhi, Mumbai, Hyderabad, Chennai, Bengaluru. Elsewhere: "no fare known" | Four invented companies, "Demo" |
| Pick-up time, availability | "Not available" | Simulated |
| Compare all ways | Car, cab, public transport, auto to the stop; unknown prices are never ranked | Same |
| Tickets | Where to buy from the operator | Full purchase on our own mock network; the ticket says it is not valid for travel |
| Open network (Beckn, ONDC) | Not connected | Our buyer app against our mock network |
| Open in Uber | Hidden until the owner sets an Uber client id | Hidden |

## What was checked

- API, config, geo-core and open-mobility tests pass.
- Browser tests (`e2e/cabs.spec.ts`) check in Live that every price is Estimated, that no Demo value appears, and that no driver availability is shown.

## Not verified in the real world

- **Fares:** no estimate has been compared with a real ride. They come from news reports and fare guides, not from the gazette.
- **ONDC:** never contacted. Our client has met only our own mock.
- **QR code:** not scanned with a real camera.

## Needed from the owner

Uber client id, ONDC registration, or an agreement with a cab or ticket partner, if any of these should go live.
