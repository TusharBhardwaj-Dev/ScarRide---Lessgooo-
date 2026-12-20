# Metro, bus and rail operators

With your timetable, riders get door-to-door trips with your lines, platforms, entrances and fares,
under your name.

## Formats

| Data | Format | Needed |
|---|---|---|
| Timetable | GTFS, as a file at a fixed address | yes |
| Live delays and vehicle places | GTFS-Realtime: TripUpdates, VehiclePositions, Alerts | when you have it |
| Fares | GTFS fares, or a table of stations and prices | yes |
| Stations | entrances, lifts, platforms by direction (GTFS `pathways.txt` or a table) | recommended |
| Lift and escalator outages | GTFS-Realtime Alerts | recommended |
| Ticket rules | validity, time allowed inside, refunds, luggage | recommended |

## Quality

- The file passes the MobilityData GTFS validator without errors. Warnings are listed and agreed.
- `feed_info.txt` has a start and end date, and a new file arrives at least 14 days before the old one
  ends. After the end date ScarRide stops using the file and says why.
- First and last trains match what you publish for riders, within a minute.
- Station ids stay the same from one file to the next.
- Every station has a place within 50 m of where it is.
- Trains are marked as trains. Feeds sometimes mark rail lines as buses, and riders then get bus advice.

## Live data

- TripUpdates at least every 30 seconds. We treat data older than 2 minutes as "not live" and say so.
- Trip ids match the timetable file.
- If a line stops, send an Alert with the lines and the expected end. Say "unknown" when it is.

## Licence

We need written terms that allow use in a trip planner, works made from the data (for example a search
index on our server), and storage on a rider's phone for use without internet. If the last is not
allowed, offline timetables stay off for your lines. We show the credit line you ask for.

## Service levels we ask for

Live feeds 99.5 % of the month. Corrections to wrong first or last trains within two working days.

## How we test

We load the file in a test city, plan 100 trips, and compare 20 fares and all first and last trains with
your own tables. You get the result, good or bad. The current results are on the For Partners page.
