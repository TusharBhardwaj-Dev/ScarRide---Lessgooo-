# Cab, auto and bike taxi networks

What riders get from you in ScarRide: your price, your pickup time and a booking, next to public
transport and walking, ordered by time and cost only.

## Two ways to connect

1. **Beckn (ONDC mobility).** ScarRide has a buyer client for the Beckn mobility flow: search, select,
   init, confirm, status and cancel, with signed requests. So far it is tested only against our own
   mock network. ScarRide is not registered on ONDC yet, and says so.
2. **ScarRide Partner API.** Four small requests, described in the [Partner API reference](api-reference.md).
   No code is needed on our side for a new company, only configuration.

## What we need

| Item | Detail |
|---|---|
| Quotes | product, low and high fare, pickup time, availability, expiry |
| Surge | as a factor, already included in the fare |
| Booking | with an idempotency key, the total inside the quoted range |
| Cancellation | fee known before the rider confirms |
| Service area | an empty answer or `outside-area`, never an invented price |
| Cities | a list. Each city is switched on by itself |

## What we never do

- Show driver counts or "cabs nearby" without your data.
- Mix your price with our estimate. Yours is labelled Live with your name; the estimate from the
  government's fare table stays labelled Estimated.
- Change the order of results for money.
- Send you a rider's name or phone number with a search.

## Service levels we ask for

- Searches answered within 3 seconds, with five at once. We stop waiting after 2.5 seconds in the
  comparison and show the other options.
- 99.5 % of searches answered in a month.
- Planned outages announced 48 hours ahead, and a contact who answers within an hour when bookings fail.

## Security

- TLS 1.2 or newer, a separate key for sandbox and production, keys changed at least once a year and at
  once after a leak.
- ScarRide keeps your keys in the server's secret store. They never reach a browser or the repository.
- Both sides tell the other within 24 hours of a security incident that touches the connection.

## Before going live

The conformance suite passes, an agreement covers the cities, terms and quotas, and an admin switches
on one city. Errors are watched for a week before the next one.
