# ADR-012: Alerts, safety, replay, sharing and meeting points

- Status: Accepted. The owner approved Phases 5 to 10 on simulated data on 2026-12-19.
- Date: 2026-12-20

## Decisions

1. **Alerts have three sources.** Official notices typed in by a person with a link (`config/notices.yaml`), rider reports approved by a moderator, and an optional CAP 1.2 feed. The page always says which were looked at, so "no alerts" is not read as "all is well".
2. **The CAP feed is off.** IMD and NDMA publish such feeds, but we found no terms that allow reuse. Setting `CAP_FEED_URL` turns it on, once the owner has checked the terms.
3. **Rider reports hold no free text and nothing about the sender.** Kind, time, and place rounded to about 100 m. In memory only, gone after 6 hours, 5 reports per 10 minutes per address.
4. **Flooded and closed points are avoided on our own road engine only** (Valhalla `exclude_locations`). If there is no way around, the ordinary route is shown and the alert stays.
5. **The replay engine is a pure function of scenario and minute.** The browser keeps the position and sends it along. The server keeps nothing, so a demonstration repeats exactly. Live mode ignores the field, and `/v1/demo/scenarios` answers 404 there.
6. **SOS uses the rider's own phone.** `tel:112` and a prepared text message to contacts kept on the device. Numbers come from the National Commission for Women's page.
7. **No "lit" or "safest" route.** Only 7,311 of 1,148,119 streets (0.64 %) in our Delhi-area map extract carry lighting information. Using it doubled a 2.1 km walk to 4.1 km.
8. **A shared trip lives in the link, behind `#`,** so it never reaches a server. It shows where the trip should be by timetable, not where the person is, and stops 2 hours after the planned arrival. Anyone could edit such a link, so everything in it is checked before it is shown. Live position sharing needs server storage, which is the owner's decision (brief §13.6).
9. **The reliability score needs 30 rides** per line and time of day, given with consent. There are none, so Live shows nothing. Demo shows a labelled sample.
10. **Meeting points** rank by the longest trip, plus half the average, plus the dearest fare at ₹10 a minute.

## Consequences

- With one API process, reports disappear on restart. Several processes would need a shared store.
- Live mode shows no alerts until a moderator enters a notice, approves a report, or the feed is switched on.
