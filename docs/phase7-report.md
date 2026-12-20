# Phase 7 report: trains, reminders, park and ride, passes

Date: 2026-12-20. Brief: "Local and long-distance trains, buses, 'where to buy' flows, leave-by assistant (R4), park-and-ride (R12), pass advice (R11). *Accept:* verified against official timetables."

**Short version:** everything except real train times is built. **The acceptance is not met.**

- **Trains:** nothing to verify. No Indian Railways timetable may be used yet, so Live says so and links to the railways' enquiry site.
- **Metro and bus:** Phase 7 added no new timetables, so the Phase 4 results still stand ([phase4-report.md](phase4-report.md)). Hyderabad's first and last trains matched in 22 of 24 cases (mark: 95 %), and Namo Bharat's ride times in 9 of 21. Delhi buses had no published figures to compare with.

| Feature | Live | Demo |
|---|---|---|
| Railway stations | Nearest stations with codes, from OpenStreetMap, in all 16 cities | Same |
| Long-distance train times, platforms, fares, seats | **Not available** | Invented trains, labelled Demo |
| Local trains (MMTS, suburban) | **Not available**: no official timetable file found | Invented local line on trips over 8 km |
| Where to buy | Counter, machine, RailOne, irctc.co.in. The old UTS app closed on 1 March 2026 | Same |
| Leave-by reminder | Calendar file, or a notice while ScarRide is open, with the trip checked again | Same, marked Demo |
| Park and ride | Drive, 6 minutes to park, then public transport. Hyderabad and Delhi's area | One invented car park |
| Pass advice | Delhi (DTC) and Hyderabad pass prices with your own usual fare | Same |

## Two older faults found and fixed

1. A place typed before the map had answered was told "Search isn't working right now".
2. On a phone, the search could say "Searching…" until the map was scrolled into view.

Both now have a test that recreates them.

## Not verified in the real world

- Whether a car park is open, has room, or allows commuters. The app says it can't know.
- The 6 minutes for parking and walking is an assumption.
- Hyderabad's pass prices come from a news report, not from the operator.
- No reminder has been tried on a real phone.

## Needed from the owner

- A licensed railway timetable, or written permission from Indian Railways.
- A yes or no on storing trips on a server, if reminders should work with ScarRide closed.
