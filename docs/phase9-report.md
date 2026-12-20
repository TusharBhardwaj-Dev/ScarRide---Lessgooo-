# Phase 9 report: organizations, kits and partners

Date: 2026-12-20. Brief, *Accept:* "a partner sandbox passes the conformance suite."

**The acceptance is met with our own sandbox, which serves simulated data.** Cabs, tickets and trains pass every check, in the tests and over the network. No outside partner has run it.

The suite also found a fault in our own sandbox: waiting lists were sent as negative seat numbers. The contract now has a field for them.

| Feature | Live | Demo |
|---|---|---|
| Partner guides, API reference, checklist, contact form | Yes | Same |
| Sandbox and conformance suite | Yes, except on a production server | Same |
| Coverage and accuracy for partners | Yes, with what was not measured | Same |
| Admin console: features per city, agreements, reported problems, organizations, use, audit log | Yes | Same, plus closing the demonstration |
| Work and campus: shuttles, shifts, commute, dashboard | Yes, **no organization yet** | A made-up campus |
| Trip kits | Taj Mahal, Tirumala, Delhi to Meerut | Same |
| Five demo journeys, map switch and staged failover | No | Yes |

## Checks

- Partner contract: 13 tests passed. Each of ten faults is caught by exactly the check meant for it.
- API: 175 passed, 1 skipped. Core: 83 passed. Config: 25 passed.
- Browser: the partner, menu, page and theme tests on four setups (162 passed, 10 skipped because they belong to the other mode), and the 5 admin tests.

## Fixed on the way

- "Arrive by" in the simulated network answered about an hour too early. It now gives the last trip that is in time.

## Not verified in the real world

- No partner, employer or campus has used any of this.
- Kit facts were read on official pages on 2026-12-20. The Taj Mahal pages disagree on counter tickets. The temple pages say nothing about phones or lockers. The kits say so.
- The Namo Bharat operator's passenger pages could not be read by our tools.

## Not built, on purpose

- Premium features and commissions: they need accounts and payments (owner's decision).
- An India-made map: no provider has been evaluated.

## Needed from the owner

- Agreements with partners, and who signs them.
- An identity provider for real admin sign-in with roles.
- A folder or store for the server's state, with backups.
