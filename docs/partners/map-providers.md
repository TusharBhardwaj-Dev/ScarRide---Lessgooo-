# Map and traffic providers

ScarRide can use several map services. Each request is answered by one service from start to end: its
map, its places and its routes. Content of two providers is never mixed on one map.

## Profiles

| Profile | What it is | State |
|---|---|---|
| O | OpenStreetMap data on our own servers | in use |
| G | Google Maps Platform | built, switched off: the budget is 0 |
| I | an India-made map service | planned, no provider evaluated yet |

## What a provider brings

- A browser map (vector tiles or a script) with light and dark styles.
- Place search with stable ids, in English and Hindi.
- Routes for car and two-wheeler, with tolls and live traffic if you have them.
- Terms that say what may be stored, for how long, and what credit is shown.

India's borders must be shown as the law requires. We check this before a map goes live.

## How failover works

Each profile has a health counter and a monthly budget. After repeated failures, or at the budget limit,
new sessions move to the next profile and riders see "Using alternate map". The change can be seen in
Demo mode with the presenter controls.

## Quality we measure

On a fixed set of routes in each city: distance and time against a reference, whether toll roads are
recognised, and place search for 50 well-known places. The result is written down whether or not it is
good.

## Service levels and security

- 99.9 % of tiles and 99.5 % of searches in a month. Place search within 500 ms for 95 of 100 requests.
- Browser keys limited to our address, server keys to our servers.
- Usage reported daily, so that the budget can't be passed unnoticed.
- Traffic data says how old it is. Older than 10 minutes is not shown as live.
