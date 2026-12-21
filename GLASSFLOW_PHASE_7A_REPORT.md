# GLASSFLOW_PHASE_7A_REPORT.md

**Date:** 2026-12-21  
**Phase:** Phase 7A — Automation Skills Library + On-Demand Skill Runtime  
**Git Checkpoint (Pre-Phase 7A):** `f3d9275` (`feat: Phase 6 workflow recording and semantic normalization`)

---

## 1. Skill Runtime Architecture (`desktop/src/skills/runtime/`)

The On-Demand Skill Runtime ensures skills are discoverable by both the user and the AI Agent without preloading engines or leaving idle processes running:

- `skill-runtime-types.ts`: Defines `SkillDefinition`, `SkillUserPreferences`, `SkillRuntimeStatus` (`ready`, `starting`, `running`, `idle`, `stopping`, `error`), `SkillResourceClass` (`lightweight`, `standard`, `heavy`), `SkillExecutionRecord`, and `SkillRuntimeSnapshot`.
- `skill-runtime-registry.ts`: `SkillRuntimeRegistry` registers built-in capabilities (`native-screenshot`, `workflow-recorder`) alongside future capability placeholders (`paddleocr`, `tesseract`, `mineru`, `umi-ocr`, `sharex-reference`, `filee`, `public-apis-catalogue`, `openclaw`, `claw-code`) marked `installed: false` and never preloaded.
- `skill-runtime-state.ts`: `SkillRuntimeStateStore` persists user preferences (`enabled`, `agentActivationAllowed`, `autoActivate`, `idleTimeoutMs`) to `skills-preferences.json` so settings survive application restarts.
- `skill-runtime-policy.ts`: `SkillRuntimePolicy` enforces that disabled or uninstalled skills cannot start (and the AI Agent can never override a user-disabled skill) and rejects unsafe shell metacharacters in skill parameters.
- `skill-resource-policy.ts`: `SkillResourcePolicy` integrates directly with the existing `ResourceManager` (no duplicate ResourceManager), capping concurrent `heavy` jobs (`1` in `low-memory`, `2` in `balanced`, `3` in `performance`) and tightening `heavy` idle timeouts (`<= 60s`) in `low-memory` mode.
- `skill-process-manager.ts`: `SkillProcessManager` lazily initializes skill adapters, deduplicates concurrent start requests (`startingLocks`), tracks `activeJobs`, and recovers cleanly from startup/job failures.
- `skill-runtime-monitor.ts`: `SkillRuntimeMonitor` runs a bounded inactivity check **only while at least one skill is loaded**, stopping its interval automatically when all skills are unloaded (`stopIfIdle`).
- `skill-runtime-manager.ts`: Central coordinator integrating Registry, StateStore, Policy, ResourcePolicy, ProcessManager, Monitor, `ApprovalGate`, and `AuditLogger`.

---

## 2. Runtime Lifecycle

```text
[ready (unloaded)] --(startSkill: user/agent + enabled + installed)--> [starting]
   --> [idle] --(executeSkillJob)--> [running (activeJobs > 0)] --> [idle]
   --> (idleTimeoutMs elapsed & activeJobs == 0) OR (user stopSkill) --> [stopping] --> [ready]
   (startup/job error) --> [error] (recoverable on next startSkill)
```

- **Idle Timeout:** Default `120,000 ms` (120 seconds), configurable per skill (`5,000 ms` to `3,600,000 ms`).
- **Active Job Protection:** `sweepIdleSkills()` and `stopSkill(..., force=false)` never terminate a skill with `activeJobs > 0`.

---

## 3. Files Created & Modified

### Created
- `desktop/src/skills/runtime/skill-runtime-types.ts`
- `desktop/src/skills/runtime/skill-runtime-registry.ts`
- `desktop/src/skills/runtime/skill-runtime-state.ts`
- `desktop/src/skills/runtime/skill-runtime-policy.ts`
- `desktop/src/skills/runtime/skill-resource-policy.ts`
- `desktop/src/skills/runtime/skill-process-manager.ts`
- `desktop/src/skills/runtime/skill-runtime-monitor.ts`
- `desktop/src/skills/runtime/skill-runtime-manager.ts`
- `desktop/tests/skills/runtime-phase7a.test.ts`

### Modified
- `desktop/src/preload.ts` & `desktop/src/main.ts` — Added allowlisted `skills:runtime-list`, `skills:runtime-toggle`, `skills:runtime-start`, `skills:runtime-stop`, `skills:runtime-prefs`, `skills:runtime-discover` IPC handlers and `skillRuntimeManager.shutdown()` on `before-quit`.
- `desktop/renderer/index.html` — Upgraded **Skills** tab with filters (`All`, `Enabled`, `Disabled`, `Running`, `Available`, `Error`), skill cards showing `enabled | runtime status`, last-used timestamp, idle timeout, and `Enable/Disable`, `Start`, `Stop`, `Details` buttons while preserving Workflow Recording controls.

**Dependencies Added:** None.

---

## 4. Verification Results (`desktop/`)

- `npm run typecheck`: **Passed** (exit `0`).
- `npm run build`: **Passed** (exit `0`).
- `npm test`: **11/11 test files passed, 40/40 tests passed** (`3.03s`), including all 4 test groups in `tests/skills/runtime-phase7a.test.ts` and all 10 existing browser, AI, action-engine, recording, and security suites.
- **Resource Impact:** Zero external OCR/agent engines installed or preloaded; `SkillRuntimeMonitor` timer is inactive (`0` background timers) when no skill is loaded.

---

## 5. Rollback Instructions

To roll back Phase 7A to the Phase 6 checkpoint (`f3d9275`):

```powershell
git reset --hard f3d9275
```
