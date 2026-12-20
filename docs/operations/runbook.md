# Runbook

For whoever runs the servers. **There is no public server yet**; the deployment files are written but were never run.

## Parts

| Part | Needed for | If it is down |
|---|---|---|
| Website (3000) | everything | site down; installed apps show saved trips |
| API (4000) | planning | pages open, planning says it is not available |
| Valhalla (8002) | road routes, walks | public transport still answers, without the walk to the exact entrance |
| Photon (2322) | place search | search says it is not available; my location and saved places work |
| OpenTripPlanner (8081), MOTIS (8083) | public transport in Hyderabad, Delhi area | the other area and roads still work |

## Start

1. Fill `.env` from `.env.example`. Put secrets into the host's secrets manager.
2. Start the engines (`infra/routing/docker-compose.yml`, `docs/maps/region-packs.md`). Keep them on a private network.
3. `docker compose -f infra/deploy/docker-compose.yml --env-file .env up -d --build`
4. Put a proxy with https in front: the site address to 3000, the API address to 4000. It must add `X-Forwarded-For`. Set `TRUST_PROXY=1`.
5. Open the site, plan one trip in each area, then look at **Servers** in the admin console.

## Watch

| What | Where | Act when |
|---|---|---|
| API alive | `GET /health` | not 200 twice in a row |
| Engines | admin console, Servers | one does not answer |
| Speed and failures | admin console, Use | 95 of 100 slower than 1 s, or failures rise |
| Browser errors | admin console, Servers | a page appears there after a release |
| Map budget | admin console, Map status | 80 % |
| Agreements | admin console, Data agreements | "Ends within 60 days" |
| Timetables | `/coverage` | a timetable ends within 14 days |
| Audit log | admin console | "The log was changed" |

Nothing sends alarms by itself. Point an uptime service at `/health`.

## Release and roll back

1. Tests green in CI. Run `node infra/load/load.mjs` and `node infra/chaos/chaos.mjs` against staging.
2. Keep the old image: tag each with its commit.
3. New features start `off` in `config/flags.yaml`. Switch one on for **one city** in the admin console, watch a day, then the next cities.
4. To roll back a feature, switch it off in the console; to roll back a release, start the old image. The state folder works with both.

## Back up

Only `SCARRIDE_STATE_DIR` holds things that can't be made again: admin changes, audit log, organizations, counts. Copy it daily to another machine. `packs/` and `data/` can be rebuilt.

## Known fault

Node 24.15.0 on Windows now and then ends with code `0xC0000409` under load (ADR-014 §5). `restart: unless-stopped` brings it back within seconds. Not seen on Linux, because it was never run there.

# Support

People write to the address at the bottom of each page.

1. Ask for the text under "Report a fault" on the Help page. It holds version, mode, language and browser, nothing personal.
2. **Demo?** Then the values are simulated. Say so kindly.
3. **Wrong price or time?** Ask for the trip, the time and the label shown. *Official* or *Scheduled*: compare with the operator's own page and note a fault in their file. *Estimated*: compare with the fare card in `config/cab-fares.yaml`.
4. **Nothing found?** Look at `/coverage` for the city first.
5. **Danger on the way?** Tell them to call 112. Then check the reports in the admin console.
6. **Asks for their data or its deletion?** The server has none. Explain "Delete everything on this phone" in Settings.
7. Never ask for passwords, tickets or identity papers.
