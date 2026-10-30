# Releases 變更紀錄

---
## [1.2.0] - 2026-10-30

- **支援 Antigravity 2.x Hub Daemon (`agy`) 與 `daemon/hub_<port>.json` 快速探索**（相容 HTTPS/HTTP 雙協定與舊版 `language_server`）。
- **實作 SQLite (`conversation_summaries.db`) + gRPC-Web API (`SearchConversations` / `GetConversationMetadata`) 雙軌對話目錄合流**，解決 2.x 僅回傳記憶體中對話的問題，並自動排除無法讀取的舊版孤兒 `.pb` 檔。
- **支援 Subagent Cascade (`[<agent_name>]` 前綴、`Agent` 與 `Parent Cascade ID` 欄位)** 與 4 種 2.x 新增步驟型別（`GREP_SEARCH`、`ASK_QUESTION`、`BROWSER_SUBAGENT`、`ERROR_MESSAGE`）。
- **改進 `ag info` 儲存診斷與 Windows 使用者路徑匿名化**，並新增 7 項端到端自動化測試。

