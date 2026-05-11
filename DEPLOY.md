# Deployment Plan

## Required Environment

Required x402 variables:

- `ADDRESS`
- `NETWORK`
- `FACILITATOR_URL`
- `DEFAULT_PRICE`

Optional data-source variables:

- `HYPERLIQUID_INFO_URL`

The Worker defaults to Hyperliquid's public info API, so no custom data-source
secret is required for the service to respond.

## Validation Commands

```bash
npm install
npm run build
npm test
npm audit --audit-level=moderate
npx wrangler deploy --dry-run
```

Live deployment checks:

```bash
curl -fsS https://perps-funding-pulse.doug-lance.workers.dev/health
curl -fsS https://perps-funding-pulse.doug-lance.workers.dev/.well-known/agent.json
curl -fsS https://perps-funding-pulse.doug-lance.workers.dev/entrypoints
```

Expected unauthenticated x402 behavior:

```bash
curl -i -X POST https://perps-funding-pulse.doug-lance.workers.dev/entrypoints/fetch-funding/invoke \
  -H 'content-type: application/json' \
  -d '{"input":{"venue_ids":["hyperliquid"],"markets":["BTC","ETH"],"depth_levels":5}}'
```

The response should be HTTP 402 when x402 is configured.

## Submission PR

Add `submissions/perps-funding-pulse-douglance.md` to
`daydreamsai/agent-bounties` with:

- bounty issue link `#8`
- live deployment URL
- `/.well-known/agent.json` URL
- source repo URL
- validation commands and observed outputs
- Solana payout wallet
