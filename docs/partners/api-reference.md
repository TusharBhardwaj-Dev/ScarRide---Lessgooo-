# Partner API reference, version 1

ScarRide asks, the partner answers. You run a small HTTP service with the requests below, and
ScarRide connects to it. The same contract covers cabs, tickets and trains, and the same
conformance suite checks them all. The exact schemas are in `packages/provider-contract/src/schemas.ts`.

If you already speak Beckn (ONDC), you don't need this API. See [Cab, auto and bike taxi networks](cab-networks.md).

## Basics

- JSON over HTTPS. TLS 1.2 or newer. No redirects.
- ScarRide sends its key in `X-Api-Key`. A missing or wrong key gets `401`.
- Times are ISO 8601 with an offset: `2026-12-21T10:00:00+05:30`.
- Places are `[longitude, latitude]` in WGS 84.
- Money is in rupees, with `"currency": "INR"`.
- Errors have an HTTP status and a body: `{ "code": "outside-area", "message": "We do not serve this trip" }`.
- You may add fields. ScarRide ignores what it doesn't know.
- ScarRide never sends a name, phone number or e-mail address, and your answers must not hold any.

## Every service

### GET /v1/info

```
{
  "name": "Example Cabs",
  "class": "cab",
  "version": "1",
  "environment": "sandbox",
  "support": "integrations desk, address in the agreement",
  "cacheSeconds": 30
}
```

`class` is `cab`, `ticketing` or `rail`. `environment` is `sandbox` or `production`. ScarRide
refuses a sandbox as a source of Live data, and a production service in its Demo mode.

## Cabs (class "cab")

### POST /v1/quotes

Request:

```
{
  "from": [77.1905, 28.6514],
  "to": [77.2295, 28.6129],
  "at": "2026-12-21T10:00:00+05:30",
  "distanceM": 6900,
  "durationSec": 1260
}
```

Answer:

```
{
  "quotes": [
    {
      "id": "9f0c",
      "service": "mini",
      "name": "Mini",
      "kind": "cab",
      "fare": { "low": 160, "high": 190, "currency": "INR" },
      "pickupMin": 6,
      "availability": "good",
      "surge": 1.2,
      "expiresAt": "2026-12-21T10:05:00+05:30"
    }
  ]
}
```

- `kind`: `auto`, `taxi`, `cab` or `bike`.
- `pickupMin` and `availability`: `null` when you don't know.
- `surge` is already part of the fare.
- Not served here: an empty list, or `404` or `422` with an error.

### POST /v1/bookings

Send `{ "quoteId": "9f0c" }` with an `Idempotency-Key` header. The answer is `201` with an order.
The same key again returns the same order with `200` or `201`, never a second one. The total must lie
within the quoted fare.

### GET /v1/bookings/{id} and POST /v1/bookings/{id}/cancel

Both return the order. Cancelling twice is not an error.

## Tickets (class "ticketing")

`POST /v1/offers` takes `from`, `to`, `at` and `count` (1 to 6) and returns offers:

```
{
  "offers": [
    {
      "id": "a1",
      "title": "Single journey",
      "price": { "amount": 60, "currency": "INR" },
      "count": 2,
      "expiresAt": "2026-12-21T10:05:00+05:30"
    }
  ]
}
```

`POST /v1/tickets` takes `{ "offerId": "a1" }` with an `Idempotency-Key`. `GET /v1/tickets/{id}`
and `POST /v1/tickets/{id}/cancel` work like bookings.

## Orders

```
{
  "id": "T-1042",
  "status": "active",
  "total": { "amount": 60, "currency": "INR" },
  "cancelFee": { "amount": 0, "currency": "INR" },
  "code": "text for the QR code",
  "validTo": "2026-12-21T14:00:00+05:30"
}
```

`status`: `active`, `cancelled`, `complete` or `failed`. `cancelFee` is `null` once it can't be
cancelled. A cancelled order has no `code`.

## Trains (class "rail")

`GET /v1/stations` returns `{ "stations": [{ "code": "...", "name": "..." }] }`.

`POST /v1/trains` takes `{ "from": "...", "to": "...", "date": "2026-12-21" }` and returns:

```
{
  "asOf": "2026-12-20T18:00:00+05:30",
  "trains": [
    {
      "number": "...",
      "name": "...",
      "from": { "code": "...", "name": "...", "at": "2026-12-21T06:15:00+05:30", "platform": null },
      "to": { "code": "...", "name": "...", "at": "2026-12-21T11:42:00+05:30", "platform": null },
      "classes": [{ "code": "SL", "fare": 280, "seats": 0, "waiting": 12 }]
    }
  ]
}
```

`waiting` appears only when `seats` is 0. `platform` is `null` until you know it.

## The conformance suite

Anyone can run it against their own sandbox. It books and cancels, so never point it at production;
it refuses to go on when `environment` is `production`.

```
PARTNER_KEY=your-sandbox-key \
node packages/provider-contract/dist/cli.js --class cab --url https://sandbox.example.com \
  --from 77.1905,28.6514 --to 77.2295,28.6129
```

| Check | What it looks for |
|---|---|
| Address | HTTPS outside your own computer |
| Identity | `info` in the agreed form, a sandbox, the right class |
| Key | 401 without a key |
| Prices | above zero, low not above high, valid for at least a minute |
| Outside the area | no price for a trip in the sea |
| Nonsense | 400 or 422 with an explanation |
| Privacy | no phone number or e-mail address in a search answer |
| Speed | ten searches, five at a time, each within 3 seconds |
| Order | the total lies within the price shown |
| Once only | the same order sent twice buys once |
| Cancel | works, and works again |
| Unknown ids | refused, not guessed |
| Trains | leave on the day asked for and arrive after they leave |

## Versions

A change that breaks partners gets a new version number. Version 1 stays for at least 12 months after
version 2 appears, unless an agreement says otherwise.
