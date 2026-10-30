# 02 — Hybrid Cascade Catalog for `ag list`, `ag export`, and `ag monitor`

**What to build:** Enable `ag list`, `ag export` (including `--current` workspace filtering), and `ag monitor` to assemble the complete **Cascade** catalog in Antigravity 2.x using the hybrid strategy defined in `ADR-0001`: reading the **Summaries Database (`conversation_summaries.db`)** via `node:sqlite` first, merging with physical **Conversation Database (`.db`)** files and `GetAllCascadeTrajectories`, falling back to `SearchConversations` + `GetConversationMetadata` when SQLite is unavailable or unindexed, and excluding unreadable orphan **Legacy Implicit Conversation (`.pb`)** files.

**Blocked by:** 01 — Hub Daemon Discovery & Storage Diagnostics (`ag info`)

**Status:** ready-for-agent

- [ ] `gatherConversations` reads the **Summaries Database (`conversation_summaries.db`)** in read-only mode to populate **Cascade** titles (`title || preview`), step counts, timestamps, and `workspace_uris` without mutating the database.
- [ ] Merges and deduplicates **Cascades** across `conversation_summaries.db`, `conversations/*.db`, and `GetAllCascadeTrajectories`, while skipping `.done`, `.db-shm`, `.db-wal`, and unreadable orphan **Legacy Implicit Conversation (`.pb`)** files.
- [ ] Falls back to `SearchConversations` and on-demand `GetConversationMetadata` when `conversation_summaries.db` is absent or a discovered **Conversation Database (`.db`)** entry lacks workspace metadata.
- [ ] `ag list --current` and `ag export --current` accurately filter **Cascades** matching the current working directory URI.
- [ ] `agTrajectorySteps` fetches all steps reliably even when cached `stepCount` is 0 or outdated.
- [ ] Automated tests cover hybrid catalog assembly, API fallback when SQLite is absent, `--current` workspace filtering, and orphan `.pb` exclusion.

