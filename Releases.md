# Releases 變更紀錄

## [1.1.0] - 2026-05-27

### 修正與新增功能
- **支援 Antigravity IDE 目錄對接**：
  - 新增對新版 `antigravity-ide` 目錄 (`~/.gemini/antigravity-ide`) 的讀取支援，同時保留舊版 `antigravity` 目錄的相容性。
  - 將硬編碼的單一目錄，升級為多目錄 `AG_DIRS` 遍歷搜集機制。
- **對話合流 (Merge Conversations)**：
  - 重構 `gatherConversations` 函式，自動遍歷所有潛在的新舊對話儲存路徑，合併並去重對話 ID。
  - 自動跨新舊目錄讀取物理檔案以獲取對話最後修改時間。
- **改進 info 診斷指令**：
  - 重構 `ag info` 指令，遍歷顯示每個已探索儲存目錄的個別對話數量（Active 與 Archived），並列印大總計（Grand Total）。

---

## [1.2.0] - 2026-10-30

### 修正與新增功能
- **支援 Antigravity 2.x Hub Daemon (`agy`) 連線探索**：
  - 新增 `discoverDaemonFiles`，優先讀取 `~/.gemini/antigravity/daemon/hub_<port>.json`，毫秒級取得 `pid`、`httpsPort`、`httpPort`、`lsVersion` 與 `csrfToken`，並支援 HTTPS 與 HTTP 雙協定連線。
  - 擴充進程掃描（`discoverLanguageServers` 與 `parseProcessCommandLine`），同時支援新版 `agy --hub`（`--hub-port`、`--csrf_token`）與舊版 `language_server` 程序。
- **雙軌對話目錄合流（Hybrid Cascade Catalog Discovery）**：
  - 針對 Antigravity 2.x `GetAllCascadeTrajectories` 僅回傳記憶體中對話的特性，優先以唯讀模式查詢 `~/.gemini/antigravity/conversation_summaries.db`（SQLite `conversation_summaries` 表），瞬間載入完整歷史對話索引、`workspace_uris`、步驟數與時間戳。
  - 合併實體 `conversations/*.db` 檔案與 API 結果，當 SQLite 缺漏時自動 Fallback 至 `SearchConversations` 與 `GetConversationMetadata` RPC，並在 2.x 環境自動排除無法解密的舊版孤兒 `.pb` 檔。
- **支援 Subagent Cascade 階層與 2.x 新增步驟型別**：
  - 自動將子代理對話標題格式化為 `[<agent_name>] <title || preview>`，並在 Markdown 標頭與 JSON 紀錄中輸出 `Agent` 與 `Parent Cascade ID`。
  - 於 `src/parser.ts` 新增解析 `CORTEX_STEP_TYPE_GREP_SEARCH`、`CORTEX_STEP_TYPE_ASK_QUESTION`、`CORTEX_STEP_TYPE_BROWSER_SUBAGENT` 與 `CORTEX_STEP_TYPE_ERROR_MESSAGE`。
- **改進 `ag info` 儲存診斷與 Windows 路徑匿名化**：
  - `ag info` 明確區分顯示 `Summaries DB`、`Active Conversation DBs (.db)`、`Migrated Markers (.done)` 與 `Legacy Conversations (.pb)`。
  - 修正 `src/redactor.ts` 對 Windows 使用者路徑（`C:\Users\<username>`、`file:///c:/Users/<username>`）的匿名化支援。
