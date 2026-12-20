# ADR-008: Metro guidance and on-phone tracking

- Status: Accepted. Live tracking was decided on simulated data only (decisions 34 to 38), not after an outing as first planned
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
23. **"I need a lift" is a choice for the whole trip.** ScarRide then starts and ends the metro part at entrances where the operator's file lists a lift, and asks Valhalla for a wheelchair route, which avoids steps that are on the map and allows a slower pace. If there is no such route it gives the ordinary one and says that it has steps. On about 168 walks, the lift entrance added 27 seconds in the middle case and 157 at most (2026-12-19).
24. **Doubtful lifts are named, never picked.** A lift whose position is doubtful (decision 2) is not used for the walk. If a station has no certain one, as at Chaitanyapuri, or the trip starts at the station itself, the guide names every lift listed there and says which positions are not certain.
25. **The limits of the lift data are shown with the trip.** The file does not say whether a lift works, whether it reaches the platform, or where the lifts between platforms are. The trip says so, and that waiting for a lift is not in the time. Where a city has no lift data, the choice still avoids mapped steps and the results say that lifts are unknown.
26. **Only voices on the phone read the steps aloud.** Browsers may also offer voices that send the text to a server, and the text here is a person's trip. An Indian voice is used first. If the phone has none for the language, the page says so and the text stays.
27. **Voice search asks before sound can leave the phone.** Recognition on the phone is used where the browser confirms it can do it. Otherwise the page explains that the browser may send the recording to its maker, and asks; the answer is kept until the browser is closed. ScarRide only gets the text, and the rider still picks the place.
28. **Only Chrome and Edge are asked whether they recognise speech on the phone.** The question (`SpeechRecognition.available`) crashes the page in plain Chromium 160. Other browsers are treated as sending the sound away. A browser that stays silent for 15 seconds is stopped.
29. **Voice search listens for Indian English in both languages.** Photon, our place search, has no Hindi names, so a place written in Hindi script finds nothing. The page says to use English letters. Hindi names need a search index built with them, which is not planned yet.
30. **Every page must work at twice the text size** on a phone, without sideways scrolling or cut-off steps. A browser test checks this.
31. **The demo ride is a script, not a tracker.** `demoRide` in geo-core puts a made-up rider on the made-up Demo network and says what guidance would say: to plan, after a missed stop, with a lost signal, and on a wrong train. It knows where the rider is because it put them there. It shows the wording and the screen, and proves nothing about following a real phone. Live guidance (slice 7) may reuse the prompts, but how it finds the rider is still decided after the first outing.
32. **A demo ride can't be made from a real trip.** It needs the whole line (`demoLine`), which only the Demo network sends, and times labelled Demo. Live never shows the button. The player carries the Demo label, and says "Demo ride" first when it speaks.
33. **Demo metro lines go on for two stations past both ends of a ride,** so that a stop can be missed, and lines that cross share one station, "Demo Junction". A change there now takes at least 2 minutes. Trains the other way are as made up as the line.

## Live tracking (2026-12-20, without an outing)

The plan was to decide this after a recorded ride. The owner chose on 2026-12-19 to go on without a rider, so it rests on simulated GPS ([simulated-test.md](../field-test/simulated-test.md)). The first real recording may overturn any of it.

34. **A particle filter finds the rider.** `RideTracker` in geo-core keeps 800 guesses of where the rider may be: walking, waiting, on a train of the plan, past the stop, or on a train the other way. Each guess moves by the timetable and is weighed against the phone's positions. Simpler rules (nearest station, distance along the line) fail when the error drifts, as it does under station roofs.
35. **It speaks only when the guesses agree.** Otherwise the prompt is "check the signs". A wrong "get off" is worse than none, so the tracker leans that way.
36. **GPS error is modelled as a slow drift,** not fresh noise each second, for walkers and trains alike. Sizes and drift speed are assumptions.
37. **The rider can correct it** ("I'm at the station", "I'm on the train", "I got off"). The correction wins over the positions.
38. **Guidance is a trial.** It starts only when the rider asks, explains why it needs the location, says it was tested with simulated positions only, and works only for trips where every ride is a metro ride with known track geometry. Demo mode feeds the same tracker with a made-up rider.

## Consequences

- The operator prohibits photos and videos in stations and trains, so station photos are not an option without its permission.
- Full guidance covers Hyderabad Metro only. Delhi's licence does not allow passing the data on by itself, and Delhi Metro's timetable has expired.
- Prompts with the phone locked in a pocket are impossible in a website. They would need a native app.
- Reading aloud was tried with a real voice on a Windows computer (Indian English), and in tests with made-up voices. Hindi speech, voice search with a real microphone, and a real screen reader such as TalkBack have not been tried.
- Opening offline was tested with a desktop browser set to phone size. A real phone is tested in part 1 of the outing guide.
