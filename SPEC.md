# Perps Funding Pulse MVP

Target: https://github.com/daydreamsai/agent-bounties/issues/8

## Goal

Deploy an x402-reachable `@lucid-dreams/agent-kit` agent that fetches live
perpetuals funding data, next funding tick timing, open interest, and order-book
skew for requested markets.

The implementation returns:

- `funding_rate`
- `funding_rate_percent`
- `annualized_funding_percent`
- `time_to_next_seconds`
- `next_funding_time`
- `open_interest`
- `open_interest_usd`
- `mark_price`
- `oracle_price`
- `premium`
- `skew`
- `data_sources`
- `confidence`

## Entrypoint

`POST /entrypoints/fetch-funding/invoke`

Input:

```json
{
  "venue_ids": ["hyperliquid"],
  "markets": ["BTC", "ETH"],
  "depth_levels": 5
}
```

Supported venues:

- `hyperliquid`

## Data Strategy

The agent uses Hyperliquid's official public info API:

- `metaAndAssetCtxs` for funding rate, open interest, mark price, oracle price,
  premium, and daily notional volume
- `l2Book` for top-of-book depth and bid/ask depth skew

Hyperliquid perps settle funding hourly, so the next tick is computed against
the next UTC hour from the venue book timestamp.

## Validation

```bash
npm run build
npm test
npm audit --audit-level=moderate
npx wrangler deploy --dry-run
```

Direct live API smoke:

```bash
npx tsx -e 'import { fetchPerpsFunding } from "./src/index.ts"; void (async () => { const out = await fetchPerpsFunding({ venue_ids:["hyperliquid"], markets:["BTC","ETH"], depth_levels: 5 }); console.log(JSON.stringify({ market_count: out.markets.length, first: out.markets[0] && { market: out.markets[0].market, funding_rate: out.markets[0].funding_rate, open_interest: out.markets[0].open_interest, time_to_next_seconds: out.markets[0].time_to_next_seconds, skew: out.markets[0].skew }, errors: out.errors, confidence: out.confidence }, null, 2)); })();'
```
