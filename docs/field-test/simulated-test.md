# Simulated test of live guidance

Date fixed: 2026-12-19, before the tracker was written. The marks below are not changed afterwards.

**This is not a field test.** No one has ridden with this guidance. The owner decided on 2026-12-19 to build it without a rider. The marks in [plan-phase5.md](../plan-phase5.md) section 6 and [outing-1.md](outing-1.md) stay as they are and count as **not measured**. Passing this test shows that the logic copes with the errors we imagined. It does not show that those are the errors a real phone makes.

## What is simulated

Riders on real Hyderabad Metro geometry and run times: the four trips meant for the second outing, each with one change, covering all three lines and all three change stations. Trains run late, wait longer and take longer between stations at random.

I found no published measurement of phone GPS inside metro trains. The nearest is a study that measured a median error of 10 m in cars and 10 to 16 m indoors ([arXiv 2603.26706](https://arxiv.org/pdf/2603.26706)). The profiles are set worse than that on purpose. They are assumptions.

| Profile | Position error (typical, drifting) | What the phone claims | Missing positions |
|---|---|---|---|
| Good | 10 m | about right | rare |
| In a train | 25 m, 45 m under station roofs | about right | gaps of 10 to 20 s |
| Poor | 60 m, with false jumps of 200 to 800 m | too optimistic (0.6 times the real error) | gaps of 15 to 90 s, up to 40 % of the time |
| Tunnel | none between the first and last station | – | the whole train ride |
| Screen off | as "In a train" | about right | gaps of 1 to 4 minutes, the page is asleep |

Each trip and profile is run with 100 random seeds. The seeds used for this test (10001 to 10100) are not used while building.

## Marks

Each profile is judged separately. "Good" and "In a train" must pass every mark. "Poor", "Tunnel" and "Screen off" are reported with no pass mark, except that false "get off" prompts must stay under 2 % of rides in "Poor".

| Check | Pass |
|---|---|
| "Get off at the next stop" appears after the train leaves the previous station and before the doors open | at least 99 % of exits |
| False "get off" prompts (any other time) | at most 0.5 % of rides |
| Boarding noticed within 60 s of the train leaving | at least 95 % |
| Correct last station shown | at least 95 % of stations passed |
| Change: correct line, direction and platform shown | 100 % |
| Missed stop and train the wrong way noticed before the second station | at least 95 % of each |
