import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readCheckpoint } from "./logger.mjs";
import { createNightShiftRunner } from "./workflow.mjs";

export async function runPullThePlugTest() {
  const runsDir = mkdtempSync(join(tmpdir(), "nightshift-crash-"));
  const targetRepo = resolve("sample-target");

  try {
    console.log("[crash-test] Spawning Night Shift child with --simulate-hang-during-fix...");
    const child = spawn(process.execPath, [resolve("src/index.mjs"), "--simulate-hang-during-fix"], {
      env: { ...process.env, NIGHTSHIFT_RUNS_DIR: runsDir, TARGET_REPO_PATH: targetRepo },
      stdio: "inherit"
    });

    const exited = new Promise((res) => child.once("exit", (code, signal) => res({ code, signal })));

    const started = Date.now();
    let saved = null;
    while (Date.now() - started < 30_000) {
      saved = readCheckpoint(runsDir);
      if (saved?.checkpoint?.nextNodeIds?.includes("fix")) {
        break;
      }
      if (child.exitCode !== null) {
        throw new Error(`Child exited early with code ${child.exitCode}`);
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    assert.ok(saved?.checkpoint?.nextNodeIds?.includes("fix"), "Expected checkpoint right before 'fix'");
    console.log(`[crash-test] Killing child mid-job at superstep ${saved.checkpoint.superstep} (completed: ${saved.checkpoint.completedNodeIds.join(", ")})`);
    child.kill("SIGKILL");
    await exited;

    console.log("[crash-test] Resuming from saved checkpoint...");
    const { runner, workflow } = createNightShiftRunner({ runsDir, targetRepo, simulateHang: false });
    const resumed = await runner.resume(
      workflow,
      { input: saved.checkpoint.state.input },
      { checkpoint: saved.checkpoint }
    );

    const ranAfterResume = resumed.steps
      .filter((s) => s.superstep > saved.checkpoint.superstep)
      .map((s) => s.nodeId);

    console.log(`[crash-test] Resumed status=${resumed.status}; steps run after resume: ${ranAfterResume.join(", ")}`);
    assert.equal(resumed.status, "succeeded");
    assert.ok(!ranAfterResume.includes("scan"), "scan must NOT re-run after resume");
    assert.ok(!ranAfterResume.includes("plan"), "plan must NOT re-run after resume");
    assert.ok(ranAfterResume.includes("fix"), "fix must run after resume");
    assert.ok(ranAfterResume.includes("report"), "report must run after resume");

    console.log("[crash-test] PASS: Pull-the-plug test succeeded with zero duplicated steps.");
    return { saved, resumed, ranAfterResume };
  } finally {
    rmSync(runsDir, { recursive: true, force: true });
  }
}

if (import.meta.url === `file:///${process.argv[1].replaceAll("\\", "/")}`) {
  await runPullThePlugTest();
}
