import { resolve } from "node:path";
import { clearCheckpoint, logLine, readCheckpoint } from "./logger.mjs";
import { createNightShiftRunner } from "./workflow.mjs";

const args = new Set(process.argv.slice(2));
const runsDir = resolve(process.env.NIGHTSHIFT_RUNS_DIR || "runs");
const targetRepo = resolve(process.env.TARGET_REPO_PATH || "sample-target");
const simulateHang = args.has("--simulate-hang-during-fix");
const resumeRequested = args.has("--resume");

export async function runNightShiftCycle({
  runsDir: customRunsDir = runsDir,
  targetRepo: customTargetRepo = targetRepo,
  resume = resumeRequested,
  hang = simulateHang
} = {}) {
  const { runner, workflow } = createNightShiftRunner({
    runsDir: customRunsDir,
    targetRepo: customTargetRepo,
    simulateHang: hang
  });

  const saved = resume ? readCheckpoint(customRunsDir) : null;
  let result;
  if (saved?.checkpoint) {
    logLine(customRunsDir, "orchestrator", "Resuming from saved checkpoint", {
      superstep: saved.checkpoint.superstep,
      completed: saved.checkpoint.completedNodeIds,
      next: saved.checkpoint.nextNodeIds
    });
    result = await runner.resume(
      workflow,
      { input: saved.checkpoint.state.input },
      { checkpoint: saved.checkpoint }
    );
  } else {
    logLine(customRunsDir, "orchestrator", "Starting new Night Shift cycle", {
      targetRepo: customTargetRepo
    });
    result = await runner.run(workflow, {
      input: { repoPath: customTargetRepo }
    });
  }

  clearCheckpoint(customRunsDir);
  logLine(customRunsDir, "orchestrator", "Night Shift cycle completed", {
    status: result.status,
    stepsRan: result.steps.map((s) => s.nodeId)
  });
  return result;
}

if (import.meta.url === `file:///${process.argv[1].replaceAll("\\", "/")}`) {
  await runNightShiftCycle();
}
