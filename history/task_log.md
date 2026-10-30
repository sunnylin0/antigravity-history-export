# 任務紀錄 (Task Log)

---
## 2026-10-30 14:39 (v1.2.0 — Antigravity 2.x Hub Daemon 與 SQLite 歷史紀錄匯出支援)

### 目標與需求
1. 解決 Antigravity IDE 升級至 2.x (`lsVersion: 2.28.2+`) 後無法抓取 AI 歷史對話紀錄的問題。
2. 支援新版 **Hub Daemon (`agy`)** 背景程序與 `daemon/hub_<port>.json` 快速探索。
3. 支援新版 SQLite 儲存架構（`conversation_summaries.db` 與 `conversations/<id>.db`），並實作 SQLite + gRPC-Web API 雙軌整合目錄查詢。
4. 支援 **Subagent Cascade** 標題格式化（`[<agent_name>] <title || preview>`）與父子對話 Metadata 輸出。
5. 補齊 2.x 新增步驟型別（`GREP_SEARCH`、`ASK_QUESTION`、`BROWSER_SUBAGENT`、`ERROR_MESSAGE`）解析與 Windows 路徑匿名化。

### 驗收標準 (Acceptance Criteria)
- [x] `ag info` 能夠正確顯示 `conversation_summaries.db` 索引數、`.db` 對話檔數、`.done` 遷移標記、`.pb` 舊檔數，以及執行中的 `agy` Hub Daemon 實例資訊。
- [x] `ag list` 與 `ag export`（含 `--current`）能透過雙軌合流完整列出並匯出所有 2.x 歷史對話。
- [x] 自動化單元與整合測試（`src/discovery.test.ts`、`src/parser.test.ts`）全數通過。

