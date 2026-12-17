import { resolve } from "node:path";
import { runNightShiftCycle } from "./index.mjs";
import { logLine, readCheckpoint } from "./logger.mjs";

const runsDir = resolve(process.env.NIGHTSHIFT_RUNS_DIR || "runs");
const targetRepo = resolve(process.env.TARGET_REPO_PATH || "sample-target");
const intervalMs = Number(process.env.NIGHTSHIFT_INTERVAL_MS || 900_000); // default: 15 minutes

let stopping = false;
process.on("SIGINT", () => {
  stopping = true;
  logLine(runsDir, "scheduler", "Received SIGINT; exiting cleanly after current step");
});

logLine(runsDir, "scheduler", "Night Shift unattended scheduler started", {
  intervalMs,
  targetRepo
});

while (!stopping) {
  const hasCheckpoint = Boolean(readCheckpoint(runsDir));
  try {
    await runNightShiftCycle({ runsDir, targetRepo, resume: hasCheckpoint, hang: false });
  } catch (err) {
    logLine(runsDir, "scheduler", "Cycle failed; will retry on next interval", {
      error: err instanceof Error ? err.message : String(err)
    });
  }

  if (stopping) break;
  logLine(runsDir, "scheduler", "Sleeping until next scheduled shift", { intervalMs });
  await new Promise((r) => setTimeout(r, intervalMs));
}
