import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
}

export function logLine(runsDir, agent, message, extra = undefined) {
  ensureDir(runsDir);
  const ts = new Date().toISOString();
  const suffix = extra === undefined ? "" : ` ${JSON.stringify(extra)}`;
  const line = `[${ts}] [${agent}] ${message}${suffix}`;
  appendFileSync(join(runsDir, "nightshift.log"), `${line}\n`, "utf8");
  console.log(line);
}

export function checkpointPath(runsDir) {
  return join(runsDir, "checkpoint.json");
}

export function readCheckpoint(runsDir) {
  const file = checkpointPath(runsDir);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8"));
}

export function clearCheckpoint(runsDir) {
  const file = checkpointPath(runsDir);
  if (existsSync(file)) {
    renameSync(file, join(runsDir, `checkpoint.completed-${Date.now()}.json`));
  }
}

export function createCheckpointSaver(runsDir) {
  ensureDir(runsDir);
  return (event) => {
    if (event.kind !== "workflow.checkpointed") return;
    const file = checkpointPath(runsDir);
    const tmp = `${file}.tmp`;
    writeFileSync(
      tmp,
      JSON.stringify({ workflowRunId: event.workflowRunId, checkpoint: event.checkpoint }, null, 2),
      "utf8"
    );
    renameSync(tmp, file);
    appendFileSync(
      join(runsDir, "checkpoints.jsonl"),
      `${JSON.stringify({
        ts: new Date().toISOString(),
        phase: event.checkpoint.phase,
        superstep: event.checkpoint.superstep,
        completed: event.checkpoint.completedNodeIds,
        next: event.checkpoint.nextNodeIds
      })}\n`,
      "utf8"
    );
    logLine(runsDir, "omega:checkpoint", "Saved atomic checkpoint", {
      superstep: event.checkpoint.superstep,
      next: event.checkpoint.nextNodeIds
    });
  };
}
