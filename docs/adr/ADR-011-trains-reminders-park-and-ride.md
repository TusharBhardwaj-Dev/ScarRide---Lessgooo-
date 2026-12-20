# ADR-011: Trains, leave-by reminders, park and ride, passes

- Status: Accepted
- Date: 2026-12-20

## Context

Phase 7 asks for local and long-distance trains, ticket guidance, reminders to leave, park and ride, and pass advice, checked against official timetables.

## Decision

1. **No Indian Railways timetable in Live.** We found none we may use. Railway material may be copied only with permission asked by mail. The timetable on data.gov.in dates from about 2015, and its site refused our reader, so its licence is unchecked. NTES and IRCTC offer no public interface, and scraping is ruled out. The trains page says "not available" and links to the railways' own enquiry site. A licensed timetable plugs in through `RailProvider` (geo-core) and the `trains` flag.
2. **Stations come from OpenStreetMap** (`infra/osm/build-places.mjs`, `packs/<area>/osm-places.json`), with codes where mapped. Which one is nearest is worked out on the phone, so the rider's position is not sent.
3. **Demo trains are invented**: "Demo Central", "DEMO 1". Names and numbers can't be taken for real ones.
4. **Ticket guidance names RailOne, not UTS.** The UTS app closed on 1 March 2026 (newsonair.gov.in). We could not check RailOne's store link, so we name the publisher (CRIS) instead.
5. **Two kinds of reminder.** A calendar file works with ScarRide closed. A notice works only while ScarRide is open: in the last 90 minutes it plans the trip again every 5 minutes and says when the time moved by 2 minutes or more. Push to a closed app would mean keeping each rider's trips on a server, which needs the owner's decision (brief §13.6).
6. **Reminders stay on the phone** (IndexedDB `sr-reminders`) and are deleted once the trip should be over. Checking one again sends From, To and the time, as planning does.
7. **Park and ride** tries up to three mapped car parks near stations: drive, 6 minutes to park and walk (our assumption), then public transport. An unknown fee stays unknown, so that way is listed but not ranked. We never show free spaces. It is off with a Google map, because OpenStreetMap data may not be mixed with one.
8. **Pass advice uses the rider's own fare.** `config/passes.yaml` holds only passes anyone can buy, each with its source and date checked. Day passes are counted for days with travel, two trips a day. We can't read card balances and say so.

## Consequences

- The acceptance "verified against official timetables" is **not met**: trains have no timetable to check, and metro and bus keep their Phase 4 results, which fell short.
- Pass prices need checking again about every three months.
- Linking to railway sites may need written consent under their terms. This is for the legal review.
