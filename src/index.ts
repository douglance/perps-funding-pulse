import { createAgentApp, paymentsFromEnv } from "@lucid-dreams/agent-kit";
import { z } from "zod";

type RuntimeEnv = Record<string, string | undefined>;
type VenueId = "hyperliquid";

type HyperliquidMeta = {
  universe: Array<{ name: string }>;
};

type HyperliquidAssetCtx = {
  funding?: string;
  openInterest?: string;
  markPx?: string;
  oraclePx?: string;
  premium?: string;
  dayNtlVlm?: string;
  prevDayPx?: string;
};

type HyperliquidBookLevel = { px: string; sz: string; n?: number };

type HyperliquidBook = {
  coin: string;
  time: number;
  levels: [HyperliquidBookLevel[], HyperliquidBookLevel[]];
};

const inputSchema = z.object({
  venue_ids: z.array(z.enum(["hyperliquid"])).default(["hyperliquid"]),
  markets: z.array(z.string().min(1).max(32)).default(["BTC", "ETH"]),
  depth_levels: z.number().int().min(1).max(20).default(10),
});

function runtimeEnv(): RuntimeEnv {
  return typeof process !== "undefined" && process.env ? process.env : {};
}

function hyperliquidInfoUrl(env: RuntimeEnv) {
  return env.HYPERLIQUID_INFO_URL || "https://api.hyperliquid.xyz/info";
}

function normalizeMarket(market: string) {
  return market.trim().toUpperCase().replace(/-PERP$/, "").replace(/\/USD$/, "");
}

function secondsToNextHourlyFunding(nowMs = Date.now()) {
  const nextHourMs = Math.ceil(nowMs / 3_600_000) * 3_600_000;
  const adjustedNextHourMs = nextHourMs === nowMs ? nowMs + 3_600_000 : nextHourMs;
  return Math.max(0, Math.ceil((adjustedNextHourMs - nowMs) / 1000));
}

function nextHourlyFundingIso(nowMs = Date.now()) {
  return new Date(nowMs + secondsToNextHourlyFunding(nowMs) * 1000).toISOString();
}

function numeric(value: string | number | undefined, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function depthUsd(levels: HyperliquidBookLevel[], limit: number) {
  return levels.slice(0, limit).reduce((sum, level) => sum + numeric(level.px) * numeric(level.sz), 0);
}

export function computeBookSkew(book: HyperliquidBook, depthLevels = 10) {
  const bidDepthUsd = depthUsd(book.levels[0] || [], depthLevels);
  const askDepthUsd = depthUsd(book.levels[1] || [], depthLevels);
  const ratio = askDepthUsd > 0 ? bidDepthUsd / askDepthUsd : 0;
  return {
    bid_depth_usd: Math.round(bidDepthUsd * 100) / 100,
    ask_depth_usd: Math.round(askDepthUsd * 100) / 100,
    ratio: Math.round(ratio * 10_000) / 10_000,
    direction: ratio > 1.05 ? "bid-heavy" : ratio < 0.95 ? "ask-heavy" : "balanced",
    source: `top-${depthLevels}-level-order-book-depth`,
  };
}

async function postHyperliquid<T>(env: RuntimeEnv, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(hyperliquidInfoUrl(env), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`hyperliquid info API returned ${response.status}`);
  }
  return await response.json() as T;
}

async function loadHyperliquidMarket(env: RuntimeEnv, market: string, depthLevels: number) {
  const normalized = normalizeMarket(market);
  const [metaAndCtxs, book] = await Promise.all([
    postHyperliquid<[HyperliquidMeta, HyperliquidAssetCtx[]]>(env, { type: "metaAndAssetCtxs" }),
    postHyperliquid<HyperliquidBook>(env, { type: "l2Book", coin: normalized }),
  ]);
  const [meta, assetCtxs] = metaAndCtxs;
  const assetIndex = meta.universe.findIndex((asset) => asset.name.toUpperCase() === normalized);
  if (assetIndex < 0) {
    throw new Error(`market ${normalized} not found on Hyperliquid`);
  }
  const ctx = assetCtxs[assetIndex] || {};
  const fundingRate = numeric(ctx.funding);
  const premium = numeric(ctx.premium);
  const markPrice = numeric(ctx.markPx);
  const openInterest = numeric(ctx.openInterest);
  const secondsToNext = secondsToNextHourlyFunding(book.time || Date.now());

  return {
    venue: "hyperliquid" as VenueId,
    market: normalized,
    funding_rate: fundingRate,
    funding_rate_percent: Math.round(fundingRate * 100 * 1_000_000) / 1_000_000,
    annualized_funding_percent: Math.round(fundingRate * 24 * 365 * 100 * 10_000) / 10_000,
    time_to_next_seconds: secondsToNext,
    next_funding_time: new Date((book.time || Date.now()) + secondsToNext * 1000).toISOString(),
    open_interest: openInterest,
    open_interest_usd: Math.round(openInterest * markPrice * 100) / 100,
    mark_price: markPrice,
    oracle_price: numeric(ctx.oraclePx),
    premium,
    skew: computeBookSkew(book, depthLevels),
    day_notional_volume_usd: numeric(ctx.dayNtlVlm),
    previous_day_price: numeric(ctx.prevDayPx),
    data_timestamp: new Date(book.time || Date.now()).toISOString(),
  };
}

export async function fetchPerpsFunding(input: z.infer<typeof inputSchema>, env: RuntimeEnv = runtimeEnv()) {
  const parsed = inputSchema.parse(input);
  const markets = [...new Set(parsed.markets.map(normalizeMarket))];
  const venues = new Set(parsed.venue_ids);
  const outputs = [];
  const errors = [];

  if (venues.has("hyperliquid")) {
    const results = await Promise.allSettled(
      markets.map((market) => loadHyperliquidMarket(env, market, parsed.depth_levels)),
    );
    for (let index = 0; index < results.length; index += 1) {
      const result = results[index];
      if (result.status === "fulfilled") {
        outputs.push(result.value);
      } else {
        errors.push({
          venue: "hyperliquid",
          market: markets[index],
          error: result.reason instanceof Error ? result.reason.message : String(result.reason),
        });
      }
    }
  }

  const maxAbsFunding = outputs.reduce((max, market) => Math.max(max, Math.abs(market.funding_rate)), 0);
  return {
    markets: outputs,
    errors,
    summary: {
      venue_count: parsed.venue_ids.length,
      market_count: outputs.length,
      max_abs_funding_rate: maxAbsFunding,
      next_tick_model: "Hyperliquid perps settle funding hourly.",
    },
    data_sources: {
      hyperliquid: hyperliquidInfoUrl(env),
      endpoints: ["metaAndAssetCtxs", "l2Book"],
    },
    confidence: outputs.length > 0 && errors.length === 0 ? 0.92 : outputs.length > 0 ? 0.7 : 0.15,
  };
}

export const testInternals = {
  nextHourlyFundingIso,
  secondsToNextHourlyFunding,
  normalizeMarket,
};

export function createPerpsFundingPulseApp(env: RuntimeEnv = runtimeEnv()) {
  const previousEnv = typeof process !== "undefined" ? process.env : undefined;
  if (previousEnv) {
    Object.assign(previousEnv, {
      ...(env.FACILITATOR_URL ? { FACILITATOR_URL: env.FACILITATOR_URL } : {}),
      ...(env.ADDRESS ? { ADDRESS: env.ADDRESS } : {}),
      ...(env.NETWORK ? { NETWORK: env.NETWORK } : {}),
      ...(env.DEFAULT_PRICE ? { DEFAULT_PRICE: env.DEFAULT_PRICE } : {}),
    });
  }

  const { app, addEntrypoint } = createAgentApp(
    {
      name: "perps-funding-pulse",
      version: "0.1.0",
      description: "Fetches live funding, open interest, next funding tick, and order-book skew for perps markets.",
    },
    {
      payments: paymentsFromEnv({ defaultPrice: env.DEFAULT_PRICE || "1000" }),
    },
  );

  addEntrypoint({
    key: "fetch-funding",
    description: "Fetch current perpetuals funding metrics for requested markets.",
    input: inputSchema,
    async handler({ input }) {
      const output = await fetchPerpsFunding(input, env);
      return {
        output,
        usage: {
          total_tokens: JSON.stringify(output).length,
        },
      };
    },
  });

  return app;
}

const app = createPerpsFundingPulseApp();

export default app;
