import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runPullThePlugTest } from "../src/crash-test.mjs";
import { runNightShiftCycle } from "../src/index.mjs";

test("pull-the-plug crash test resumes without repeating completed steps", async () => {
  const { ranAfterResume } = await runPullThePlugTest();
  assert.deepEqual(ranAfterResume, ["fix", "verify", "summarize", "report", "final"]);
});

test("full Night Shift cycle generates Morning Report in Markdown and HTML", async () => {
  const runsDir = mkdtempSync(join(tmpdir(), "nightshift-full-"));
  try {
    const result = await runNightShiftCycle({
      runsDir,
      targetRepo: resolve("sample-target"),
      resume: false,
      hang: false
    });
    assert.equal(result.status, "succeeded");
    assert.ok(existsSync(join(runsDir, "morning-report.md")));
    assert.ok(existsSync(join(runsDir, "morning-report.html")));
    assert.ok(existsSync(join(runsDir, "nightshift.log")));
  } finally {
    rmSync(runsDir, { recursive: true, force: true });
  }
});
