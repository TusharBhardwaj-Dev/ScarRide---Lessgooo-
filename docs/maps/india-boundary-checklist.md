# India boundary review checklist

Status: **open. Legal review is a launch blocker for any public map.** Owner: tech lead, then legal.

Maps shown to the public in India must depict India's external boundaries as the Government of India does (Survey of India). Getting this wrong is a legal risk, not a style issue. This list covers every map ScarRide can show.

## What ships today (Phase 2)

| Map | Boundary exposure | Control in code | Status |
|---|---|---|---|
| Profile O, city pack `in-dl-ncr` (Delhi and nearby cities) | Pack is cut to bbox 76.80,28.05 → 77.90,29.10. No international border lies inside it. | `maxBounds` (pack bbox + 10%) and `minZoom: 9` in `config/areas/in-dl-ncr.yaml`, applied in `open-renderer.ts`; the user cannot pan or zoom out to see anything else | Checked by eye at min zoom in light and dark (evidence in `docs/evidence/phase2/`). **Legal sign-off pending.** |
| Profile O, state/district lines inside the pack | Protomaps basemap draws OSM admin boundaries (state lines, e.g. Delhi/Haryana/UP) | Same pack | Internal lines only. Confirm the style does not label disputed areas (none inside this bbox). |
| Profile G (Google) | Google serves its India-specific rendering when the map is requested with `region=IN` | `google-renderer.ts` always loads with `region=IN`; `restriction` bounds also limit panning to the region | Not live: no key yet. Re-check when the owner adds a key. |
| Profile I (India-native) | Providers such as Mappls render India per Government of India rules | Not built (ADR-002: evaluation only) | n/a |

## Before any of these ship

1. **All-India or multi-state packs** (zoom ≤ 5, or any bbox touching Jammu & Kashmir, Ladakh, Arunachal Pradesh, Sikkim, Gujarat's western border, or the coastline's maritime limits): do **not** use the global Protomaps/OSM boundary layer as is. Either
   - use boundary data from Survey of India (or a licensed provider that guarantees compliance), drawn as our own layer, with the OSM `boundaries` layer hidden at those zooms; or
   - use Profile G with `region=IN` or Profile I for country-level views.
2. **Any new city pack**: confirm its bbox holds no international border. If it does (e.g. Amritsar near the Wagah border, cities in the North-East), go through item 1 first.
3. **Labels**: no labels for disputed territories that differ from Government of India naming. Check Hindi and English.
4. **Share images and screenshots** (Open Graph image, app store screenshots, marketing): must use the same compliant rendering. The current share image has no map.
5. **Printed or exported maps** (PDF trip summaries, later phases): same rules.
6. **Re-check on each pack refresh**: OSM boundaries change. Re-run the visual check at min zoom for every pack version (`docs/maps/region-packs.md`).

## Sign-off record

| Date | Pack / profile | Checked by | Result |
|---|---|---|---|
| 2026-12-17 | `in-dl-ncr` 2026.12.0 (Profile O) | Claude (engineering check only) | No international border in bbox; pan and zoom limits hold. Needs legal sign-off. |
| 2026-12-19 | `in-dl-ncr` 2026.12.1 (Profile O) | Claude (engineering check only) | Bbox widened to [76.80, 28.05, 77.90, 29.10]: inside Delhi, Haryana, Uttar Pradesh and Rajasthan, with no international border. Needs legal sign-off. |
| 2026-12-18 | `in-tg-hyderabad` 2026.12.0 (Profile O) | Claude (engineering check only) | Bbox [78.20, 17.20, 78.75, 17.65] lies inside Telangana, with no international border. Visual check at min zoom not yet done. Needs legal sign-off. |
