# Night Shift Crew

Autonomous overnight tech-debt and quality-gate agent crew built with **Tirion** and **Omega** for the [WeMakeDevs Night Shift](https://www.wemakedevs.org/hackathons/nightshift) hackathon.

## What It Does

1. **Scanner (`scan_sonarqube_and_repo`)** — Fetches open issues from SonarQube Cloud (or falls back to local static checks when offline) and runs the target repo's test suite.
2. **Planner (`nightshift-planner` Omega agent)** — Prioritizes safe, high-impact issues and writes a scoped fix prompt.
3. **Fixer (`apply_fix_with_tirion`)** — Uses Omega's `CommandSubagentRunner` + `FileSubagentSessionStore` to invoke `tirion --prompt` in the target repo.
4. **Verifier (`verify_quality_and_tests`)** — Runs unit tests and checks the SonarQube Cloud quality gate.
5. **Morning Reporter (`nightshift-reporter` + `write_morning_report`)** — Generates an honest morning handover digest in `runs/morning-report.md` and `runs/morning-report.html`.

## Crash Safety & Logs

Every superstep is atomically checkpointed via `AgentWorkflowRunner`'s `onEvent` handler (`runs/checkpoint.json.tmp` -> `runs/checkpoint.json`) and logged with ISO timestamps to `runs/nightshift.log`.

## Setup

1. Install dependencies (Node.js `>= 22.18`):
   ```bash
   npm install
   ```
2. Configure environment variables (copy `.env.example` to `.env`):
   - `TARGET_REPO_PATH`: Path to the repository to maintain (defaults to `./sample-target`).
   - `OMEGA_LIVE_MODEL`: e.g. `openai:gpt-4o-mini` or `google:gemini-2.5-flash`.
   - `SONAR_TOKEN`, `SONAR_ORG`, `SONAR_PROJECT_KEY`: SonarQube Cloud credentials.
3. Authenticate Tirion (`tirion auth login`) and Omega (`omega setup`).

## Commands

- Run a single Night Shift cycle:
  ```bash
  npm start
  ```
- Resume from the last saved checkpoint:
  ```bash
  npm run resume
  ```
- Run the pull-the-plug crash/resume test:
  ```bash
  npm run test:crash
  ```
- Run the test suite:
  ```bash
  npm test
  ```
- Start the continuous unattended overnight scheduler (`>= 6h` run):
  ```bash
  npm run night-shift
  ```

## AI Tools Used

- **Tirion** (primary coding agent & headless CLI fixer)
- **Omega** (`@future-agi/omega-core`, `@future-agi/omega-sdk`, `@future-agi/omega-memory`)
