# GLASSFLOW_AI_AGENT_ARCHITECTURE.md

**Date:** 2026-12-21  
**Phase:** Phase 0 — Codebase Audit and Architecture  
**Target Directory:** `desktop/`  
**Baseline Status:** `npm run typecheck` (exit `0`), `npm run build` (exit `0`), `npm test` (**5/5 test files, 21/21 tests passed** in `1.26s`).

> [!NOTE]
> **Git Checkpoint Note:** `D:\hydra versions avatar\browser ai automate` is not yet initialized as a Git repository. Before beginning Phase 1 implementation, run `git init` and commit the current baseline as the rollback checkpoint.

---

## 1. Existing Observation & Browser Pipeline (Preserve)

The standalone GlassFlow Electron `45.8.2` browser in `desktop/` already provides a complete, tested observation and control foundation:

1. **Shell & Tab Isolation (`desktop/src/main.ts`, `desktop/src/preload.ts`, `desktop/src/browser/session-manager/session-manager.ts`):**
   - `BrowserWindow` loads `desktop/renderer/index.html` with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
   - `preload.ts` exposes `window.aiBrowser` via `contextBridge.exposeInMainWorld` with an explicit `ALLOWED_CHANNELS` `Set`.
   - Every `ipcMain.handle(...)` validates `event.senderFrame?.url` via `assertTrustedSender(e)` -> `isTrustedShellOrigin()`.
   - Remote tabs run as `WebContentsView` instances in `persist:glassflow-ai-browser` with **no preload script**, `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `validateNavigationUrl` / `isLocalPrivilegedUrl` guards.
2. **Observation Pipeline (`desktop/src/browser/`):**
   - `dom-reader/dom-reader.ts`: Extracts visible text, interactive elements, forms, tables, links, and metadata while stripping `script`, `style`, `noscript`, and sensitive fields (`password`, `hidden`, `cc-` payment fields).
   - `cdp/cdp-session-manager.ts` + `accessibility/ax-reader.ts`: Persistent `1.3` CDP debugger sessions per tab for `Accessibility.getFullAXTree` with detach recovery.
   - `visual-reader/visual-reader.ts`: `captureViewportBinary()` (`Uint8Array` PNG) and `captureViewportSnapshot()` (`dataUrl`), capped at 15 MB.
   - `observation/observation-cache.ts` + `observation/page-observer.ts`: Lightweight `MutationObserver` fingerprint probe + bounded LRU cache + `assessCompleteness()` (`complete`, `partial`, `incomplete_loading`, `login_required`, `unavailable`) + `detectStateChange()`.
3. **Action Engine & Resource Management:**
   - `action-engine/action-engine.ts`: Semantic-first locator resolution (`[data-testid]`, `role=...[name="..."]`, role+name scan, CSS fallback) for `click`, `type`, `select`, `scroll`, `wait`, `focus` with `StateChangeReport`.
   - `resource-manager/resource-manager.ts`: `balanced`, `performance`, and `low-memory` modes with idle tab suspension/restoration and protection for active, media, download, upload, and workflow tabs.
   - `session-manager/download-manager.ts`: Async `will-download` pause & explicit approval.
4. **Early Agent & Recorder Baseline (`desktop/src/agent/`, `desktop/src/skills/recorder/`):**
   - `context-engine.ts` (`buildAgentContext`, `answerPageQuestion`), `policy-engine.ts` (`AgentPolicyEngine`), `planner.ts` (`TaskPlanner`), `orchestrator.ts` (`AgentOrchestrator`), and `recorder.ts` (`WorkflowRecorder`) are already wired to `window.aiBrowser` and tested.

---

## 2. Proposed AI Agent Architecture

Upgrade the existing `desktop/src/agent/` and `desktop/src/renderer/` into the full **OBSERVE → UNDERSTAND → PLAN → APPROVE → EXECUTE → VERIFY** loop:

- **Primary Context Rule:** The agent operates strictly on the **currently active tab** (`activeTabId`) by default. Cross-tab context requires explicit user opt-in.
- **Fact vs. Inference Discipline:** `AgentPageContext` separates observed DOM/AX facts, inferred intent, and missing/unavailable content (`login_required`, `captcha_or_anti_bot`, `incomplete_loading`, `empty_body`).
- **Execution Bounds:** `AgentOrchestrator` enforces configurable limits for max actions per task, max retries, max execution duration, max model requests, and max page-context size, with pause/stop/retry controls.

---

## 3. AI Provider & Model Router (`desktop/src/ai/`)

Create `desktop/src/ai/` with a provider-independent `AIProvider` interface:

- **Modules:** `ai-types.ts`, `ai-provider.ts`, `ai-model-registry.ts`, `ai-router.ts`, `ai-request-builder.ts`, `ai-response-parser.ts`, `ai-context-manager.ts`, `ai-token-manager.ts`, `ai-fallback.ts`, `ai-settings.ts`, `ai-service.ts`.
- **OpenRouter (Preferred Initial Provider):**
  - OpenAI-compatible `/api/v1/chat/completions` + `/api/v1/models` refresh.
  - Streaming support, rate-limit/429 handling, usage tracking, and clear labeling of Free vs. Paid vs. Conditional-Free vs. Credits-Required models (never hardcoding a single free model).
- **Multi-Provider Adapters:**
  - Same `AIProvider` contract supports OpenRouter, Direct OpenAI-compatible endpoints, local endpoints (e.g. Ollama), and optional gateway adapters (LiteLLM, FreeRouter, Bifrost, Cloudflare AI Gateway, Vercel AI Gateway, TrueFoundry) after verifying each API/license.
- **Task-Based Routing:**
  - Route simpler tasks (`PAGE_UNDERSTANDING`, `PAGE_SUMMARIZATION`, `ELEMENT_IDENTIFICATION`) to smaller/faster models and reserve larger models for `ACTION_PLANNING`, `WORKFLOW_RECORDING`, and recovery.
- **Graceful Offline Fallback:**
  - When no AI provider key is configured or a provider is unreachable, the existing deterministic `answerPageQuestion()` and `TaskPlanner` continue functioning.

---

## 4. Browser Action Execution (`desktop/src/browser/action-engine/`)

- Extend `BrowserActionEngine` (without creating a second automation engine) to support:
  - `click`, `type`, `fill`, `select`, `scroll`, `focus`, `press_key`, `navigate`, `wait_for_element`, `wait_for_navigation`, `inspect_element`, `extract_text`, `screenshot`, `verify_state`.
- **Locator Hierarchy:**
  1. Accessible role + accessible name
  2. Associated `<label>` / form control
  3. Stable attributes (`data-testid`, `id`, `name`)
  4. Text with surrounding context
  5. CSS selector
  6. Coordinates only as a last resort
- **Pre-Click & Post-Action Verification:**
  - Verify target exists, is visible/enabled, observation is fresh, and no ambiguity exists (if ambiguous, ask the user). Re-observe after execution and verify expected state change.

---

## 5. Skill Recording, Library & Replay (`desktop/src/skills/`)

- **Modules:** `skill-types.ts`, `recorder/recorder.ts`, `skill-normalizer.ts`, `skill-manager.ts`, `skill-validator.ts`, `skill-runner.ts`, `skill-version-store.ts`.
- **Recording & Normalization:**
  - `WorkflowRecorder` captures only explicitly started sessions, redacts passwords/tokens/cookies/hidden sensitive fields, and `skill-normalizer.ts` converts raw events into semantic steps (role + accessible name + context).
- **Versioned Skill Storage & Editing:**
  - Skills stored as schema-validated versioned JSON (`name`, `description`, `domain`, `version`, `steps`, `preconditions`, `expectedOutcomes`, `requiredPermissions`, `history`).
  - Editable step table (`Step | Action | Target | Condition | Expected result`) with add, edit, delete, reorder, disable, test step, test skill, save version, and restore version.
  - **Self-Healing Rule:** AI never silently overwrites an approved skill; proposed repairs must be reviewed and approved by the user.

---

## 6. Security, Permissions & Prompt-Injection Defense (`desktop/src/security/`)

- **API Key Isolation:** Provider keys live exclusively in `SecretVault` (AES-256-GCM / OS `safeStorage`) in the main process — never in renderer JS, webpage JS, or logs.
- **Prompt-Injection Defense:**
  - System instructions and untrusted webpage content are strictly separated in `ai-request-builder.ts`.
  - AI outputs are parsed as strict structured action schemas (`ai-response-parser.ts`) — never arbitrary `executeJavaScript`.
  - Webpages cannot grant themselves permissions or trigger downloads/navigation outside `PermissionManager` + `ApprovalGate` + `DownloadManager`.
- **Mandatory Confirmation (`ApprovalGate`):**
  - Publishing social posts, sending emails/messages, deleting content, financial transactions, account/security changes, and modifying approved skills all require explicit user approval and are logged to `AuditLogger`.

---

## 7. Sidebar Integration (`desktop/renderer/index.html`)

Expand the right-hand sidebar from a single panel into 4 clean tabs beside the `WebContentsView` viewport:
1. **Page Observation:** Current URL, domain, title, freshness, interactive count, completeness status, raw `PageObservation` JSON.
2. **AI Agent:** Chat Q&A, quick actions (Summarize, Find Info, Explain Elements), proposed Action Plan, execution progress, pause/stop/retry, and approval prompts.
3. **Automation Skills:** Record/Pause/Stop controls, editable step table, test step/skill, version history & restore, and replay trigger.
4. **AI Models / Settings:** Provider selector (OpenRouter + compatible endpoints), encrypted API key entry/test/remove, model list (with Free/Paid badges), and task routing preferences.

---

## 8. Data Storage

- **Skills & Versions:** Local schema-validated JSON files under `app.getPath('userData')/skills/` (`<skillId>/v<N>.json` + `index.json`).
- **Secrets:** Encrypted via `SecretVault` (`safeStorage` key wrapping in Electron main process).
- **Audit Logs:** Asynchronous bounded JSONL queue in `app.getPath('userData')/logs/audit.jsonl`.

---

## 9. Testing Strategy (`desktop/tests/`)

Expand the existing Vitest suite (21/21 passing) phase-by-phase to cover all 24 acceptance areas:
- `tests/browser/`: `PageObserver`, `ActionEngine`, `CdpSessionManager`, `ObservationCache`, `ResourceManager`, `DownloadManager`, `Security` (already 17 tests).
- `tests/ai/`: Provider contract, OpenRouter model parsing/filtering, invalid key redaction, rate-limit/fallback routing, context size bounds, prompt-injection schema rejection.
- `tests/skills/`: Recording, secret redaction, semantic normalization, skill CRUD, version restore, replay, changed-layout recovery proposal, approval enforcement.
- Every phase runs `npm run typecheck`, `npm run build`, and `npm test` before advancing.

---

**Phase 0 Complete.** No existing code was modified. Awaiting your confirmation to begin **Phase 1 — AI Agent Sidebar**.
