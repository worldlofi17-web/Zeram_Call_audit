import { PHASE_PRODUCTION_BUILD } from "next/constants";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" ||
      process.env.VERCEL === "1" ||
      process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return;

  const { startLocalWorker } = await import("./lib/local-worker");
  startLocalWorker();
}
