# ADR-010: Cab prices, comparison, tickets and open networks

- Status: Accepted
- Date: 2026-12-20

## Context

Phase 6 asks for cab prices, ticket buying and a link to open mobility networks such as ONDC. ScarRide has no agreement with any cab company, operator or network. Uber, Ola and Rapido publish no price interface we may use, and scraping them is ruled out by the brief.

## Decision

1. **Live shows only fares set by a transport authority**, worked out for the planned road route and labelled Estimated. `config/cab-fares.yaml` holds eight fares for Delhi, Mumbai, Hyderabad, Chennai and Bengaluru, each with its source and the date we checked it. They come from news reports and fare guides, not from gazette texts. The app says so.
2. **A price is a range.** Low: the meter for the planned distance, no waiting. High: 10 % more distance, 25 % of the ride standing still, plus the AC rate and tax where the order has them. These allowances are our assumptions. No one has compared them with real rides.
3. **A city without a known fare shows no price.** We found none for Noida, Ghaziabad, Gurugram, Faridabad and the other neighbours of Delhi.
4. **The fare is that of the city where the ride starts**, whichever city is chosen on the form. `config/areas/in-dl-ncr.limits.json` holds simplified OpenStreetMap limits (`infra/transit/build-city-limits.mjs`). If the ride ends in another city, the app warns that the driver may refuse or ask for more.
5. **No pick-up times, availability or driver numbers in Live.** They need a partner.
6. **Companies plug in through `CabProvider`** (geo-core). One that fails does not hide the others. The Demo Cab Network is one such provider: four invented companies, with busy fares capped at 2 times, the limit in the 2025 aggregator guidelines, and none where the order forbids them.
7. **"Compare all" ranks every way to go** by money plus time, as before. A range counts as its middle. Anything without a known price is listed but never ranked; an own car has none until the rider enters a running cost. An auto to or from a stop assumes 5 minutes of waiting and 15 km/h. Payments have no input into ranking.
8. **Open networks use the Beckn protocol.** `packages/open-mobility` has a buyer app with signed requests and checked answers, and a mock network with a gateway and sellers. Demo mode buys its tickets through the same client a real network would use.
9. **We do not claim ONDC support.** ONDC says metro tickets are live on its network in several cities, but ScarRide is not registered there and has met only its own mock network. Joining needs a registration by the owner.
10. **A demo ticket can't pass for a real one.** "DEMO TICKET, NOT VALID FOR TRAVEL" is on its face and inside its QR code; sellers are called "Demo …"; payment is a test payment; no name, phone number or card is asked for. Tickets are kept on the phone. The server holds an order in memory for a few hours.
11. **The QR maker is our own** (`qr.ts`), to avoid a new dependency for one screen.
12. **"Open in Uber" appears only with the owner's Uber client id** (`UBER_CLIENT_ID`), because every documented link carries one. It is never shown for places found through Google.

## Consequences

- Fares change by order. `checkedOn` is shown to riders, and someone has to check the list again about every three months.
- The mock network proves our own client and nothing about a real seller. A partner's sandbox comes in Phase 9.
