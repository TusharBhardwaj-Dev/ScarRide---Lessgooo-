# Phase 5 report: metro guidance and live tracking

Date: 2026-12-20. Brief: "First-timer mode (R1), animated preview, GPS tracking, interchange prompts, offline cache (R9), accessibility routing (R14), voice (R15). *Accept:* field-tested on real metro trips with an interchange."

**Short version:** everything in the phase is built for Hyderabad Metro. Live guidance passes its simulated test. **It has never been used on a real train, so the brief's acceptance (a field test) is not met.** The owner decided on 2026-12-19 to go on without a rider. Guidance is shown to riders as a trial and says it was tested with simulated positions only.

## What was built

| Feature | What works | Where |
|---|---|---|
| First-timer guide (R1) | Plain steps with entrance, platform, direction, changes, exit, tickets, missed-stop help | Hyderabad Metro |
| Animated preview | Plays a trip on the map and never claims a position | All public transport trips |
| Live guidance | Next action, last stop, "Get off at the next stop", changes, missed stop, wrong way, correction buttons | Hyderabad Metro (trial); Demo mode with a simulated rider |
| Offline (R9) | Saved trips with steps, map and next trains | Hyderabad; other cities save the trip only |
| Lifts (R14) | "I need a lift" picks lift entrances and avoids mapped steps | Hyderabad |
| Voice (R15) | Steps and prompts in English and Hindi, voice search | Where the phone has a voice |

Positions stay on the phone. Nothing is sent, and only the number of the current train is kept, so a reloaded page can go on.

## Simulated test

One run on the reserved seeds 10001 to 10100, with the code of commit `feat: work out where a metro rider is from GPS and the timetable`. The marks were fixed on 2026-12-19, before the tracker was written ([simulated-test.md](field-test/simulated-test.md)). Raw result: `bench/guidance/result.json`. 900 simulated rides per profile.

| Check | Mark | Good | In a train | Poor | Tunnel | Screen off |
|---|---|---|---|---|---|---|
| "Get off" in time | ≥ 99 % | **99.9** | **100** | 99.1 | 0 | 94.1 |
| False "get off" | ≤ 0.5 % (Poor < 2 %) | **0.3** | **0** | **1.3** | 0 | 0 |
| Boarding noticed within 60 s | ≥ 95 % | **100** | **100** | 73.8 | 4.8 | 90.0 |
| Last station right | ≥ 95 % | **100** | **100** | 96.8 | 20.6 | 100 |
| Change: line, direction, platform | 100 % | **100** | **100** | 100 | 71.0 | 100 |
| Missed stop noticed | ≥ 95 % | **99.7** | **100** | 85.3 | 0 | 88.7 |
| Wrong way noticed | ≥ 95 % | **100** | **100** | 76.0 | 0 | 91.5 |

"Good" and "In a train" pass every mark, and "Poor" passes its one mark. "Tunnel" and "Screen off" have no mark.

**What the weak columns mean for a rider**

- **No GPS for the whole ride (tunnel):** guidance never says when to get off. It says "check the signs" instead of guessing. Hyderabad appears to have no tunnels.
- **Screen off:** about 1 "get off" prompt in 17 comes late or not at all. The page asks riders to keep the screen on.
- **Poor GPS:** about 1 ride in 75 shows a wrong "get off" prompt, and 1 boarding in 4 is noticed late.

**Why this is not proof.** The GPS errors are assumptions, because I found no published measurements from inside a metro train. The simulator and the tracker were also written by the same hand, so they may share mistakes. Real trains could do worse than any column above.

## Not measured in the real world

| Mark in [plan-phase5.md](plan-phase5.md) section 6 | Result |
|---|---|
| All checks on recorded and live rides, with an interchange | **NOT MEASURED** |
| A first-time rider finishes the trip | **NOT MEASURED** |
| Battery use, real phone opened offline, TalkBack, Hindi voice on a phone | **NOT MEASURED** |

The recorder and the instructions ([outing-1.md](field-test/outing-1.md)) are ready. When someone can ride, recorded trips can be played through the same tracker.

## Known limits

- Full guidance covers Hyderabad Metro only. Delhi Metro has no current timetable file, and buses aren't covered.
- A website gets no position with the screen off or another app open.
- Hindi wording has no reviewer yet.
