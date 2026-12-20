# ScarRide - Lessgooo!

One website for every journey in India: cab, auto, bus, metro, local train, rail, tolls and live traffic.

Status: all phases are built (reports in [docs/](docs/), latest [docs/phase10-report.md](docs/phase10-report.md)). **Not launched:** no public server, no field test, no legal review. What is missing is in [docs/operations/launch-checklist.md](docs/operations/launch-checklist.md). Product brief: [docs/BRIEF.md](docs/BRIEF.md).

## Run it

Needs Node 22 or newer, pnpm 10, and Docker for the engines.

```
pnpm install
pnpm build
node apps/api/scripts/start.mjs live 4100      # or: demo 4101 google
node apps/web/scripts/start.mjs live 3100 4100 # or: demo 3101 4101
```

Maps, road routes and timetables need data that is not in git: [docs/maps/region-packs.md](docs/maps/region-packs.md), [docs/maps/routing-services.md](docs/maps/routing-services.md).

|                                      |                                                                                                                                            |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Settings                             | [.env.example](.env.example)                                                                                                               |
| Running a server, support            | [docs/operations/runbook.md](docs/operations/runbook.md)                                                                                   |
| Adding a city                        | [docs/operations/region-playbook.md](docs/operations/region-playbook.md)                                                                   |
| Showing the demo                     | [docs/demo-script.md](docs/demo-script.md)                                                                                                 |
| Decisions                            | [docs/adr/](docs/adr/)                                                                                                                     |
| Security, accessibility, legal notes | [docs/security/review.md](docs/security/review.md), [docs/a11y-audit.md](docs/a11y-audit.md), [docs/legal/README.md](docs/legal/README.md) |

Map data © OpenStreetMap contributors (ODbL), via Protomaps.
