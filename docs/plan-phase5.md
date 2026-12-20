# ScarRide - Lessgooo! — Phase 5 plan: metro guidance and live tracking

Date: 2026-12-18 · Status: **approved by the owner on 2026-12-18** (a rider is available; phone by USB cable, option A; test recordings handled as in section 5) · Brief: [BRIEF.md](BRIEF.md) §12

> **Phase 5, Metro guidance and live tracking.** First-timer mode (R1), animated preview, GPS tracking, interchange prompts, offline cache (R9), accessibility routing (R14), voice (R15). *Accept:* field-tested on real metro trips with an interchange.

**In short:** guide a first-time rider through a Hyderabad Metro trip, from the right entrance to the right exit, with prompts that follow their GPS and keep working without mobile data. Three things shape the plan:

1. **Someone must ride the metro in Hyderabad, on two outings.** Without that, the phase can be built but not accepted.
2. **The screen must stay on.** Browsers give a website no GPS while the screen is off or another app is open.
3. **Some station details are not published anywhere I found,** such as which level to change on. They are checked on a visit or left out.

## 1. What a rider gets

- **Step-by-step guide (R1).** Plain steps with the entrance, platform number, direction, number of stops, where to change and which exit to take. First-timer mode adds larger pictures, how to buy a ticket, and "What if I miss my stop?".
- **Play trip.** An animated preview of the trip on the map, marked as a preview.
- **Live guidance.** A banner with the next action, the current station, "Get off at the next stop", and help after a missed stop or a train the wrong way.
- **Works offline (R9).** The trip, the station guides and the Hyderabad Metro timetable are saved on the phone, so it can find the next train without a connection.
- **Lift entrances (R14).** A filter for entrances and exits with a lift, plus a check of the new screens with large text and a screen reader.
- **Voice (R15).** Spoken prompts in English and Hindi, and voice search where the phone supports it.

**Not in Phase 5:** live train positions and delays, buying tickets (Phase 6), bus and long-distance train guidance (Phase 7), sharing a live trip and SOS (Phase 8), and an app-store app.

## 2. What data exists (checked 2026-12-18)

| Needed for guidance | Hyderabad Metro | Delhi NCR |
|---|---|---|
| Entrances and exits | **Yes:** 531 in the operator's file, for all 57 stations, each marked stairs, escalator or lift | Delhi Metro gates are in the operator's file, but **Delhi Metro is off** because its timetable expired |
| Platform number by direction | **Yes,** for every station and direction. Nagole and Raidurg use two platforms, so there the number depends on the train | Not checked for Namo Bharat |
| Lift working or not | Not published on the pages I read | Not checked |
| Which level to change on, which signs to follow | **Not in the file** | Not checked |
| Station photos or layout maps | None found that we may use | Not checked |
| Tunnels, where GPS fails | None marked in OpenStreetMap | Yes, on part of the network |

**So full guidance covers Hyderabad Metro only.** Elsewhere, trips keep the plain steps they have now and say that station guides aren't available. Delhi Metro can be added when a current file is published.

**Weak spots in the Hyderabad file**
- 18 entrance positions, at 13 stations, are shared by two different station arms, so at least one of each is wrong.
- 17 entrances are more than 200 m from their station's centre. Some may be real walkways.
- The file says "Arm A". I have not confirmed that station signs use the same names.
- A lift is listed at every station, but the file does not say whether it reaches the platform. The app will say **"Lift at this entrance"**, never "step-free", until someone confirms it.

**The operator has just changed.** The Telangana government's HMRL [has taken over the metro from L&T](https://hmrl.co.in/a-historic-milestone-telangana-government-takes-full-control-of-hyderabad-metro-phase-i/) this month. Our fares come from L&T's website, which may move or close. I'll recheck fares and ticket rules when the work starts. HMRL's [open data licence](https://hmrl.co.in/open-data/) allows use, adaptation and copying with credit, which covers saving the timetable on phones. Delhi's licence does not let us pass the data on by itself, so only the rider's own trip would be saved there.

## 3. What phones allow

| Need | What is possible | What we do |
|---|---|---|
| GPS with the screen off | **No.** The [web standard](https://www.w3.org/TR/geolocation/) drops position updates unless the page is visible | Keep the screen on during a trip, and say so before starting. After a gap, find the rider again and say that prompts were missed |
| Keeping the screen on | [Supported](https://caniuse.com/wake-lock) on current Android and iPhone browsers; older iPhones had faults when the site was installed | Test on the real phones; if it fails, tell the rider to change the screen timeout |
| Vibration | Android yes, [iPhone no](https://caniuse.com/vibration) | Sound and a large banner as well, never vibration alone |
| Spoken prompts | Uses the phone's own voices; a Hindi voice may be missing | Check first; if there is none, show text and say why |
| Voice search | Some browsers [send the audio to a server](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) | Use on-phone recognition where offered; otherwise explain and ask before listening |

Prompts with the phone locked in a pocket would need an Android or iPhone app, which the brief leaves for later. This is the biggest limit of the phase, and the app will state it plainly.

## 4. How it is built

Small slices, each tested and shown on phone and desktop, in both themes, in Live and Demo.

> **Progress, 2026-12-20:** all slices are built. Slice 7 uses simulated GPS, because no rider is available (owner's decision, 2026-12-19). Results: [phase5-report.md](phase5-report.md). The marks in section 6 are **not measured**.
>
> **Earlier, 2026-12-19:** slices 2 to 6, 8 and 9 are built. Slice 1 has its recorder; the first outing has not happened yet. 
>
> **Owner's decision, 2026-12-19:** no rider is available, so work goes on without the outings. Slice 7 is built and tested with [simulated GPS](field-test/simulated-test.md). The marks in section 6 are unchanged and count as **not measured**. Phases 6 to 10 were approved in the same message.

1. **Phone check, then the first outing.** Confirm on a real phone that the app opens offline, keeps the screen on and receives GPS. A simple recorder then saves a few rides, so the tracking is built on real signals. *If GPS inside trains proves too weak, I stop and come back to you before building on it.*
2. **Station guides.** Build one guide per station from the operator's file, with automatic checks for the weak spots above. Anything learned on a visit is stored with its date and shown as "Checked on a visit".
3. **Last-train fix.** The file has Green Line trains, Monday to Saturday, up to 13 minutes after the operator's published last train of 23:35. Guidance must not send anyone to a train that may not run, so these are no longer offered until the operator confirms them.
4. **Trip steps and first-timer mode.** Includes clean drawings instead of photos, showing only what the data supports. Walking and in-station times start from the real entrance.
5. **Play trip preview.** Respects the phone's reduced-motion setting.
6. **Saved trips and offline timetable.** Shows size and date, can be deleted, and warns when the timetable is old.
7. **Live guidance.** Works out on the phone whether the rider is walking, waiting, riding or changing. When GPS is weak it falls back to the timetable and labels the position **Estimated**.
8. **Lift entrances and voice.**
9. **Demo ride.** A simulated rider on the made-up network, always labelled Demo. It can show a missed stop, a lost signal and a wrong train.
10. **Second outing: acceptance test and Phase 5 report.**

New decision record: **ADR-008, guidance and on-phone tracking.**

## 5. Privacy

- Location is asked for only when the rider presses Start, with the reason shown.
- Live tracking runs on the phone. No position is sent to our server or stored there, and nothing is kept after the trip ends.
- The test recorder is separate, off by default and not part of the public app. The tester chooses whether to hand over the file. Files stay in `data/` on this computer, out of git, with the first and last 200 m outside the stations removed, and are deleted when Phase 5 is accepted.

## 6. Acceptance test (fixed now, before anything is built)

**First outing:** rides used only to build and adjust. **Second outing:** different trips, used only for the test.

The second outing is four one-way trips, each with one change. Together they use all three lines and all three change stations (Ameerpet, MG Bus Station, Parade Ground). That gives 8 boardings and 8 exits from trains. One trip is done with mobile data off.

| Check | Pass |
|---|---|
| "Get off at the next stop" appears after the previous station and before the doors open | **8 of 8** |
| False "get off" prompts | **0** |
| Boarding noticed within 60 seconds of the train leaving | at least 7 of 8 |
| Correct current station shown | at least 95 % of stations passed |
| Change station: correct line, direction and platform | **4 of 4** |
| Entrance, exit, platform and lift details match what is there | **100 %** of those used |
| Trip with mobile data off | finishes with every prompt |
| Two deliberate mistakes, one missed stop and one train the wrong way | both noticed before the second station |

- A failed check is reported as failed. The marks are not changed afterwards.
- Battery use is measured and reported, with no pass mark.
- If someone who has never used this metro can join, they do one trip with only the app, and the report says where they hesitated.
- Automatic tests replay simulated rides, including lost signal. They support the field test and never replace it.

## 7. Risks

- **No rider in Hyderabad.** The work can be built and tested with simulated rides, but the phase stays "not accepted".
- **Weak GPS in trains or under station roofs.** The first outing tests this early. The timetable is the fallback.
- **Tunnels stay unproven.** Hyderabad appears to have none, so tunnel behaviour is tested only in simulation until Delhi Metro is available.
- **One phone is not every phone.** Results count for the models tested, and the report names them.
- **Rider safety.** Testers stay behind the platform line and never rush for a train to complete a check. Prompts are short, so nobody has to read while walking.
- **Hindi wording** still has no reviewer (open since Phase 0), and spoken mistakes are more noticeable than written ones.

## 8. Cost

No paid service, cloud resource or large download is needed with the recommended phone set-up below.

## 9. What I need from you

1. **Approve this plan.**
2. **Who can ride in Hyderabad?** You or someone you trust, on two outings, with an Android phone running Chrome. An iPhone as well would help, but needs option B below.
3. **How the app gets onto the phone:**
   - **A. By USB cable from this computer (recommended).** Free, and nothing goes on the internet. The app is loaded at home and then used offline on the ride. Android only. Slice 1 confirms that it works once unplugged.
   - **B. A private test website.** Works on any phone and with live planning on the ride, but needs hosting, and I would ask you again about the provider and cost.
4. **Are you happy with the test recordings** being handled as in section 5?

If nobody can ride in Hyderabad, I recommend building slices 2 to 6 now and leaving live guidance until a tester or a current Delhi Metro file is available.
