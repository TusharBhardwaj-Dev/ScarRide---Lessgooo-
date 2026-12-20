# Adding a city

Each city is its own entry, with its own name, state and limits. A group of cities, such as those around Delhi, may share map and timetable data (`area`), but never a name.

| Step | What | Done when |
|---|---|---|
| 1. Entry | `config/regions/in-<state>-<city>.yaml`: names in English and Hindi, state, centre, limits. Copy a neighbour | `pnpm test` in `packages/config` passes |
| 2. Boundary | `node infra/transit/build-city-limits.mjs` | stops are counted for this city only |
| 3. Base map | `docs/maps/region-packs.md` | the map opens without Google |
| 4. Roads and places | `docs/maps/routing-services.md`; often already covered by the area | three known trips match another planner within 10 % |
| 5. Timetable | Find the operator's **official** file. Read its licence before downloading. Write both into `infra/transit/feeds.yaml` and `config/agreements.yaml` | licence allows showing it, validator has no errors |
| 6. Accuracy | Compare 20 ride times and 10 fares with the operator's own pages. Put the result into `config/accuracy.yaml`, also when it is bad | brief §12 marks met, or the shortfall is shown |
| 7. Fares | Notified auto and taxi fares into `config/cab-fares.yaml`, with page and date | the city page shows them with the source |
| 8. Ticket rules, passes | From the operator's pages | dates noted |
| 9. Pages | Station pairs for `config/popular-routes.yaml`, if the licence allows | each opens with times |
| 10. Switch on | Flags for this city in the admin console, with a reason | one day watched without new errors |

**Stop and ask the owner** when a licence is missing or unclear, when data costs money, or when an account is needed.

**No timetable?** The city still goes live with road routes, and says that public transport is missing. Never fill the gap from memory, from another app or by copying a website.

Cities waiting for step 5: Bengaluru, Mumbai, Chennai, Faridabad, Palwal, Bulandshahr, Hapur, Meerut, Greater Noida and others; `/coverage` has the current list.
