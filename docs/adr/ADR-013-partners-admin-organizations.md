# ADR-013: Partners, admin console, organizations and trip kits

- Status: Accepted. The owner approved Phases 5 to 10 on simulated data on 2026-12-19.
- Date: 2026-12-20

## Decisions

1. **One contract for all partners.** `packages/provider-contract` holds the schemas, the conformance checks and a command-line runner for cabs, tickets and trains. Our own sandbox (`/partner-sandbox`) passes the same checks that a partner must pass. It does not exist in production.
2. **The public page tests only our own sandbox.** A page that calls any address a visitor types would let them reach machines behind our firewall. Partners test their own service with the command-line runner.
3. **A sandbox can't feed Live mode.** The cab adapter reads `environment` from the partner and refuses a sandbox in Live and a production service in Demo.
4. **"Live" needs an agreement.** Traffic, cab prices, cabs nearby, tickets, trains, live delays and crowding can be switched to live only when `config/agreements.yaml` has a signed or open entry that covers the city and has not expired. When one expires, the switch is dropped at the next start, and the console says so.
5. **Admin changes are kept in files, not a database** (`SCARRIDE_STATE_DIR`): flags, the audit log, organizations and usage counts. One API process writes them. Without a folder they last until the restart, and the console warns about it.
6. **The audit log is a chain.** Each line holds the hash of the line before. A changed or missing line shows in the console. Someone who can write to the folder could rebuild the whole chain, so a copy elsewhere is still needed in production.
7. **The Demo switch only closes and opens a Demo server.** It can't turn a Live server into a Demo one: the mode is fixed when the server starts (ADR-004).
8. **Organizations hold no personal data.** Members keep the code, their hours and their home on the phone. The home is sent to plan a trip and not stored. The organization sees totals it entered itself. Its key is stored only as a hash, and wrong tries are limited.
9. **Trip kits state only what an official page says,** with the link and the date read. What we could not confirm is listed as such.
10. **Usage counts** are per day, request type and city. The report for partners leaves out groups under 10.
11. **Money (R20).** ScarRide earns nothing today. Ranking takes time, cost, changes and walking, and has no field for a payment. Premium features are not built: they need accounts and payments, which are the owner's decision.

## Consequences

- Several API processes would need a shared store before organizations or flags can be changed at runtime.
- Admin access is still one token plus test sign-in. Real sign-in with roles needs an identity provider chosen by the owner.
