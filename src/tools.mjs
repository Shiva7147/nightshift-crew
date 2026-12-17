import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  CommandSubagentRunner,
  FileSubagentSessionStore,
  InMemoryTraceSink,
  LocalSandbox,
  createShellSubagentProfile,
  tool
} from "@future-agi/omega-core";
import { ensureDir, logLine } from "./logger.mjs";

function collectSourceFiles(dir, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "runs") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, acc);
    } else if (/\.(mjs|js|ts|tsx|py)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

function scanLocalRepo(targetRepo) {
  const issues = [];
  for (const file of collectSourceFiles(targetRepo)) {
    const rel = file.slice(targetRepo.length + 1).replaceAll("\\", "/");
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (/[^=!]==[^=]/.test(line) && !/==\s*null/.test(line)) {
        issues.push({
          key: `local-${rel}-${idx + 1}-eq`,
          rule: "javascript:S1440",
          severity: "MAJOR",
          file: rel,
          line: idx + 1,
          message: "Use strict equality '===' instead of '=='."
        });
      }
      if (/\bunused\w*\b/.test(line) && /\bconst\s+unused/.test(line)) {
        issues.push({
          key: `local-${rel}-${idx + 1}-unused`,
          rule: "javascript:S1481",
          severity: "MINOR",
          file: rel,
          line: idx + 1,
          message: "Remove unused local variable."
        });
      }
    });
  }
  return issues;
}

async function fetchSonarIssues(sonarOrg, projectKey, token) {
  const url = new URL("https://sonarcloud.io/api/issues/search");
  url.searchParams.set("componentKeys", projectKey);
  if (sonarOrg) url.searchParams.set("organization", sonarOrg);
  url.searchParams.set("resolved", "false");
  url.searchParams.set("ps", "10");

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) {
    throw new Error(`SonarQube API returned ${res.status}`);
  }
  const data = await res.json();
  return (data.issues ?? []).map((issue) => ({
    key: issue.key,
    rule: issue.rule,
    severity: issue.severity,
    file: issue.component?.split(":").pop() ?? "unknown",
    line: issue.line ?? 1,
    message: issue.message
  }));
}

export function createNightShiftTools({ runsDir, targetRepo, simulateHang = false }) {
  const resolvedTarget = resolve(targetRepo);

  const scanSonarQubeAndRepo = tool({
    name: "scan_sonarqube_and_repo",
    description: "Scan SonarQube Cloud (or local repo fallback) and run tests to collect open issues.",
    inputSchema: { repoPath: "string" },
    execute: async () => {
      logLine(runsDir, "scanner", "Starting SonarQube & repository scan", { targetRepo: resolvedTarget });
      const token = process.env.SONAR_TOKEN;
      const projectKey = process.env.SONAR_PROJECT_KEY;
      const sonarOrg = process.env.SONAR_ORG;

      let source = "local-static-scan";
      let issues = [];
      if (token && projectKey) {
        source = "sonarqube-cloud";
        issues = await fetchSonarIssues(sonarOrg, projectKey, token);
      } else {
        issues = scanLocalRepo(resolvedTarget);
      }

      const testRun = spawnSync("npm", ["test"], {
        cwd: resolvedTarget,
        shell: true,
        encoding: "utf8",
        timeout: 30_000
      });

      const result = {
        source,
        issueCount: issues.length,
        issues: issues.slice(0, 5),
        testsPassing: testRun.status === 0
      };
      logLine(runsDir, "scanner", "Scan complete", { source, issueCount: result.issueCount, testsPassing: result.testsPassing });
      return result;
    }
  });

  const applyFixWithTirion = tool({
    name: "apply_fix_with_tirion",
    description: "Invoke Tirion headless CLI via Omega CommandSubagentRunner to fix prioritized issues.",
    inputSchema: { fixPrompt: "string", issueCount: "number" },
    execute: async ({ fixPrompt, issueCount }) => {
      logLine(runsDir, "fixer", "Preparing Tirion subagent execution", { issueCount, simulateHang });
      if (simulateHang) {
        logLine(runsDir, "fixer", "Simulating hung Tirion worker for pull-the-plug crash test");
        await new Promise(() => setInterval(() => {}, 1_000));
      }

      if (issueCount === 0) {
        logLine(runsDir, "fixer", "No open issues to fix; skipping Tirion invocation");
        return { mode: "skipped", applied: false, summary: "No open issues found." };
      }

      const tirionBin = process.env.TIRION_BIN || "tirion";
      const store = new FileSubagentSessionStore(join(runsDir, "tirion-sessions.json"));
      const profile = createShellSubagentProfile({
        id: "tirion-fixer",
        name: "Tirion Coding Agent",
        command: tirionBin,
        args: ["--prompt", fixPrompt],
        timeoutMs: 120_000
      });

      const trace = new InMemoryTraceSink();
      const sandbox = new LocalSandbox({ mode: "local", root: resolvedTarget, inheritEnv: true });

      let status = "failed";
      let stdout = "";
      let stderr = "";

      try {
        const run = await new CommandSubagentRunner().run({
          task: fixPrompt,
          profile,
          sandbox,
          trace,
          parent: { agentId: "nightshift-fixer" }
        });
        status = run.status;
        stdout = run.stdout ?? "";
        stderr = run.stderr ?? "";
        await store.save({
          id: `tirion-${Date.now()}`,
          profileId: profile.id,
          status,
          createdAt: new Date().toISOString(),
          stdout: stdout.slice(0, 2000),
          stderr: stderr.slice(0, 1000)
        });
      } catch (err) {
        stderr = err instanceof Error ? err.message : String(err);
      }

      logLine(runsDir, "fixer", "Tirion execution finished", { status });
      return {
        mode: status === "completed" ? "tirion-cli" : "tirion-attempted",
        applied: status === "completed",
        status,
        summary: status === "completed" ? stdout.slice(0, 400) : `Tirion exited with status=${status}: ${stderr.slice(0, 300)}`
      };
    }
  });

  const verifyQualityAndTests = tool({
    name: "verify_quality_and_tests",
    description: "Run target repository tests and check SonarQube Cloud quality gate if configured.",
    inputSchema: { applied: "boolean" },
    execute: async ({ applied }) => {
      logLine(runsDir, "verifier", "Running verification suite", { applied });
      const testRun = spawnSync("npm", ["test"], {
        cwd: resolvedTarget,
        shell: true,
        encoding: "utf8",
        timeout: 30_000
      });

      let qualityGate = "not-configured";
      const token = process.env.SONAR_TOKEN;
      const projectKey = process.env.SONAR_PROJECT_KEY;
      if (token && projectKey) {
        const url = new URL("https://sonarcloud.io/api/qualitygates/project_status");
        url.searchParams.set("projectKey", projectKey);
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (res.ok) {
          const data = await res.json();
          qualityGate = data.projectStatus?.status ?? "UNKNOWN";
        } else {
          qualityGate = `ERROR_${res.status}`;
        }
      }

      const remainingIssues = scanLocalRepo(resolvedTarget).length;
      const passed = testRun.status === 0 && (qualityGate === "OK" || qualityGate === "not-configured");
      logLine(runsDir, "verifier", "Verification complete", {
        testsPassed: testRun.status === 0,
        qualityGate,
        remainingIssues
      });
      return {
        passed,
        testsPassed: testRun.status === 0,
        qualityGate,
        remainingIssues
      };
    }
  });

  const writeMorningReport = tool({
    name: "write_morning_report",
    description: "Write the Morning Report in Markdown and HTML to runs/.",
    inputSchema: {
      summary: "string",
      issueCount: "number",
      remainingIssues: "number",
      testsPassed: "boolean",
      qualityGate: "string"
    },
    execute: async ({ summary, issueCount, remainingIssues, testsPassed, qualityGate }) => {
      ensureDir(runsDir);
      const ts = new Date().toISOString();
      const mdPath = join(runsDir, "morning-report.md");
      const htmlPath = join(runsDir, "morning-report.html");

      const md = [
        "# Night Shift Morning Report",
        "",
        `- **Generated:** ${ts}`,
        `- **Target Repo:** \`${resolvedTarget}\``,
        `- **Issues Scanned:** ${issueCount}`,
        `- **Remaining Local Issues:** ${remainingIssues}`,
        `- **Tests Passing:** ${testsPassed ? "Yes" : "No"}`,
        `- **SonarQube Quality Gate:** ${qualityGate}`,
        "",
        "## Handover Summary",
        "",
        summary,
        ""
      ].join("\n");

      const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Night Shift Morning Report</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #fafafa; color: #18181b; margin: 40px auto; max-width: 760px; padding: 0 24px; line-height: 1.6; }
    h1 { font-weight: 600; font-size: 24px; margin-bottom: 8px; }
    .meta { color: #52525b; font-size: 14px; margin-bottom: 24px; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-bottom: 24px; }
    .card { background: #ffffff; border: 1px solid #e4e4e7; border-radius: 8px; padding: 16px; }
    .label { font-size: 12px; color: #71717a; }
    .value { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; margin-top: 4px; }
    .summary { background: #ffffff; border: 1px solid #e4e4e7; border-radius: 8px; padding: 20px; white-space: pre-wrap; }
  </style>
</head>
<body>
  <h1>Night Shift Morning Report</h1>
  <div class="meta">Generated ${ts} &middot; Target: ${resolvedTarget}</div>
  <div class="grid">
    <div class="card"><div class="label">Issues Scanned</div><div class="value">${issueCount}</div></div>
    <div class="card"><div class="label">Remaining Issues</div><div class="value">${remainingIssues}</div></div>
    <div class="card"><div class="label">Unit Tests</div><div class="value">${testsPassed ? "Passing" : "Failing"}</div></div>
    <div class="card"><div class="label">SonarQube Gate</div><div class="value">${qualityGate}</div></div>
  </div>
  <div class="summary">${summary.replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</div>
</body>
</html>
`;

      writeFileSync(mdPath, md, "utf8");
      writeFileSync(htmlPath, html, "utf8");
      logLine(runsDir, "reporter", "Morning report written", { mdPath, htmlPath });
      return { mdPath, htmlPath };
    }
  });

  return [scanSonarQubeAndRepo, applyFixWithTirion, verifyQualityAndTests, writeMorningReport];
}
