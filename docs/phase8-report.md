# Phase 8 report: safety, alerts, community

Date: 2026-12-20. Brief, *Accept:* "replay-engine scenarios pass end to end."

**The acceptance is met, on simulated data.** Five scenarios (late line, stopped line, monsoon, match day, bus strike) run through the real API at every event. Delays, cancellations, crowds, alerts and re-planning follow the script, and each run repeats exactly. In the browser, the stopped-line scenario was also followed on screen, from the trip being replaced to the line coming back.

| Feature | Live | Demo |
|---|---|---|
| Alerts for a city or trip | Official notices and checked reports. **None entered yet** | From the scenario |
| Weather warnings | **Not connected**: no reuse terms found | Simulated |
| Keep away from flooded or closed roads | Yes, on the open map, once a notice or report exists | Same |
| Report a hazard | Yes, shown after a moderator approves it | Same |
| SOS: 112 and a message to trusted contacts | Yes | Same, with a note that the call is real |
| Share a trip as text, picture or expiring link | Yes | Same, marked DEMO |
| Meet halfway, 2 to 4 people | Hyderabad and the Delhi-area cities with timetables | Simulated network |
| Reliability score | **Hidden**: no rides given yet | Labelled sample |
| Crowding and live delays | **Not available** | Simulated |

## Checks

- Core: 76 tests passed. API: 18 new tests passed. Config: 25 passed.
- Browser: the new tests passed on three setups (16 passed, 2 skipped because they are Demo only).

## Not verified in the real world

- SOS on a real phone: whether the message opens with all contacts filled in differs between phones.
- The CAP reader against a real feed. It was tested with messages we wrote ourselves.
- Helpline numbers come from an official page; nobody rang them.

## Not offered, on purpose

- "Safest" or "well-lit" routes: 0.64 % of streets have that information.
- Live position sharing: needs storage on a server (owner's decision).

## Needed from the owner

- Confirm reuse terms of a weather-warning feed (IMD or NDMA).
- Someone to moderate reports and enter official notices.
