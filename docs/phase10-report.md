# Phase 10 report: hardening and launch material

Date: 2026-12-20. Decisions: [ADR-014](adr/ADR-014-launch-hardening.md).

**The product is built, but not launched and not proven on real rides.** Everything measured here was measured on one Windows computer, with our own engines, simulated visitors and a simulated phone.

| Part of the brief | State |
|---|---|
| Security review | Done by the author, 7 faults fixed ([review](security/review.md)). **No outside review** |
| Load test | Done on this computer. k6 script written, **never run** |
| Outage test | Done: 20 of 20 checks |
| Accessibility audit | Done with tools and keyboard ([audit](a11y-audit.md)). **No screen reader, no disabled testers** |
| Legal review | Questions and drafts prepared ([notes](legal/README.md)). **No lawyer has read them** |
| Search engines | City pages, 8 Hyderabad metro trips, sitemap; open only in production |
| Analytics | Counts only, nothing about a person. Demo and Live apart |
| Docs, support, region playbook, demo script | [Runbook and support](operations/runbook.md), [playbook](operations/region-playbook.md), [launch checklist](operations/launch-checklist.md), [demo script](demo-script.md) |
| Deployment | Files written. **Image never built, no server exists** |

## Measured

| What | Result | Target |
|---|---|---|
| Public transport answer, 95 of 100 within | 181 to 208 ms | 800 ms |
| Road route, 95 of 100 within | 103 to 145 ms | 800 ms |
| Place search, 95 of 100 within | 28 to 37 ms | none set |
| First load, home | 784 ms | 2.5 s |
| First load, route page | 764 ms | 2.5 s |

- Answers: 8 visitors without pauses for 20 s, two runs, no failures.
- First load: median of 5 visits, simulated Pixel 7 on simulated 4G with a four times slower processor. Not a real phone.
- Outages: each engine was frozen and stopped in turn. The site said "not available" within 10 s when frozen and at once when stopped. All came back by themselves within 73 s.

## Final check on the finished build

All on 2026-12-21, on the build that is committed.

| Check | Result |
|---|---|
| Browser tests: 8 setups (Live and Demo, phone and desktop, light and dark) and the admin console | 881 passed, 308 skipped (they belong to the other mode or are screenshot runs) in the full run. 32 did not pass there; run again on their own, all 32 passed after one test got a longer time limit for opening every page |
| API | 190 passed, 1 skipped |
| Other packages | all passed |
| Lint, types, formatting | clean |

**The full browser run was not clean.** This computer slept twice during it (09:58 to 12:21, and the night before) and had about 1 GB of memory free. Most of the 32 failures were tests that ran out of time, and the Live API crashed and restarted once (below). The API tests also time out on this computer when all 15 files start at once; two at a time, they pass. A run on a quiet machine, ideally CI, should be the proof before launch.

## Found by the final runs, and fixed

| Fault | Who would notice |
|---|---|
| Text typed while a page was still starting up was lost. A city or travel mode chosen then was ignored | Anyone on a slow phone or network |
| Removing one letter from a chosen place emptied the whole box | Anyone correcting a place |
| A chosen place that arrived late undid what was typed after it | Anyone on a slow network |
| The first place search after a long rest failed ("Search isn't working") | The first visitor of the day |
| The trip kits and the partner API page scrolled sideways at twice the text size | People with large text on a phone |
| The header that keeps browsers on https was missing on a production server, because it was fixed when building | Nobody visibly; weaker security |

Each has a test now.

## Known fault

Node 24.15.0 on this computer sometimes ends under heavy load (code `0xC0000409`). It failed 4 of 23 checks in the first outage run; the second run had none. During the browser runs of 2026-12-20 it ended twice more, each time failing the 3 tests that were running. The API restarts by itself within seconds. A test program without our code ended the same way. Another Node version is the next thing to try.

## Still short of the brief

- **Phase 5, field marks:** not measured. Guidance was tested with simulated GPS only.
- **Phase 7, acceptance:** not met. Hyderabad first and last trains 22 of 24, Namo Bharat ride times 9 of 21, no railway timetable.
- **Phase 3, road times:** missed some marks against the comparison engines. Accepted by the owner as recorded; times are labelled "Estimated".
- **Timetables:** only Hyderabad Metro, Delhi buses and part of Namo Bharat. Delhi Metro is off, because its file ended on 2025-12-31.
- **No partner:** Live shows no cab prices, seats or tickets from a provider.
- **Not built:** picture comparison tests, admin roles, container scan.
