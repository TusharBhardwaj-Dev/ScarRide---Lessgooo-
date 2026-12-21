# Accessibility audit

Date: 2026-12-20. Target: WCAG 2.2 AA (brief §4). **Done with tools and by keyboard simulation, not yet with disabled people or a real screen reader.**

| Check | How | Result |
|---|---|---|
| Automatic rules (axe, WCAG 2.2 A and AA) | Every page, phone and desktop, light and dark, Live and Demo | No violations |
| 400 % zoom (320 px wide) | Every page | No page scrolls sideways |
| Text at twice the size | Every page, English and Hindi, on a phone | Nothing scrolls sideways. Found and fixed: the trip kits and the partner API page
| Text spacing (1.4.12) | Planner | Nothing cut off |
| Titles and headings | Every page | One title of its own, one main heading, no level skipped. Found and fixed: the offline page had no title |
| Keyboard | Plan a road trip without a mouse, from the skip link to the result | Works; the focus is visible at each step |
| Less motion (2.3.3) | Planner with public transport results | Nothing moves |
| Touch targets | At least 36 px, most 44 px | Above the 24 px that 2.5.8 asks for |
| Colour alone | Source labels | Icon and word beside the colour |
| Language | `lang` follows the choice; Hindi and English | Works. Hindi not checked by a native reviewer |

## Not checked

- TalkBack on Android and VoiceOver on iPhone.
- The map itself with a screen reader. Every result also exists as a list and steps, so the map is never needed.
- Contrast settings of Windows (forced colours).
- People who use these aids every day. That is the test that counts, and needs the owner to find them.

Tests: `apps/web/e2e/launch.spec.ts`, `shell.spec.ts`.
