# 01 — Hub Daemon Discovery & Storage Diagnostics (`ag info`)

**What to build:** Make `ag-export` discover and connect to the Antigravity 2.x **Hub Daemon (`agy`)** instantaneously via `daemon/hub_<port>.json` (supporting both HTTPS and HTTP ports) with a fallback to OS process scanning (`agy` and legacy `language_server`), and upgrade `ag info` to report **Summaries Database (`conversation_summaries.db`)** counts, active **Conversation Database (`.db`)** files, `.done` migration markers, **Legacy Implicit Conversation (`.pb`)** files, and running **Hub Daemon (`agy`)** instances.

**Blocked by:** None — can start immediately

**Status:** ready-for-agent

- [ ] Reads `daemon/hub_*.json` across configured Antigravity directories and verifies connectivity against `GetAllCascadeTrajectories` (trying HTTPS `httpsPort` first, then HTTP `httpPort`).
- [ ] Falls back to process discovery when daemon files are missing or stale, detecting both **Hub Daemon (`agy`)** (`--hub-port`, `--csrf_token`) and legacy `language_server` processes on Windows and macOS.
- [ ] `ag info` displays per-directory counts of **Conversation Database (`.db`)** files, **Summaries Database (`conversation_summaries.db`)** indexed rows, `.done` migration markers, and **Legacy Implicit Conversation (`.pb`)** files, plus discovered **Hub Daemon (`agy`)** / `language_server` endpoint details.
- [ ] Automated tests verify daemon JSON discovery, HTTP/HTTPS endpoint verification, and storage diagnostics against a temporary Antigravity directory and mock server.

