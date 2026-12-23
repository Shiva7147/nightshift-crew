<div align="center">

# Night Shift Crew

**Autonomous overnight tech-debt and quality-gate agent crew built with [Tirion](https://www.tirioncode.com/) and [Omega](https://github.com/future-agi/omega).**

[![SonarQube Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=Shiva7147_nightshift-crew&metric=alert_status)](https://sonarcloud.io/project/overview?id=Shiva7147_nightshift-crew)
[![Security Rating](https://sonarcloud.io/api/project_badges/measure?project=Shiva7147_nightshift-crew&metric=security_rating)](https://sonarcloud.io/project/overview?id=Shiva7147_nightshift-crew)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.18-1a7f37.svg)](package.json)

[Overview](#overview) · [Architecture](#architecture) · [Quickstart](#quickstart) · [Crash Recovery](#crash-recovery-pull-the-plug-test) · [Project Structure](#project-structure)

</div>

---

## Overview

`nightshift-crew` is built for the [WeMakeDevs Night Shift Hackathon](https://www.wemakedevs.org/hackathons/nightshift). It automates recurring repository maintenance while you sleep:

1. **Scans** open issues from SonarQube Cloud (with a local static-analysis fallback when offline) and runs the target repository's test suite.
2. **Plans** safe, scoped repairs using an Omega planner agent.
3. **Fixes** code issues by invoking `tirion --prompt` as a supervised CLI subagent inside an isolated sandbox.
4. **Verifies** that all unit tests and the SonarQube Cloud Quality Gate pass before reporting success.
5. **Reports** an honest morning summary in `runs/morning-report.md` and `runs/morning-report.html`, including any failures or skipped steps.

---

## Architecture

```mermaid
flowchart LR
    A[Scanner<br/>SonarQube + Tests] --> B[Planner<br/>Omega Agent]
    B --> C[Fixer<br/>tirion --prompt]
    C --> D[Verifier<br/>Tests + Quality Gate]
    D --> E[Morning Reporter<br/>MD + HTML Digest]
    A -. checkpoint .-> F[(runs/checkpoint.json)]
    B -. checkpoint .-> F
    C -. checkpoint .-> F
    D -. checkpoint .-> F
```

![Architecture Diagram](assets/architecture-diagram.png)

| Component | Responsibility | Implementation |
| :--- | :--- | :--- |
| **Workflow Engine** | Multi-step agent orchestration and superstep checkpointing | [`src/workflow.mjs`](src/workflow.mjs) |
| **Tool Suite** | SonarQube API scan, Tirion CLI runner, test verification, HTML/MD reporting | [`src/tools.mjs`](src/tools.mjs) |
| **Crash Checkpointer** | Atomic `.tmp` write + `renameSync` state persistence and ISO logging | [`src/logger.mjs`](src/logger.mjs) |
| **Unattended Scheduler** | Continuous overnight loop with automatic crash recovery | [`src/scheduler.mjs`](src/scheduler.mjs) |
| **Pull-the-Plug Test** | Automated `SIGKILL` mid-job crash and resume verification | [`src/crash-test.mjs`](src/crash-test.mjs) |

---

## Quickstart

### Prerequisites
* **Node.js** `>= 22.18`
* **Tirion CLI** installed and authenticated (`tirion auth login`)
* **Omega CLI** installed (`npm i -g @future-agi/omega` and `omega setup`)

### 1. Install Dependencies

```bash
git clone https://github.com/Shiva7147/nightshift-crew.git
cd nightshift-crew
npm install
```

### 2. Configure Environment

Copy `.env.example` to `.env` and fill in your target repo and credentials:

```bash
cp .env.example .env
```

| Variable | Description | Default |
| :--- | :--- | :--- |
| `TARGET_REPO_PATH` | Path to the repository to maintain | `./sample-target` |
| `SONAR_TOKEN` | SonarQube Cloud API token (optional for local fallback) | `""` |
| `SONAR_ORG` | SonarQube Cloud organization key | `""` |
| `SONAR_PROJECT_KEY` | SonarQube Cloud project key | `""` |
| `OMEGA_LIVE_MODEL` | Live model spec (e.g., `openai:gpt-4o-mini` or `google:gemini-2.5-flash`) | `""` |
| `NIGHTSHIFT_INTERVAL_MS` | Delay between unattended cycles in milliseconds | `900000` |

### 3. Run

```bash
# Run a single Night Shift cycle
npm start

# Resume an interrupted cycle from runs/checkpoint.json
npm run resume

# Run the continuous unattended overnight scheduler (6h+ run)
npm run night-shift

# Run the full test suite (includes the SIGKILL crash-resume test)
npm test
```

---

## Crash Recovery (Pull-the-Plug Test)

Every superstep in `AgentWorkflowRunner` triggers `createCheckpointSaver` in [`src/logger.mjs`](src/logger.mjs), which writes `runs/checkpoint.json.tmp` and atomically renames it to `runs/checkpoint.json`.

To verify crash safety, `npm run test:crash` spawns the workflow in a child process, sends `SIGKILL` mid-execution during the `fix` step, and resumes in a new process:

```text
[crash-test] Killing child mid-job at superstep 2 (completed: input, scan, plan)
[crash-test] Resuming from saved checkpoint...
[crash-test] Resumed status=succeeded; steps run after resume: fix, verify, summarize, report, final
[crash-test] PASS: Pull-the-plug test succeeded with zero duplicated steps.
```

---

## Project Structure

```text
nightshift-crew/
├── assets/                  # Architecture diagram & verification screenshots
├── runs/                    # Timestamped logs, checkpoints, and Morning Reports
├── sample-target/           # Sample Node.js service with unit tests & tech debt
├── src/
│   ├── crash-test.mjs       # Automated SIGKILL pull-the-plug verification
│   ├── index.mjs            # Single-cycle CLI entrypoint (--resume supported)
│   ├── logger.mjs           # Atomic checkpoint saver and ISO logger
│   ├── scheduler.mjs        # Continuous 6h+ unattended loop
│   ├── tools.mjs            # SonarQube, Tirion CLI, test runner, and reporter tools
│   └── workflow.mjs         # Omega AgentWorkflowRunner definition
├── tests/
│   └── workflow.test.mjs    # Node test suite
├── sonar-project.properties # SonarQube Cloud configuration
└── package.json
```

---

## Quality Gate & Verification

This repository is continuously analyzed on `main` via [SonarQube Cloud](https://sonarcloud.io/project/overview?id=Shiva7147_nightshift-crew):
* **Quality Gate:** Passed (`0` open issues across Security, Reliability, and Maintainability)
* **Unit & Crash Tests:** `npm test` (`2/2` passing)

---

## AI Tools Used

* **Tirion** (primary coding agent and headless CLI fixer via `tirion --prompt`)
* **Omega** (`@future-agi/omega-core`, `@future-agi/omega-sdk`, `@future-agi/omega-memory`)
