# Security review

Date: 2026-12-20. Done by the same author as the code, from the source and with tests. **An outside review is still needed before launch.** The list follows the chapters of OWASP ASVS 5.0 in our own words; it is not a certificate.

## Found and fixed in this review

| Problem | Effect | Now |
|---|---|---|
| Behind a proxy, every `X-Forwarded-For` was believed | Anyone could dodge all request limits by inventing addresses | `TRUST_PROXY` is the number of own proxies; only the address they add counts |
| Wrong admin tokens could be tried without limit | Guessing | 10 wrong tries per minute and address, then 429 |
| Request limits remembered every address for ever | Memory could be filled from outside | At most 10,000 addresses, old ones go first |
| No content security policy on pages | A planted script could run | New nonce for every page; only our scripts run |
| Some requests had no limit (alerts, demo reset) | Overload | 240 requests other than reads per minute and address |
| A public server started with test settings | Short admin token, open CORS, lost audit log | It refuses to start |
| An engine that stopped in the middle of an answer gave a 500 | Unclear message | "Not available right now", like any other outage |

## Checklist

| Area | State | Where |
|---|---|---|
| Input | Every body is checked against a schema. 18 routes get four kinds of nonsense in a test: always 4xx. Bodies up to 128 KB | `hardening.test.ts` |
| Output | React escapes text. No `dangerouslySetInnerHTML`. Guides are our own files, turned into elements, not HTML | `Markdown.tsx` |
| Browser | CSP, no framing, nosniff, referrer policy, permissions only for place and microphone, HSTS on public servers (checked with a production start on this computer) | `proxy.ts`, `next.config.ts` |
| Calls to other servers | Addresses come from settings, never from a visitor. The public conformance check calls only our sandbox | ADR-013 §2 |
| Files | Only map file types under `packs/`. Attempts to leave the folder are refused in a test | `bootstrap.ts` |
| Sign-in | **Not ready.** Only a test sign-in, which staging and production refuse. There are no accounts | owner: identity provider |
| Roles | One admin token. Organizations have one key each, stored as a hash, limited tries | `admin.ts`, `org.service.ts` |
| Audit | Flags, demo switch, hazards, organizations, map profiles. Chained, shown in the console. The map profile list is separate and in memory | ADR-013 §6 |
| Secrets | Only in environment variables. Git history searched for key patterns: none | `.env.example` |
| Personal data | None stored on the server. Places are sent to plan and not kept or logged. Answers may not be cached | Privacy page |
| Packages | 536 packages checked against the npm advisory list: none high or critical, on 2026-12-20. Runs in CI | `infra/audit.mjs` |
| Containers | Runs as an ordinary user, read-only, no extra rights. **The image was never built and not scanned** | `infra/deploy/` |
| Https | By the proxy in front; not set up, there is no server yet | runbook |

## Known and accepted

- **Inline styles are allowed** in the policy. Line colours are style attributes and both maps add styles. Scripts are not affected.
- **The policy with the real Google map is not tested**, only with our stand-in. If Google needs more, the map fails over to the open one.
- **Limits are kept in each process.** Two API processes allow twice as much.
- **Engines have no password.** They must stay on a private network.

## Still needed

1. An outside review or penetration test.
2. An identity provider with two-factor sign-in for admins, and roles.
3. A scan of the built image.
4. A place outside the server for copies of the audit log.
