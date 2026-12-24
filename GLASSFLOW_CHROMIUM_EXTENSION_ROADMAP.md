# GlassFlow Browser — Chromium / Chrome Web Store Migration Roadmap (Phase 9)

## 1. Purpose
This document evaluates what would be required if GlassFlow later migrates from Electron `45.8.2` to achieve near-native Chrome Web Store one-click installation and full MV3 extension API parity. **No migration is performed in this phase.**

## 2. Architecture Comparison

| Dimension | Electron 45.8.2 (Current) | Chromium Fork (Direct) | Brave Core Fork | CEF / Custom Chromium Embedder |
|---|---|---|---|---|
| Extension API Completeness | Partial (`storage`, `scripting`, `content_scripts`, basic `tabs`) | **100% Native** | **100% Native** (+ Shields) | Partial–High (requires custom Chrome UI/toolbar wiring) |
| MV2 / MV3 Support | MV3 partial; MV2 limited | Full Chromium schedule | Full + extended MV2 support | Depends on Chromium branch |
| Service Workers | Supported | Full native | Full native | Supported |
| 1-Click CWS Installation | **Unsupported** (unpacked/ZIP only) | **Supported** (with CWS CRX flow) | **Supported** | Requires custom CWS component wiring |
| Maintenance Burden | **Low** (npm `electron` upgrades) | **Very High** (C++ patches, rebases) | **High** (Brave Core rebase) | **Medium–High** (C++/GN build) |
| Windows x64 Packaging | **Simple** (`electron-builder`) | Complex (`mini_installer`, Omaha/Sparkle) | Complex | Medium |
| RAM & CPU Overhead (8 GB target) | ~180–350 MB idle; managed by `ResourceManager` | Similar Chromium multi-process baseline | Similar + native Rust Shields | Similar |
| Migration Cost | **Zero** (already built) | **Very High** (months of C++ engineering) | **High** | **Medium–High** |
| Reuse of GlassFlow AI & Rust Shields | **100% Reused** (TypeScript + N-API `adblock-rust`) | Must bridge C++ IPC to Node/sidecar or rewrite UI in WebUI | Reuses `adblock-rust`, must re-host AI Agent | Must re-host AI Agent & Settings |

## 3. Recommended Path
1. **Near-Term (Current)**: Stay on Electron `45.8.2` with GlassFlow's `ExtensionManager` (unpacked folders, validated `.zip` packages, `chromewebstore.google.com` discovery, honest compatibility badges, and `adblock-rust` native Shields).
2. **Commercial Milestone (Future)**: If 1-click Chrome Web Store installation for arbitrary extensions becomes mandatory, evaluate **Brave Core** or a **Chromium WebUI** shell that preserves GlassFlow's `adblock-rust` engine and hosts the AI Agent via an isolated local service/WebUI bridge.
