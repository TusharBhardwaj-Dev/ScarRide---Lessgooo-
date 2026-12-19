# ADR-008: Metro guidance and on-phone tracking

- Status: Accepted for the station guides, last-train rule and test recorder. **Open** for live tracking, which waits for the first outing
- Date: 2026-12-18

## Context

Phase 5 guides a first-time rider through a Hyderabad Metro trip, using GPS and without needing mobile data. The plan is in [plan-phase5.md](../plan-phase5.md). Three facts limit the design:

- Browsers give a page no position while the screen is off or another app is open.
- The operator's file lists entrances and platforms, but not whether a lift reaches the platform, which level to change on, or what the signs say.
- A rider's movements are personal data.

## Decision

1. **Station guides come only from the operator's file.** `infra/transit/stations.mjs` builds `stations.yaml` in the region pack for feeds with `stationGuides: true`. The schema requires the source, attribution and feed date. An entrance name that cannot be read stops the build.
2. **Doubtful positions are marked, not repaired.**
   - *Shared position:* two different station arms have exactly the same coordinates. 18 positions are shared this way, which affects 98 of the 531 entrances, at 13 stations.
   - *Far from station:* more than 200 m from the station centre (17 entrances). Some may be real walkways.
   - `/metro` shows "position not certain" for both.
3. **Platforms are matched by exact stop id.** A trip shows a platform number only when the guide has that stop. It is never guessed. A terminal platform where trains only arrive is not listed as a boarding platform.
4. **Lifts are described as "lift at this entrance", never "step-free"**, until someone has checked the station. The page states this limit.
5. **Last trains follow the operator's published time.** The file has five Green Line trains that start after the published last train of 23:35 (with 1 minute of tolerance). They are left out of the trip planner. The rule is recorded in `transit.yaml` and shown on `/coverage`. If it stops matching any train, the build fails, so a corrected file is noticed.
6. **Tracking runs on the phone.** No position is sent to our server. The test recorder stores rides in the browser's own database, and only the tester can download a file.
7. **The recorder is kept out of the public app.** `/test-ride` exists only with `RIDE_RECORDER=1`. The app refuses to start with it on a production or staging deployment.
8. **Files are trimmed before they leave the phone:** nothing before the entrance tap or after the exit tap, or 200 m at an end without a tap (`trimRide`, with tests).
9. **The phone gets the test app by USB** port forwarding (option A). The page saves itself on the phone, so it opens without the computer.
10. **Trips leave early enough.** The engine lets a rider reach the station as the train departs. ScarRide now puts the ticket and in-station allowances before the first train, and asks the engine for extra options because some can then no longer be caught. The door-to-door total equals the time between leaving and arriving. Walking times are labelled Estimated; they were wrongly labelled Scheduled.
11. **Walks end at a real entrance.** Valhalla picks the entrance with the shortest walk, leaving out doubtful positions (decision 2). If it does not answer, or the rider starts at the station itself, the guide names no entrance.
12. **Steps come from one function** (`guideSteps` in geo-core), so that the preview, the offline copy and live guidance will all show the same trip. It gives no guide unless every ride is a metro ride with a known platform.
13. **Turn-back help is looked up, not written.** After a missed stop or a train the wrong way, the guide names the next station and the platform back, from the line order and platform list in `stations.yaml`. If either is missing, it says nothing.
14. **Ticket and station rules are typed in from the operator's page** (`packs/<region>/tickets/<feed>.yaml`), with its link and the date checked. Hyderabad's come from L&T's FAQ and need checking again once HMRL publishes its own.
15. **Drawings show only facts from the files:** the arm letter, stairs, escalator or lift, the platform number and the stops in order. They never show which way to walk.
16. **The trip preview never claims a position.** "Play trip" moves a marker along the trip's own lines, part by part (`previewScenes` in geo-core). Its speed is for show, so it gives each part's timetable times and never a time for where the marker is. It says it is a preview. It can always be paused, and with reduced motion on it only steps from part to part. A missing line is not made up.
17. **Real public transport is drawn on the open map only.** If the map switches to Google, live results are dropped (ADR-002). The demo network is our own invention and may be drawn on either map. The preview's marker on Google's map has only been tested on our simulated one.

18. **Saved trips stay on the phone.** They are kept in the browser's own database (`sr-trips`) with their steps, fare and credits. There is no account and nothing about them is sent to the server. A real trip with a place found through Google can't be saved, because Google's content may not be kept (ADR-002).
19. **Next trains are found on the phone.** Saving a Hyderabad Metro trip also saves the operator's whole timetable (`timetable.json`, 125 KB). `nextTrips` in geo-core keeps the saved stations, lines and changes and looks up new trains. It allows the same time as the live planner to walk, buy a ticket and reach the platform. At a change it allows the trip's own walk plus 2 minutes. Where the trip lists no walk, as at Mahatma Gandhi Bus Station, it uses the 4-minute in-station allowance instead, because the live planner refuses shorter changes there. `bench/transit/check-offline.mjs` compares the two: on 297 live trips, 296 had the same trains and 1 left later for the same arrival (2026-12-19).
20. **A timetable is put on phones only where the licence allows it** (`offlineTimetable: true` in `feeds.yaml`). That is Hyderabad Metro today. Delhi's licence does not let us pass the data on by itself, so a Delhi trip is saved alone and the page says so. The build stops if a file has special service days, which phones could not know about.
21. **An old timetable is never silent.** It is checked each time Saved trips opens with a connection, and replaced if the operator's file changed. After 30 days without a check the page warns next to the trains. After the file's last date it shows no trains.
22. **The pages are saved with the trip.** `/trips`, `/metro` and the files they need are stored when a trip is saved, so they open without a connection even if they were never visited. They are saved again when the language changes or Saved trips is opened.

## Decided after the first outing

How position, speed and timetable are combined to tell walking, waiting, riding and changing apart, and when a position becomes **Estimated**. The marks for going ahead were fixed first, in [outing-1.md](../field-test/outing-1.md).

## Consequences

- The operator prohibits photos and videos in stations and trains, so station photos are not an option without its permission.
- Full guidance covers Hyderabad Metro only. Delhi's licence does not allow passing the data on by itself, and Delhi Metro's timetable has expired.
- Prompts with the phone locked in a pocket are impossible in a website. They would need a native app.
- Opening offline was tested with a desktop browser set to phone size. A real phone is tested in part 1 of the outing guide.
