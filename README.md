# ScarRide - Lessgooo!

One website for every journey in India: cab, auto, bus, metro, local train, rail, tolls and live traffic.

Status: all phases are built (reports in [docs/](docs/), latest [docs/phase10-report.md](docs/phase10-report.md)). **Not launched:** no public server, no field test, no legal review. What is missing is in [docs/operations/launch-checklist.md](docs/operations/launch-checklist.md). Product brief: [docs/BRIEF.md](docs/BRIEF.md).

## Screenshots

Taken from the site running on a development computer on 21 December 2026 (`GALLERY=1 npx playwright test gallery.spec.ts` in `apps/web` takes them again). Live trips use the operators' published timetables, not live vehicle positions. Contains data provided by Hyderabad Metro Rail Ltd. Map data © OpenStreetMap contributors.

### Live mode, desktop

Real data only. Every time and price carries a label: Official, Estimated, or Not available.

<table>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/01-home.jpg"><img src="docs/screenshots/01-home.jpg" alt="Home: where to, with the city chosen and the open map"></a><br><sub>Home: where to, with the city chosen and the open map</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/02-metro-trip.jpg"><img src="docs/screenshots/02-metro-trip.jpg" alt="Hyderabad Metro, Miyapur to Ameerpet: official fare, estimated times, door to door"></a><br><sub>Hyderabad Metro, Miyapur to Ameerpet: official fare, estimated times, door to door</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/03-trip-guide.jpg"><img src="docs/screenshots/03-trip-guide.jpg" alt="The trip, step by step"></a><br><sub>The trip, step by step</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/04-compare-all.jpg"><img src="docs/screenshots/04-compare-all.jpg" alt="Every way compared: public transport, car, auto or cab, two-wheeler, walk"></a><br><sub>Every way compared: public transport, car, auto or cab, two-wheeler, walk</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/05-road-routes.jpg"><img src="docs/screenshots/05-road-routes.jpg" alt="Road routes in Chennai with tolls"></a><br><sub>Road routes in Chennai with tolls</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/06-metro-guide.jpg"><img src="docs/screenshots/06-metro-guide.jpg" alt="Metro guide: stations, lines, entrances with a lift"></a><br><sub>Metro guide: stations, lines, entrances with a lift</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/07-coverage.jpg"><img src="docs/screenshots/07-coverage.jpg" alt="Coverage: what each city has, and where the data comes from"></a><br><sub>Coverage: what each city has, and where the data comes from</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/08-trust-center.jpg"><img src="docs/screenshots/08-trust-center.jpg" alt="Trust center: what the labels mean"></a><br><sub>Trust center: what the labels mean</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/09-city-page.jpg"><img src="docs/screenshots/09-city-page.jpg" alt="A city page"></a><br><sub>A city page</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/10-route-page.jpg"><img src="docs/screenshots/10-route-page.jpg" alt="A popular route page"></a><br><sub>A popular route page</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/11-alerts.jpg"><img src="docs/screenshots/11-alerts.jpg" alt="Alerts, and reporting a problem"></a><br><sub>Alerts, and reporting a problem</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/12-trip-kits.jpg"><img src="docs/screenshots/12-trip-kits.jpg" alt="Trip kits"></a><br><sub>Trip kits</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/13-for-partners.jpg"><img src="docs/screenshots/13-for-partners.jpg" alt="For partners"></a><br><sub>For partners</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/14-safety.jpg"><img src="docs/screenshots/14-safety.jpg" alt="Safety: emergency numbers and trusted contacts"></a><br><sub>Safety: emergency numbers and trusted contacts</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/15-limits.jpg"><img src="docs/screenshots/15-limits.jpg" alt="Limits and disclaimers"></a><br><sub>Limits and disclaimers</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/16-help.jpg"><img src="docs/screenshots/16-help.jpg" alt="Help"></a><br><sub>Help</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/17-settings.jpg"><img src="docs/screenshots/17-settings.jpg" alt="Settings, and deleting everything kept on the phone"></a><br><sub>Settings, and deleting everything kept on the phone</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/18-meet-halfway.jpg"><img src="docs/screenshots/18-meet-halfway.jpg" alt="Meet halfway"></a><br><sub>Meet halfway</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/19-admin-console.jpg"><img src="docs/screenshots/19-admin-console.jpg" alt="Admin console (test sign-in)"></a><br><sub>Admin console (test sign-in)</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/20-hindi-dark.jpg"><img src="docs/screenshots/20-hindi-dark.jpg" alt="Hindi, dark theme"></a><br><sub>Hindi, dark theme</sub></td>
</tr>
</table>

### Live mode, phone

<table>
<tr>
<td width="25%" valign="top"><a href="docs/screenshots/21-phone-home.jpg"><img src="docs/screenshots/21-phone-home.jpg" alt="Home"></a><br><sub>Home</sub></td>
<td width="25%" valign="top"><a href="docs/screenshots/22-phone-menu.jpg"><img src="docs/screenshots/22-phone-menu.jpg" alt="Menu"></a><br><sub>Menu</sub></td>
<td width="25%" valign="top"><a href="docs/screenshots/23-phone-delhi-bus.jpg"><img src="docs/screenshots/23-phone-delhi-bus.jpg" alt="A Delhi bus trip, fare honestly not available"></a><br><sub>A Delhi bus trip, fare honestly not available</sub></td>
<td width="25%" valign="top"><a href="docs/screenshots/24-phone-sos.jpg"><img src="docs/screenshots/24-phone-sos.jpg" alt="SOS"></a><br><sub>SOS</sub></td>
</tr>
</table>

### Demo mode

Simulated data for showing the product. Every simulated value is marked Demo, and the banner stays on every page.

<table>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/25-demo-journeys.jpg"><img src="docs/screenshots/25-demo-journeys.jpg" alt="Demo journeys"></a><br><sub>Demo journeys</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/26-demo-controls.jpg"><img src="docs/screenshots/26-demo-controls.jpg" alt="Demo controls for a presenter"></a><br><sub>Demo controls for a presenter</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/27-demo-ticket.jpg"><img src="docs/screenshots/27-demo-ticket.jpg" alt="A demo metro ticket: not valid for travel"></a><br><sub>A demo metro ticket: not valid for travel</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/28-demo-ride.jpg"><img src="docs/screenshots/28-demo-ride.jpg" alt="A demo ride, played step by step"></a><br><sub>A demo ride, played step by step</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/29-demo-trains.jpg"><img src="docs/screenshots/29-demo-trains.jpg" alt="Long-distance trains (simulated)"></a><br><sub>Long-distance trains (simulated)</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/30-demo-campus.jpg"><img src="docs/screenshots/30-demo-campus.jpg" alt="Work and campus: shuttles"></a><br><sub>Work and campus: shuttles</sub></td>
</tr>
<tr>
<td width="50%" valign="top"><a href="docs/screenshots/31-demo-campus-dashboard.jpg"><img src="docs/screenshots/31-demo-campus-dashboard.jpg" alt="Campus dashboard"></a><br><sub>Campus dashboard</sub></td>
<td width="50%" valign="top"><a href="docs/screenshots/32-demo-phone-dark.jpg"><img src="docs/screenshots/32-demo-phone-dark.jpg" alt="Phone, dark theme"></a><br><sub>Phone, dark theme</sub></td>
</tr>
</table>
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
