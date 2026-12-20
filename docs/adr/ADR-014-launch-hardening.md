# ADR-014: Hardening and launch

- Status: Accepted. The owner approved Phases 5 to 10 on simulated data on 2026-12-19.
- Date: 2026-12-20

## Decisions

1. **Scripts run only with a nonce** that is new for every page (`apps/web/src/proxy.ts`). Every page is therefore made when it is asked for, as it already was. Inline styles stay allowed.
2. **Public servers refuse unsafe settings** (short admin token, open CORS, no state folder, no https addresses) instead of warning about them.
3. **Monitoring holds no personal data.** Counts per day, request and city; browser errors as two words from fixed lists. No analytics service and no consent banner, because nothing is traced to a person. Demo and Live count separately, each on its own server.
4. **Only production is open to search engines.** Demo and test servers say "noindex", so simulated prices never turn up in a search. City pages and eight Hyderabad metro trips are made on the server. Delhi trips get no pages yet, because their ride times missed the accuracy mark.
5. **The Node fault stays open.** Node 24.15.0 on Windows ends with `0xC0000409` under load, about once in 100 seconds at full load. A test program with none of our code ended the same way. Forcing IPv4, switching off address racing and replacing `fetch` with Node's older client did not cure it. Local runs restart by themselves and servers have a restart policy. The next step is another Node version, which is the owner's choice on this computer.
6. **Our own load tool** (`infra/load/load.mjs`) next to a k6 script, because k6 is not installed.
7. **The outage test touches only `scarride-` containers** and always starts them again.
8. **One container image for both servers,** since both read `config/` and `content/`. Packs are mounted, never built in, because of their licences. The image has not been built.

## Consequences

- Pages can't be kept by a shared cache. If that becomes too slow, city pages can move to hashes instead of nonces.
- A crash loses rider reports and request limits, which live in memory. Admin changes and counts survive.
