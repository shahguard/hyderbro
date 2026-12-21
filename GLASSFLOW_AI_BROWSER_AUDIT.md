# GLASSFLOW_AI_BROWSER_AUDIT.md

**Date:** 2026-12-19  
**Audited Repository:** `D:\hydra versions avatar\whatsapp web model\wacrm`  
**Active Workspace:** `D:\hydra versions avatar\browser ai automate` (currently empty except `.agent-cache`)  
**Product:** GlassFlow Browser (`wacrm` v0.8.0 + `glassflow-browser-desktop` v0.1.0)

> [!IMPORTANT]
> **Workspace Location Finding:** The existing GlassFlow Browser codebase resides at `D:\hydra versions avatar\whatsapp web model\wacrm`, whereas the currently opened workspace (`D:\hydra versions avatar\browser ai automate`) contains only `.agent-cache`. Per Phase 0 instructions, no existing files in `wacrm` were modified during this audit. Before Phase 1 implementation begins, confirm whether changes should target `D:\hydra versions avatar\whatsapp web model\wacrm` directly or whether the repository should be mirrored/opened there.

---

## 1. Existing Architecture

### 1.1 Desktop Shell (`desktop/`)
- **Runtime:** Electron `^45.8.2`, TypeScript `^5.8.3` (`CommonJS`, `ES2022`, `strict: true`), built to `desktop/dist/` via `npm run desktop:build`.
- **Window & Tab Model (`desktop/src/main.ts`, `desktop/src/tab-manager.ts`):**
  - Single `BrowserWindow` loading `process.env.GLASSFLOW_CRM_URL || 'http://localhost:3000/dashboard'`.
  - `BrowserTabManager` manages remote tabs as Electron `WebContentsView` instances attached to `mainWindow.contentView`, positioned dynamically via `ResizeObserver` bounds synced from `/browser`.
  - Keyboard shortcuts (`Ctrl/Cmd+T`, `Ctrl/Cmd+W`, `Ctrl/Cmd+R`) wired via `before-input-event`.
- **Session Handling:**
  - Remote tabs use `session.fromPartition('persist:glassflow-browser')`, isolated from system Chrome/Edge profiles and CRM local auth.
  - `will-download` listener prompts user confirmation (`dialog.showMessageBoxSync` + `dialog.showSaveDialogSync`) before saving files.
  - `clearBrowserData()` clears storage and cache for `persist:glassflow-browser`.
- **Preload & IPC Bridge (`desktop/src/preload.ts`, `desktop/src/main.ts`):**
  - `BrowserWindow` uses `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
  - `preload.ts` maintains an explicit `ALLOWED_CHANNELS` `Set` and exposes `window.glassflowBrowser` via `contextBridge.exposeInMainWorld`.
  - Every `ipcMain.handle(...)` call validates `event.senderFrame?.url` with `assertTrustedSender(e)` -> `isTrustedCrmOrigin()` (allows only `http(s)://localhost:3000` and `http(s)://127.0.0.1:3000`).
  - Remote `WebContentsView` tabs have **no preload script**, `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- **URL & Navigation Guards (`desktop/src/url-validator.ts`):**
  - `validateNavigationUrl()` allows only `http:` and `https:`; blocks `javascript:`, `data:`, `file:`, `vbscript:`, `chrome:`, `about:`.
  - `isLocalPrivilegedUrl()` blocks remote tabs from navigating or opening popups (`will-navigate`, `setWindowOpenHandler`, `navigate()`) to `localhost`, `127.0.0.1`, or `[::1]`.

### 1.2 Next.js Frontend & API (`src/`)
- **Stack:** Next.js `16.4.6` (App Router), React `19.2.4`, TypeScript `^6`, Tailwind CSS `v4`, shadcn/ui, `@xyflow/react`, `recharts`, `lucide-react`.
- **Browser Workspace (`src/app/(dashboard)/browser/page.tsx`):**
  - Sidebar entry (`Browser` -> `/browser`, `Globe` icon) in `src/components/layout/sidebar.tsx`.
  - Tab bar, address/navigation toolbar (back, forward, reload, home, HTTPS badge, zoom, clear data), `ResizeObserver` bounds sync, ordinary-browser fallback card, and collapsible side panel with tabs: `page`, `whatsapp`, `media`, `history`.
- **Ingestion & AI APIs (`src/app/api/glassflow/`):**
  - `POST /api/glassflow/browser-capture` (1 MB cap, Origin/CORS check, dedup, `capture_sessions` + `whatsapp_messages` insert, optional `qwen3:1.7b` project matching).
  - `POST /api/glassflow/browser-capture/media` (FormData upload, 25 MB cap, SHA-256 dedup, provenance tracking).
  - `GET /api/glassflow/browser-capture/history`, `POST /api/glassflow/ai/interpret`, `POST /api/glassflow/ocr`, plus existing CRM routes (`customers`, `daily-messages`, `projects`, `quotations`, `tasks`, `whatsapp/*`).

### 1.3 SQLite / libSQL Schema & Migrations (`src/lib/db/`)
- **Client:** `@libsql/client` (`^0.18.0`) targeting `file:./data/glassflow.db` (`WAL` mode + `PRAGMA foreign_keys = ON`) or Turso.
- **Migrations (`071`–`077`):**
  - `071_glassflow_core_crm.sql`: `accounts`, `profiles`, `customers`, `whatsapp_*` tables.
  - `072_glassflow_projects_quotations.sql`: `projects`, `quotations`, `project_tasks`, etc.
  - `073_glassflow_media_ai_ops.sql`: `images`, `documents`, `ai_extractions`, `processing_jobs`, `audit_logs`.
  - `074_message_project_matching.sql`: `project_id`, `match_status` on `whatsapp_messages`.
  - `075_whatsapp_multi_account_media.sql`: multi-account WhatsApp & media support.
  - `076_browser_connector_source.sql`: browser connector source metadata.
  - `077_capture_sessions_and_media_provenance.sql`: `capture_sessions` and `provenance` on `message_attachments`.

### 1.4 Existing WhatsApp Integration
- `desktop/src/whatsapp-adapter.ts` (`WHATSAPP_ADAPTER_VERSION = '2026-12-v1'`) and `desktop/src/whatsapp-capture.ts` (`WhatsAppCaptureController`) provide visible chat listing, visible message reading, historical scroll capture, sequential multi-chat capture, pause/resume/stop controls, media blob scanning, and stitched section screenshots.
- Must remain **completely intact** during all AI browser, skills, and social automation upgrades.

---

## 2. Completed vs. Missing Functionality

### Completed (Baseline Verified)
- Electron 45.8.2 shell with `WebContentsView` multi-tab management (`BROWSER-1`).
- `/browser` Next.js workspace, `ResizeObserver` bounds sync, basic `readActiveTab` text/headings/links/tables/images extraction, and `visible_viewport` PNG screenshot (`BROWSER-2`).
- WhatsApp Web DOM adapter, historical scroll, multi-chat capture (`BROWSER-3`).
- Media scan/blob capture, screenshot stitching, Windows.Media.Ocr integration, capture history (`BROWSER-4`).

### Missing Functionality (Target Architecture)
1. **`desktop/src/browser/` (Phase 1 — Browser Intelligence):**
   - `observation/`: Structured `PageObservation` builder (URL, domain, title, visible text, accessible elements, interactive elements, forms, tables, metadata, timestamp, completeness status, login-required & incomplete-load detection, dynamic content detection).
   - `dom-reader/`: Deep DOM structure, forms/inputs/buttons/tables/links extraction, scroll-and-inspect for long pages.
   - `accessibility/`: Accessibility tree inspection via Electron/Chromium CDP (`Accessibility.getFullAXTree`) and accessible-role element resolution.
   - `visual-reader/`: Controlled screenshot + visual region/OCR bridge.
   - `action-engine/`: Accessibility-first controlled interaction (click, type, select, upload, scroll, wait for navigation/state change) via Playwright CDP attach or `webContents.debugger`.
   - `session-manager/`: Extended multi-partition/profile-aware session lifecycle without breaking `persist:glassflow-browser`.
2. **`desktop/src/agent/`:**
   - `orchestrator/`, `planner/`, `context-engine/`, `policy-engine/`: Goal-to-step planning, context assembly from `PageObservation`, policy enforcement (approval gates, domain allowlists, rate limits).
3. **`desktop/src/skills/` (Phase 2 — Learnable Automation Skills):**
   - `recorder/`: Captures navigation, clicks, text entry, dropdowns, uploads, scrolls, transitions, element identity, before/after state, and success verification.
   - `compiler/`: Compiles recorded traces into structured skills (ID, name, description, platform/domain, version, steps, preconditions, variables, semantic locators, verification, retry, approval, recovery).
   - `registry/`, `executor/`, `validator/`, `versioning/`, `recovery/`: Skill CRUD, step/workflow execution (Demonstration, Guided, Execution modes), self-healing locator suggestions (never silently mutating approved skills), version snapshots/diff/restore.
   - **Frontend UI:** Editable step-by-step table (`Step ID | Order | Action | Target | Input | Condition | Verification | Retry | Approval | Enabled`) and controls in `/browser` or `/skills`.
4. **`desktop/src/social/` (Phase 3 — Social Media Manager):**
   - `adapters/{x,facebook,instagram}/`, `publishing/`, `comments/`, `mentions/`, `media/`, `account-manager/`: Official API-first adapters with controlled authenticated browser fallback and platform capability detector.
5. **`desktop/src/replies/`:**
   - `saved-replies/`, `contextual-engine/`, `approval-queue/`, `reply-validator/`: Context-aware draft generation from saved replies + conversation context, mandatory approval queue before sending.
6. **`desktop/src/security/`:**
   - `approval-gate/`, `secret-vault/`, `permissions/`, `audit/`: Pre-publish/pre-send approval enforcement, encrypted secret storage (`safeStorage` / existing `secrets:reencrypt` pattern), permission scopes, and persistent audit trail (`audit_logs`).
7. **`desktop/tests/{browser,skills,social,replies}/`:**
   - Unit and integration tests for all new subsystems.

---

## 3. Repository Compatibility & Proposed Integrations

- **Keep Existing Shell & Bridge:** Extend `desktop/src/main.ts` and `desktop/src/preload.ts` (`ALLOWED_CHANNELS`) rather than creating a second Electron app or separate browser binary.
- **Reuse `BrowserTabManager`:** Expose controlled `WebContentsView` handles (`webContents.debugger` / CDP endpoint) to `browser/observation`, `browser/accessibility`, and `browser/action-engine`.
- **Reuse SQLite/libSQL (`078+` migrations):** Add tables for `automation_skills`, `skill_versions`, `skill_runs`, `social_accounts`, `approval_queue`, and `saved_replies`, while reusing existing `audit_logs` (`073`) and `capture_sessions` (`077`).
- **Reuse `/browser` Workspace & Next.js App Router:** Add Skills, Social, Replies, and Approval Queue panels/routes using existing shadcn/ui, Tailwind v4, and `@dnd-kit/sortable` (already installed in root `package.json`).

---

## 4. Security Issues & Hardening Requirements

1. **Remote Page Isolation:** Remote `WebContentsView` tabs must never receive a preload script or `window.glassflowBrowser`. Any DOM/event recorder scripts injected during Demonstration mode must run in an isolated world or via CDP/main-process listeners without exposing privileged IPC.
2. **IPC & Origin Enforcement:** All new IPC channels in `desktop/src/preload.ts` must remain allowlisted in `ALLOWED_CHANNELS` and guarded by `assertTrustedSender(e)` in `desktop/src/main.ts`.
3. **Credential & Token Safety:** Social API tokens and session secrets must be stored encrypted (Electron `safeStorage` or app secret vault), never in plain-text SQLite columns or renderer `localStorage`.
4. **Mandatory Human Approval Gates:**
   - Publishing posts, sending replies/comments/DMs, and modifying approved publishing/sending skills must block at `security/approval-gate/` until explicit user confirmation.
   - `readActiveTab` / `dom-reader` must continue stripping `input[type="password"]`, `input[type="hidden"]`, and `cc-` payment fields.
5. **Auditability:** Every skill execution, self-healing proposal, approval decision, and social publish/reply action must write a structured entry to `audit_logs`.

---

## 5. RAM and CPU Considerations (8 GB RAM Target)

- **Avoid Spawning a Second Browser:** Do **not** launch a standalone Playwright Chromium binary alongside Electron. Instead, attach Playwright (`chromium.connectOverCDP`) or use Electron's built-in `webContents.debugger` (`1.3` CDP protocol) directly against the active `WebContentsView` when observation/action/recording is active, and detach when idle.
- **On-Demand Observation:** Only capture accessibility trees, DOM snapshots, and screenshots when requested by the user, recorder, or active agent step (never run continuous polling loops across background tabs).
- **Bounded Payloads:** Cap extracted DOM/accessibility node counts and screenshot sizes (preserving the existing 15 MB screenshot limit and 1 MB JSON capture cap).

---

## 6. Build & Test Baseline (Observed 2026-12-19)

| Command | Result | Notes |
| --- | --- | --- |
| `npm run desktop:build` | Passed (exit `0`) | Compiles `desktop/src/*.ts` -> `desktop/dist/` |
| `npm run typecheck` | Passed (exit `0`) | `tsc --noEmit` on root Next.js project |
| `npx vitest run src/lib/glassflow/__tests__/ src/lib/db/__tests__/database.test.ts` | 24/26 passed (5/7 files) | `database.test.ts`, `browser-stage3.test.ts`, `browser-stage4.test.ts`, `browser-url-validator.test.ts`, `whatsapp-stage4.test.ts` all passed. The 2 failures in `browser-stage2.test.ts` and `stage9-media-tabs.test.ts` were `ECONNREFUSED 127.0.0.1:3000` because the Next.js dev server was not running. |

---

## 7. Recommended Implementation Sequence

1. **Workspace Alignment:** Confirm target repo (`D:\hydra versions avatar\whatsapp web model\wacrm` vs. `D:\hydra versions avatar\browser ai automate`) and add `desktop/tests/` Vitest/Node test runner configuration.
2. **Phase 1 — `desktop/src/browser/`:** Implement `PageObservation`, `dom-reader`, `accessibility` (CDP `Accessibility.getFullAXTree`), `visual-reader`, `action-engine`, and `session-manager`, wired via `desktop/src/preload.ts` + `desktop/src/main.ts` without altering `whatsapp-adapter.ts`.
3. **Security Foundation — `desktop/src/security/`:** Implement `approval-gate`, `secret-vault`, `permissions`, and `audit` + DB migration `078`.
4. **Phase 2 — `desktop/src/skills/` + `desktop/src/agent/` + Skills UI:** Implement `recorder`, `compiler`, `registry`, `executor`, `validator`, `versioning`, `recovery`, agent planner/orchestrator, and the editable step-by-step Skills table in Next.js.
5. **Phase 3 — `desktop/src/social/` + `desktop/src/replies/`:** Implement capability detector, X/Facebook/Instagram adapters (API-first + controlled browser fallback), saved replies, contextual engine, and mandatory approval queue.
