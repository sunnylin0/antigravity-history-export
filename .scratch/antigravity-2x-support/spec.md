# Antigravity 2.x Hub Daemon & SQLite History Export Support

Status: `ready-for-agent`

## Problem Statement

After upgrading Antigravity IDE to 2.x (`lsVersion: 2.28.2+`), users can no longer discover, list, monitor, or export their AI conversation history (`ag list`, `ag export`, `ag info`, `ag monitor` all fail or return zero results).

Specifically:
1. **Endpoint Discovery Failure**: Antigravity 2.x replaced the `language_server*` background binary with the **Hub Daemon (`agy`)** (`agy.exe --hub`), causing process discovery to report no running instances.
2. **Storage Migration (`.pb` to `.db`)**: Active and migrated conversations are now stored as per-conversation SQLite databases (**Conversation Database (`.db`)**) under `~/.gemini/antigravity/conversations/<id>.db`, while `~/.gemini/antigravity-ide/` only retains `.done` migration markers and unreadable **Legacy Implicit Conversation (`.pb`)** files.
3. **Lazy In-Memory API Behavior**: Calling `GetAllCascadeTrajectories` on the **Hub Daemon (`agy`)** only returns the 1–2 **Cascades** currently loaded in memory rather than the full historical catalog.
4. **Subagent Cascades & New Step Types**: **Subagent Cascades** store their human-readable title in `preview` rather than `title`, and 2.x introduces new step types (`CORTEX_STEP_TYPE_GREP_SEARCH`, `CORTEX_STEP_TYPE_ASK_QUESTION`, `CORTEX_STEP_TYPE_BROWSER_SUBAGENT`, `CORTEX_STEP_TYPE_ERROR_MESSAGE`) that are silently dropped during parsing.

## Solution

Upgrade `ag-export` to natively support Antigravity 2.x while preserving backward compatibility with legacy 1.x setups (per `ADR-0001`):
1. **Fast Hub Daemon Discovery**: Read `~/.gemini/antigravity/daemon/hub_<port>.json` first to instantaneously obtain `pid`, `httpsPort`, `httpPort`, and `csrfToken`. Fall back to process scanning that detects both **Hub Daemon (`agy`)** (`--hub-port` / `--csrf_token`) and legacy `language_server` processes.
2. **Hybrid Cascade Catalog Discovery**: Combine the **Summaries Database (`conversation_summaries.db`)** (via built-in `node:sqlite`), physical **Conversation Database (`.db`)** files, and **Hub Daemon (`agy`)** gRPC-Web APIs (`GetAllCascadeTrajectories`, `SearchConversations`, and `GetConversationMetadata`) to assemble the complete **Cascade** catalog with workspace metadata, timestamps, step counts, and **Subagent Cascade** lineage.
3. **Subagent Cascade & Title Normalization**: Use `title || preview` for **Cascade** titles, prefix **Subagent Cascades** with `[<agent_name>]`, and include `Parent Cascade ID` and `Agent Name` in exported Markdown/JSON metadata.
4. **Storage Diagnostics & Legacy Filtering**: Update `ag info` to separately report active **Conversation Databases (`.db`)**, indexed entries in the **Summaries Database (`conversation_summaries.db`)**, `.done` migration markers, and **Legacy Implicit Conversations (`.pb`)**, while excluding unreadable orphan `.pb` files from active export runs.
5. **Extended Step Parsing**: Parse the new 2.x step types (`GREP_SEARCH`, `ASK_QUESTION`, `BROWSER_SUBAGENT`, `ERROR_MESSAGE`) into structured tool/assistant messages.

## User Stories

1. As an Antigravity 2.x user, I want `ag-export` to automatically connect to the running **Hub Daemon (`agy`)** via `daemon/hub_<port>.json`, so that commands start instantaneously without slow process and `netstat` scans.
2. As an Antigravity user whose daemon JSON file is stale or missing, I want `ag-export` to fall back to scanning running `agy` and `language_server` processes and probing their ports, so that connection still succeeds reliably across Windows and macOS.
3. As an Antigravity 2.x user, I want `ag-export` to support both HTTPS (`httpsPort`) and HTTP (`httpPort`) local gRPC-Web calls on the **Hub Daemon (`agy`)**, so that local API communication works even if TLS or port bindings vary.
4. As an Antigravity 2.x user, I want `ag list` and `ag export` to read the **Summaries Database (`conversation_summaries.db`)** first, so that all my historical **Cascades** (not just the 1–2 currently loaded in memory) are discovered immediately with their full workspace URIs and step counts.
5. As an Antigravity user running on a Node.js runtime without `node:sqlite` or with an unindexed **Conversation Database (`.db`)**, I want `ag-export` to fall back to `SearchConversations` and `GetConversationMetadata` RPCs alongside scanning `conversations/*.db`, so that no **Cascade** is ever missed.
6. As a developer working in a specific repository, I want `ag list --current` and `ag export --current` to accurately match my current working directory against `workspace_uris` from the **Summaries Database (`conversation_summaries.db`)** or `GetConversationMetadata`, so that only **Cascades** belonging to the current project are exported.
7. As a user of `/teamwork` and subagents, I want **Subagent Cascades** (where `title` is empty and the topic is stored in `preview`) to use `preview` as their title and be prefixed with `[<agent_name>]` (e.g., `[PM] Project Management And Planning`), so that exported files are clearly named instead of `[unindexed]`.
8. As a user reviewing exported multi-agent conversations, I want exported Markdown headers and JSON records for **Subagent Cascades** to display `Agent Name` and `Parent Cascade ID`, so that I can trace parent-child **Cascade** relationships.
9. As a user with migrated storage in `~/.gemini/antigravity-ide/`, I want `ag-export` to deduplicate **Cascades** across `~/.gemini/antigravity` and `~/.gemini/antigravity-ide` and skip unreadable **Legacy Implicit Conversation (`.pb`)** orphans that return 0 steps, so that my export is clean and free of empty files.
10. As a user running `ag info`, I want a clear breakdown of **Summaries Database (`conversation_summaries.db`)** count, **Conversation Database (`.db`)** files, `.done` migrated markers, **Legacy Implicit Conversation (`.pb`)** files, and running **Hub Daemon (`agy`)** instances (showing PID, HTTP/HTTPS ports, and version), so that I can diagnose my local storage state at a glance.
11. As a user reviewing exported transcripts, I want `CORTEX_STEP_TYPE_GREP_SEARCH`, `CORTEX_STEP_TYPE_ASK_QUESTION`, `CORTEX_STEP_TYPE_BROWSER_SUBAGENT`, and `CORTEX_STEP_TYPE_ERROR_MESSAGE` steps to be parsed and formatted cleanly, so that grep searches, interactive questions, browser subagent actions, and step errors are preserved in my history.
12. As a user running `ag monitor`, I want the monitor loop to connect to the **Hub Daemon (`agy`)** and watch the most recently modified **Cascade** for `CORTEX_STEP_STATUS_WAITING` permission prompts, so that sound alerts work in Antigravity 2.x.

## Implementation Decisions

- **Endpoint Discovery Module**:
  - Introduce daemon file discovery that inspects `daemon/hub_*.json` inside configured Antigravity directories. Each JSON provides `{ pid, httpsPort, httpPort, lsVersion, csrfToken }`.
  - Verify each candidate endpoint by calling `GetAllCascadeTrajectories` (trying `httpsPort` over HTTPS first, then `httpPort` over HTTP).
  - Update process fallback discovery on Windows (`Get-CimInstance Win32_Process`) and macOS (`pgrep`) to match both `agy` (`--hub`) and `language_server*`. Extract `--csrf_token` and `--hub-port` directly from the command line when present, plus any listening TCP ports discovered via `netstat` / `lsof`.
- **API Client Module**:
  - Support an endpoint descriptor or protocol toggle (`https` on `httpsPort` vs `http` on `httpPort`).
  - Add RPC wrappers for:
    - `SearchConversations`: returns `{ results: [{ cascadeId, title, workspaceName, snippet, lastModifiedTime }] }`.
    - `GetConversationMetadata`: accepts `{ conversationId }`, returns `{ metadata: { workspaces, createdAt, rootConversationId, ... }, numSteps, trajectoryId }`.
  - Ensure `getTrajectorySteps` requests `startIndex: 0, endIndex: Math.max(stepCount + 50, 1000)` so **Cascades** with inaccurate or zero cached `stepCount` still retrieve all steps.
- **Hybrid Catalog Discovery (`gatherConversations`)**:
  - Normalise every **Cascade** entry into a canonical internal shape:
    ```ts
    interface CascadeCatalogEntry {
      cascade_id: string;
      title: string;
      step_count: number;
      metadata: {
        title?: string;
        preview?: string;
        stepCount?: number;
        status?: string;
        createdTime?: string;
        lastModifiedTime?: string;
        workspaces?: Array<{ workspaceFolderAbsoluteUri: string }>;
        agentName?: string;
        parentConversationId?: string;
        nestingDepth?: number;
        sourceFormat?: "db" | "pb" | "api";
      };
    }
    ```
  - **Source 1 — Summaries Database (`conversation_summaries.db`)**: Dynamically import `node:sqlite` (`DatabaseSync` in read-only mode) to query `SELECT conversation_id, title, preview, step_count, last_modified_time, workspace_uris, status, project_id, agent_name, parent_conversation_id, nesting_depth, last_user_input_time FROM conversation_summaries`. Parse `workspace_uris` (JSON string array of URIs) into `workspaces: [{ workspaceFolderAbsoluteUri }]` and normalize timestamps (`YYYY-MM-DD HH:mm:ss...+00:00` $\rightarrow$ ISO 8601).
  - **Source 2 — Active API & Search API**: Merge results from `GetAllCascadeTrajectories` (active in-memory **Cascades**) and, if SQLite is unavailable or missing entries, `SearchConversations`.
  - **Source 3 — Physical Filesystem Scan**: Scan `conversations/*.db` across Antigravity directories. Only include legacy `.pb` files if a legacy `language_server` is running or if the `.pb` ID is confirmed loadable; ignore `.done`, `.db-shm`, and `.db-wal` files.
  - **On-Demand Metadata Hydration**: If a discovered `.db` **Cascade** lacks `workspaces` (e.g., not yet in `conversation_summaries.db` or `node:sqlite` unavailable) and `--current` filtering or export is requested, call `GetConversationMetadata({ conversationId })` to hydrate `workspaces`, `createdTime`, and `stepCount`.
  - **Title & Subagent Formatting**: Compute base title as `rawTitle || preview || ""`. If `agentName` is present, format title as `[${agentName}] ${baseTitle || cascadeId.slice(0, 8)}`.
- **Parser & Formatter Updates**:
  - Extend step parser to handle:
    - `CORTEX_STEP_TYPE_GREP_SEARCH`: extract query/pattern and target path into a `grep_search` tool message.
    - `CORTEX_STEP_TYPE_ASK_QUESTION`: extract questions/options into an `ask_question` tool message.
    - `CORTEX_STEP_TYPE_BROWSER_SUBAGENT`: extract task/url/summary into a `browser_subagent` tool message.
    - `CORTEX_STEP_TYPE_ERROR_MESSAGE`: extract error message/details into an `error` tool message.
  - Extend Markdown header and JSON record builder to output `Agent` (`agentName`) and `Parent Cascade ID` (`parentConversationId`) when present.
  - Fix Windows path anonymization in the redactor so `C:\Users\<username>` and `file:///c:/Users/<username>` (case-insensitive) are anonymized alongside `/Users/<username>` and `/home/<username>`.

## Testing Decisions

- **Philosophy**: Test observable external behaviors (discovered endpoints, assembled **Cascade** catalog, workspace filtering, and formatted Markdown/JSON output) across a single high-level seam rather than internal helper details.
- **Seam**: Parameterize the storage root directories (`agDirs`) and mock the local gRPC-Web HTTP/HTTPS server using Node's built-in `http`/`https` + `node:test`.
- **Test Cases**:
  1. **Hub Daemon Discovery via `daemon/hub_*.json`**: Given a temp directory with `daemon/hub_61334.json` pointing to a mock local server, discovery connects immediately without spawning OS process lists.
  2. **Hybrid Catalog & Workspace Filtering**: Given a temporary `conversation_summaries.db` (containing regular **Cascades** and **Subagent Cascades** with `preview` + `agent_name`), physical `.db` files, and orphan `implicit/*.pb` files, `gatherConversations` merges and deduplicates all valid **Cascades**, formats `[<agent_name>] <preview>`, filters accurately by `--current` workspace URI, and excludes unreadable orphan `.pb` files.
  3. **API Fallback when SQLite is absent**: When `conversation_summaries.db` is missing, `gatherConversations` falls back to `SearchConversations` + `GetConversationMetadata` + `.db` scan and still resolves titles and workspaces.
  4. **Step Parsing & Formatting**: Given steps including `GREP_SEARCH`, `ASK_QUESTION`, `BROWSER_SUBAGENT`, and `ERROR_MESSAGE`, `parseSteps` and `formatMarkdown` / `buildConversationRecord` produce accurate Markdown and JSON with **Subagent Cascade** metadata and Windows username redaction.

## Out of Scope

- Offline binary decoding of encrypted legacy `implicit/*.pb` files without a legacy 1.x `language_server` instance.
- Offline binary protobuf decoding of `steps.step_payload` blobs directly from `conversations/<id>.db` when the **Hub Daemon (`agy`)** is not running (the **Hub Daemon (`agy`)** is always running when Antigravity IDE is open or can be started on demand).
- Modifying or writing back to any Antigravity SQLite databases (`conversation_summaries.db` and `conversations/*.db` are strictly opened read-only).

## Further Notes

- Follow the repository's History Retention Protocol upon implementation completion: append session records (in Traditional Chinese) to `Releases.md`, `history/task_log.md`, `history/implementation_plan_log.md`, and `history/walkthrough_log.md`.

