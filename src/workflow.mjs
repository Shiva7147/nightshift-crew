import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  agentStep,
  defineWorkflow,
  inputStep,
  outputStep,
  toolStep
} from "@future-agi/omega-core";
import { liveOrScripted } from "@future-agi/omega-core/testing";
import { createCheckpointSaver } from "./logger.mjs";
import { createNightShiftTools } from "./tools.mjs";

const PLANNER_TURNS = [
  (request) => {
    const prompt = request.messages.findLast((m) => m.role === "user")?.content ?? "";
    return {
      content:
        "Fix the reported code quality issues safely without breaking existing tests. " +
        "Use strict equality (===), remove unused variables, and keep changes minimal. Context: " +
        prompt.slice(0, 300)
    };
  }
];

const REPORTER_TURNS = [
  (request) => {
    const prompt = request.messages.findLast((m) => m.role === "user")?.content ?? "";
    return {
      content: `Overnight Night Shift cycle completed.\n\nDetails:\n${prompt}`
    };
  }
];

export function createModels() {
  const plannerModel = liveOrScripted({
    scripted: { id: "scripted-nightshift-planner", turns: PLANNER_TURNS },
    maxCalls: 1
  });
  const reporterModel = liveOrScripted({
    scripted: { id: "scripted-nightshift-reporter", turns: REPORTER_TURNS },
    maxCalls: 1
  });
  return { plannerModel, reporterModel };
}

export function plannerSpec(model) {
  return {
    id: "nightshift-planner",
    name: "Night Shift Planner",
    instructions:
      "Given scanned SonarQube/repository issues, write a concise, actionable prompt for Tirion to fix the issues safely.",
    model: model.id,
    tools: []
  };
}

export function reporterSpec(model) {
  return {
    id: "nightshift-reporter",
    name: "Night Shift Morning Reporter",
    instructions:
      "Write an honest, concise morning handover summary stating what was scanned, what Tirion fixed or could not fix, and the test/quality gate status.",
    model: model.id,
    tools: []
  };
}

export function buildNightShiftWorkflow({ plannerModel, reporterModel }) {
  return defineWorkflow({
    id: "nightshift-tech-debt-crew",
    name: "Night Shift Tech Debt Crew",
    steps: [
      inputStep(),
      toolStep("scan", "scan_sonarqube_and_repo", {
        arguments: { repoPath: "{{input.repoPath}}" },
        retry: { maxAttempts: 2, backoffMs: 50 }
      }),
      agentStep("plan", plannerSpec(plannerModel), {
        input:
          "Scanned {{nodes.scan.content.source}}: found {{nodes.scan.content.issueCount}} issue(s), " +
          "testsPassing={{nodes.scan.content.testsPassing}}. Issues: {{nodes.scan.content.issues}}"
      }),
      toolStep("fix", "apply_fix_with_tirion", {
        arguments: {
          fixPrompt: "{{nodes.plan.content}}",
          issueCount: "{{nodes.scan.content.issueCount}}"
        }
      }),
      toolStep("verify", "verify_quality_and_tests", {
        arguments: { applied: "{{nodes.fix.content.applied}}" }
      }),
      agentStep("summarize", reporterSpec(reporterModel), {
        input:
          "Source: {{nodes.scan.content.source}}; Scanned issues: {{nodes.scan.content.issueCount}}; " +
          "Tirion status: {{nodes.fix.content.mode}} ({{nodes.fix.content.summary}}); " +
          "Tests passed: {{nodes.verify.content.testsPassed}}; Quality gate: {{nodes.verify.content.qualityGate}}; " +
          "Remaining issues: {{nodes.verify.content.remainingIssues}}."
      }),
      toolStep("report", "write_morning_report", {
        arguments: {
          summary: "{{nodes.summarize.content}}",
          issueCount: "{{nodes.scan.content.issueCount}}",
          remainingIssues: "{{nodes.verify.content.remainingIssues}}",
          testsPassed: "{{nodes.verify.content.testsPassed}}",
          qualityGate: "{{nodes.verify.content.qualityGate}}"
        }
      }),
      outputStep("final", { inputFrom: "nodes.report.content" })
    ]
  }).workflow;
}

export function createNightShiftRunner({ runsDir, targetRepo, simulateHang = false }) {
  const models = createModels();
  const tools = new ToolRegistry();
  for (const def of createNightShiftTools({ runsDir, targetRepo, simulateHang })) {
    tools.register(def);
  }
  const providers = new ProviderRegistry().register(models.plannerModel).register(models.reporterModel);
  const runtime = new OmegaRuntime({ tools, providers });
  const runner = new AgentWorkflowRunner({
    runtime,
    agents: [plannerSpec(models.plannerModel), reporterSpec(models.reporterModel)],
    onEvent: createCheckpointSaver(runsDir)
  });
  return { runner, workflow: buildNightShiftWorkflow(models) };
}
