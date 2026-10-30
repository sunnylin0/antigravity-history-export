# 03 — Subagent Cascade Metadata, 2.x Step Types & Windows Path Anonymization

**What to build:** Enrich exported Markdown and JSON transcripts with Antigravity 2.x **Subagent Cascade** lineage (`[<agent_name>]` title prefix, `Agent Name`, and `Parent Cascade ID`), parse the four new 2.x step types (`CORTEX_STEP_TYPE_GREP_SEARCH`, `CORTEX_STEP_TYPE_ASK_QUESTION`, `CORTEX_STEP_TYPE_BROWSER_SUBAGENT`, `CORTEX_STEP_TYPE_ERROR_MESSAGE`), and anonymize Windows user paths (`C:\Users\<username>` and `file:///c:/Users/<username>`) during redaction.

**Blocked by:** 01 — Hub Daemon Discovery & Storage Diagnostics (`ag info`)

**Status:** ready-for-agent

- [ ] **Subagent Cascades** with an `agent_name` format their title as `[<agent_name>] <title || preview>` and include `Agent` and `Parent Cascade ID` in both Markdown headers and JSON export records.
- [ ] Step parser extracts `CORTEX_STEP_TYPE_GREP_SEARCH`, `CORTEX_STEP_TYPE_ASK_QUESTION`, `CORTEX_STEP_TYPE_BROWSER_SUBAGENT`, and `CORTEX_STEP_TYPE_ERROR_MESSAGE` into structured messages rendered cleanly in Markdown and JSON.
- [ ] Redactor anonymizes Windows home paths (`C:\Users\<username>`, `C:/Users/<username>`, `file:///c:/Users/<username>`, `file:///c%3A/Users/<username>`) alongside macOS/Linux paths.
- [ ] Automated tests verify **Subagent Cascade** formatting, 2.x step parsing, and Windows path anonymization.

