# First outing: recording three metro rides

Written 2026-12-18, before any ride was recorded. Plan: [plan-phase5.md](../plan-phase5.md) §4 and §6.

**Purpose:** find out whether a phone gets a usable position inside Hyderabad Metro trains. Live guidance is built on these recordings, or not built if GPS is too weak. This outing is not the acceptance test.

**Needs:** an Android phone with Chrome, a USB cable, about 2 hours, and about ₹121 in fares (₹37 + ₹37 + ₹47 from our fare table, checked 2026-12-18).

## Part 1. At home: put the recorder on the phone (about 15 minutes)

1. **On this computer,** start the Live site if `http://localhost:3100/test-ride` does not open in Chrome. Run this in the project folder and leave the window open:

   ```powershell
   node apps/web/scripts/start.mjs live 3100 4100
   ```

2. **On the phone,** turn on USB debugging: Settings → About phone → tap *Build number* seven times, then Settings → Developer options → *USB debugging*. Names differ a little between phones.
3. Connect the phone with the cable and accept the question it shows.
4. **On this computer,** open `chrome://inspect/#devices` in Chrome and press **Port forwarding…**. Add port `3100` with address `localhost:3100`, and tick **Enable port forwarding**.
5. **On the phone,** open `http://localhost:3100/test-ride` in Chrome. Do not use a private (Incognito) tab.
6. Press **Check this phone** and allow location. *Location*, *Saved to open without a connection* and *Screen can stay on* must all say **yes**. Write down any that say no. The voices and vibration are only for information.
7. **Prove it works alone:** unplug the cable, turn on flight mode, close the tab and open `http://localhost:3100/test-ride` again. It must open.
8. Still unplugged, choose **Another ride**, press **Start recording** near a window, wait for "GPS is working", then stop. Delete this recording.
9. Turn flight mode off.
10. **Optional, changes nothing about the ride:** connect the cable again and open `http://localhost:3100`. Find a Hyderabad Metro trip, press **Guide me**, then **Read the steps aloud**, once in English and once in Hindi. Then try the microphone in the "From" box. Write down whether you heard each language and whether the place was found.
11. Turn USB debugging off if you don't normally use it.

**If step 6 or 7 fails, do not travel.** Tell Claude what the page said.

## Part 2. The three rides

Together they make one loop through all three change stations. Go between about 10:00 and 17:00, when trains are less crowded. Charge the phone first.

| Ride | Board | Change | Get off |
|---|---|---|---|
| **1** | Begumpet, platform 1, Blue Line towards Raidurg, 1 stop | Ameerpet: to platform 1, Red Line towards L. B. Nagar, 6 stops | Nampally |
| **2** | Nampally, platform 1, Red Line towards L. B. Nagar, 3 stops | Mahatma Gandhi Bus Station: to platform 3, Green Line towards JBS Parade Ground, 4 stops | RTC Cross Roads |
| **3** | RTC Cross Roads, platform 1, Green Line towards JBS Parade Ground, 4 stops | JBS Parade Ground: walk to Parade Ground platform 1, Blue Line towards Raidurg, 4 stops | Begumpet |

Platform numbers come from the operator's file. **If a sign at the station disagrees, follow the sign** and write down what it said.

For each ride, open the page, choose the ride and press **Start recording** at the station entrance. Then tap:

| Button | When |
|---|---|
| At the entrance | as you enter the station |
| On the platform | when you reach the platform, also after a change |
| Train has left | when the train starts moving from the station where you boarded |
| Train stopped at a station | each time the train stops, **including** the stop where you get off |
| Got off the train | when you are on the platform, at the change and at the end |
| At the exit | as you leave the station building |

Then press **Stop recording**. Leave the station between rides, so that each ride has its own entrance and exit.

- **Keep the page open and the screen on.** Nothing is recorded while the screen is off or another app is open. Hold the phone as you normally would.
- Missed a tap? Carry on and don't tap late. A missing tap is better than a wrong one.
- Leave the metro within 90 minutes of entering it, or within 30 minutes if you leave by the station where you entered. The same FAQ says a longer stay can mean a penalty.
- If the page closes, open it again and press **Continue recording**.

**Safety comes first.** Stay behind the platform line, don't look at the phone while walking or on stairs, and let a train go rather than rush. A skipped tap doesn't matter.

### Worth noting on paper

- Do station signs use the names "Arm A", "Arm B"?
- At each change: which level you go to, and what the signs say.
- One lift at any station: does it reach the platform, or only the ticket level?

**Do not take photos or videos.** The operator's [FAQ](https://ltmetro.com/faqs/) says both are strictly prohibited inside stations and trains. Write down what the signs say instead.

## Part 3. Afterwards

1. On the recorder page, press **Download file** for each ride. The file leaves out everything before "At the entrance" and after "At the exit". If a tap is missing, it leaves out 200 m at that end instead.
2. Copy the three files from the phone's *Download* folder to `data/rides/` in this project. That folder is not in git.
3. Press **Delete** on the recorder page for each ride, and delete the copies in *Download*.
4. Tell Claude the files are there, with the phone model and your notes.

The files stay on this computer and are deleted when Phase 5 is accepted.

## How the result is judged (fixed before any recording)

"In the train" means from *Train has left* to the next *Got off the train*. All three rides are counted together.

| Check | Pass |
|---|---|
| Middle value (median) of the accuracy the phone reports, in the train | 50 m or better |
| 15-second windows in the train with at least one position | at least 80 % |
| At each *Train stopped at a station* tap, the station nearest to the latest position (at most 30 s old) is the right one | at least 90 % of taps |

- Positions missing because the screen was off are reported separately, and those windows are left out of the second check.
- The three rides have 22 station stops. If fewer than 18 were tapped, the third check counts as **not measured**.
- **If any check fails or is not measured, work on live guidance stops** and the owner decides what to do. The marks are not changed afterwards.
