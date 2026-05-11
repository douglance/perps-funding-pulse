import { createPerpsFundingPulseApp } from "./index.js";

type WorkerEnv = Record<string, string | undefined>;

let app: ReturnType<typeof createPerpsFundingPulseApp> | undefined;
let appEnvKey: string | undefined;

export default {
  fetch(request: Request, env: WorkerEnv, ctx: never) {
    const envKey = [
      env.ADDRESS,
      env.NETWORK,
      env.DEFAULT_PRICE,
      env.FACILITATOR_URL,
      env.HYPERLIQUID_INFO_URL || "",
    ].join("|");

    if (!app || appEnvKey !== envKey) {
      app = createPerpsFundingPulseApp(env);
      appEnvKey = envKey;
    }

    return app.fetch(request, env, ctx);
  },
};
