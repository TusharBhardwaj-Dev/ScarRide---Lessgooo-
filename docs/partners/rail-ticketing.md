# Train times and tickets

Today ScarRide shows no long-distance train times in Live mode, because we found no source whose terms
allow it. It links to the railways' own enquiry and booking sites. Demo mode uses a made-up railway.

## What a licensed partner can provide

| Data | Use | Without it |
|---|---|---|
| Timetable | trains between two stations on a date | link to the official enquiry |
| Running status | delay, expected time | not shown |
| Platform | shown near departure | "not known" |
| Seats and waiting list | by class, with the time it was checked | not shown |
| Fares | by class | not shown |
| Booking | hand-over to your page, or the ticket requests of the Partner API | link only |

Requests and answers are in the [Partner API reference](api-reference.md), classes `rail` and
`ticketing`.

## Rules we follow

- Every value carries its source and the time it was read.
- Waiting lists are shown as waiting lists, never as free seats.
- Booking with a login stays on your own page. ScarRide never asks for a rider's railway password.
- No scraping, and no unofficial interfaces.

## Service levels we ask for

- Searches within 3 seconds. Running status not older than 5 minutes.
- 99.5 % of requests answered in a month.
- Changes to the timetable at least 24 hours before they apply, except in an emergency.

## Security and money

- Separate keys for sandbox and production, limited to our server addresses if you wish.
- ScarRide takes no card details. Payment happens with you or with a licensed payment company.
- A refund shows in the order status within a day of being agreed.
- A commission, if there is one, is shown to the rider and never changes the order of trains.
