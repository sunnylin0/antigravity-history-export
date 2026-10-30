# ag-export

從本機 Antigravity 執行環境與儲存層探索、提取、解析並匿名化匯出 AI 對話紀錄的工具。

## Language

**Hub Daemon (`agy`)**:
Antigravity 2.x 負責管理對話狀態、執行代理並提供本地 gRPC-Web API 的背景程序（取代舊版 `language_server`），啟動資訊記錄於 `~/.gemini/antigravity/daemon/hub_<port>.json`。
_Avoid_: LanguageServer (指稱新版程序時), backend server

**Cascade**:
單一 AI 對話階段（Conversation）及其完整的步驟軌跡（Trajectory），以 UUID (`cascadeId` / `conversationId`) 唯一識別。
_Avoid_: Thread, chat session

**Subagent Cascade**:
由父 Cascade 衍生出的子代理對話，具備 `parent_conversation_id`、`agent_name` 與 `nesting_depth > 0`，其標題通常儲存在 `preview` 欄位而非 `title`。
_Avoid_: Child thread, sub-chat

**Conversation Database (`.db`)**:
Antigravity 2.x 儲存單一 Cascade 步驟與中繼資料的 SQLite 檔案（位於 `conversations/<id>.db`），取代舊版加密 Protobuf (`.pb`)。
_Avoid_: Protobuf file, `.pb` (指稱新版對話檔時)

**Summaries Database (`conversation_summaries.db`)**:
位於 `~/.gemini/antigravity/conversation_summaries.db` 的全域 SQLite 索引庫，記錄所有已知 Cascade 的標題 (`title`)、預覽 (`preview`)、步驟數 (`step_count`)、修改時間與所屬工作區 (`workspace_uris`)。
_Avoid_: Index file, cache db

**Legacy Implicit Conversation (`.pb`)**:
舊版 Antigravity 超過 100 筆上限後移至 `implicit/*.pb` 的封存加密對話檔，新版 Hub Daemon 已不再讀取此格式。
_Avoid_: Archived DB
