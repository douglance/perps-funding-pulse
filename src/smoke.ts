import app, { computeBookSkew, testInternals } from "./index.js";

const response = await app.request("/health");
if (!response.ok) {
  throw new Error(`health failed: ${response.status}`);
}

const manifest = await app.request("/.well-known/agent.json");
if (!manifest.ok) {
  throw new Error(`manifest failed: ${manifest.status}`);
}

const body = await manifest.json() as any;
if (!JSON.stringify(body).includes("fetch-funding")) {
  throw new Error("manifest missing fetch-funding entrypoint");
}

const nextTickSeconds = testInternals.secondsToNextHourlyFunding(Date.parse("2026-05-11T15:30:00.000Z"));
if (nextTickSeconds !== 1800) {
  throw new Error(`unexpected next funding tick seconds: ${nextTickSeconds}`);
}

const normalized = testInternals.normalizeMarket("eth-perp");
if (normalized !== "ETH") {
  throw new Error(`unexpected normalized market: ${normalized}`);
}

const skew = computeBookSkew({
  coin: "BTC",
  time: Date.parse("2026-05-11T15:30:00.000Z"),
  levels: [
    [{ px: "100", sz: "2" }, { px: "99", sz: "1" }],
    [{ px: "101", sz: "1" }, { px: "102", sz: "1" }],
  ],
}, 2);

if (skew.direction !== "bid-heavy" || skew.ratio <= 1) {
  throw new Error(`unexpected skew calculation: ${JSON.stringify(skew)}`);
}

console.log("smoke ok: health + manifest + funding tick + book skew coverage");
