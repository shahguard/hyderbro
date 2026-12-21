# GLASSFLOW_DOWNLOAD_VPN_PHASE_0_AUDIT.md

**Date:** 2026-12-21  
**Phase:** Phase 0 — Repository and Dependency Audit (Download Manager + VPN Roadmap)  
**Policy:** Zero existing code modified during Phase 0.

---

## 1. Existing `desktop/` Baseline & Verified Capabilities

- **Runtime & Shell:** Electron `^45.8.2`, TypeScript `^5.8.3`, Vitest `^3.1.3`, `playwright-core` `^1.52.0`.
- **Existing Download Handling (`desktop/src/browser/session-manager/download-manager.ts`):**
  - `DownloadManager` intercepts `will-download`, pauses `DownloadItem` immediately, tracks `pending_approval` -> `approved` -> `in_progress` -> `completed` / `cancelled` / `failed`, exposes `approveDownload()`, `cancelDownload()`, `listDownloads()`, and `hasActiveDownloadForTab(tabId)`.
- **Existing Resource & Tab Protection (`desktop/src/browser/resource-manager/resource-manager.ts`):**
  - `ResourceManager` (`balanced`, `performance`, `low-memory` modes) calls `isTabProtected()` and **never** suspends tabs with `hasActiveDownload: true`.
- **Existing Security & IPC (`desktop/src/security/`, `desktop/src/main.ts`, `desktop/src/preload.ts`):**
  - `ApprovalGate`, `SecretVault` (AES-256-GCM), `PermissionManager`, and async `AuditLogger` (`sanitizeAuditDetails` scrubs secrets/tokens).
  - `preload.ts` allowlists IPC channels; `main.ts` enforces `assertTrustedSender(e)`.
- **Baseline Test & Build Report (Observed 2026-12-21):**
  - `npm run typecheck`: **Passed** (exit `0`).
  - `npm run build`: **Passed** (exit `0`).
  - `npm test`: **4/4 test files, 17/17 tests passed** (`1.20s`).
- **Git Checkpoint Status:**
  - `D:\hydra versions avatar\browser ai automate` is currently **not** a git repository (`fatal: not a git repository`). Before Phase 1 begins, initialize `git init` and commit the Phase 1A baseline as a rollback checkpoint.

---

## 2. External Repository & Tooling Evaluation

### 2.1 MDM / Prime Download Manager (PDM)
- **Findings:** No public `emizo59/Prime-Download-Manager` source repository with a documented Node/Electron API was found on GitHub. PDM is a desktop client + browser extension pair communicating over Chrome Native Messaging / local loopback. Open-source alternatives (e.g., Mister Download Manager) are commonly **GPL-3.0**.
- **Local Host Status:** No external MDM binary is installed on this Windows machine.
- **Integration Strategy:**
  - Build `DownloadEngineAdapter` + `MDMProcessManager` as an out-of-process adapter with explicit capability detection (`isAvailable()`), bounded process lifecycle, and **automatic fallback** to the existing Electron/Chromium `DownloadManager` (or native segmented HTTP engine in Phase 3) whenever MDM is unavailable or fails handoff.

### 2.2 Amnezia Client (`amnezia-vpn/amnezia-client`)
- **License:** **GPLv3** (Qt/C++ GUI-first desktop application).
- **Windows Integration Method:** Installs a privileged Windows service (`AmneziaVPN-service`) to manage virtual network adapters and tunnels (OpenVPN, WireGuard, AmneziaWG, Xray, Shadowsocks). `amnezia-client` is GUI-first and lacks a full headless CLI for scripted automation.
- **Local Host Status:** Not installed (`C:\Program Files\AmneziaVPN\AmneziaVPN.exe` not found; no `Amnezia*` Windows service running).
- **Integration Strategy:**
  - **Out-of-process only** (never link GPLv3 code into Electron). Detect installed Amnezia service/CLI or WireGuard/OpenVPN binaries at runtime; report capabilities honestly (`unavailable` if not installed) and never report `connected` unless the OS tunnel interface is verified active.

### 2.3 `hwdsl2/setup-ipsec-vpn`
- **License:** **CC BY-SA 3.0** (attribution to Lin Song + ShareAlike).
- **Role Confirmed:** **Linux VPN server provisioning script** (IPsec/L2TP, Cisco IPsec, IKEv2 on Ubuntu/Debian/RHEL/Alpine/etc.). Not a Windows client; keep strictly as an optional future VPS provisioning workflow.

---

## 3. Conflicts, Missing Dependencies & Windows Compatibility Issues

1. **No Git Repository Yet:** Must `git init` and commit baseline before Phase 1 edits.
2. **External Binaries Absent on Host:** Neither MDM nor AmneziaVPN is pre-installed on this Windows machine. Both subsystems must detect missing binaries gracefully and fall back cleanly (Chromium download engine for downloads; explicit `unavailable` capability state for VPN).
3. **GPLv3 Isolation:** Both `amnezia-client` and GPL-3.0 download managers must remain separate OS processes communicating via CLI/local IPC—never bundled/linked into GlassFlow's TypeScript codebase.
4. **Windows Privilege Elevation:** Creating/managing VPN tunnel interfaces on Windows requires an elevated Windows service (like `AmneziaVPN-service` or WireGuard's tunnel service). Electron's unprivileged renderer/main process cannot create kernel TUN/TAP adapters directly without a registered service or UAC-elevated helper.

---

## 4. Proposed Integration Architecture (Phase 1 Ready)

```text
GlassFlow Browser (WebContentsView)
  └── DownloadInterceptor (will-download -> pause -> ApprovalGate)
        └── DownloadService (unified state, queue, recovery, security)
              ├── DownloadEngineAdapter -> MDMProcessManager (separate process, when available)
              └── Chromium DownloadManager (reliable built-in fallback)
        └── AuditLogger (sanitized, no cookies/credentials logged)
```

**Phase 0 Acceptance:** No existing code was modified. Ready for **Phase 1 — Download Manager Engine** upon explicit instruction.
