import test from "node:test";
import assert from "node:assert/strict";
import { parseSteps, FieldLevel } from "./parser.js";
import { formatMarkdown, buildConversationRecord } from "./formatters.js";
import { Anonymizer, redactFull } from "./redactor.js";

test("parseSteps and formatMarkdown handle 2.x step types (GREP_SEARCH, ASK_QUESTION, BROWSER_SUBAGENT, ERROR_MESSAGE) and Subagent Cascade metadata", () => {
  const rawSteps = [
    {
      type: "CORTEX_STEP_TYPE_GREP_SEARCH",
      metadata: { createdAt: "2026-10-30T05:00:00Z" },
      grepSearch: {
        searchPathUri: "file:///d:/work/project",
        query: "PAI_05_OperationLog",
        totalResults: 24,
      },
    },
    {
      type: "CORTEX_STEP_TYPE_ASK_QUESTION",
      metadata: { createdAt: "2026-10-30T05:01:00Z" },
      askQuestion: {
        questions: [
          {
            question: "請問您的修改方向是指哪一種？",
            options: [
              { id: "1", text: "(Recommended) 方案 A" },
              { id: "2", text: "方案 B" },
            ],
          },
        ],
      },
    },
    {
      type: "CORTEX_STEP_TYPE_BROWSER_SUBAGENT",
      metadata: { createdAt: "2026-10-30T05:02:00Z" },
      browserSubagent: {
        taskName: "Verify Localhost UI",
        task: "Navigate to http://localhost:3030",
        result: "Server connection refused",
      },
    },
    {
      type: "CORTEX_STEP_TYPE_ERROR_MESSAGE",
      metadata: { createdAt: "2026-10-30T05:03:00Z" },
      errorMessage: {
        error: {
          userErrorMessage: "The model produced an invalid tool call.",
          modelErrorMessage: "unsupported mime type text/plain",
        },
      },
    },
  ];

  const messages = parseSteps(rawSteps, FieldLevel.FULL);
  assert.equal(messages.length, 4);

  assert.equal(messages[0].tool_name, "grep_search");
  assert.ok(messages[0].content.includes("PAI_05_OperationLog"));
  assert.ok(messages[0].content.includes("24 results"));

  assert.equal(messages[1].tool_name, "ask_question");
  assert.ok(messages[1].content.includes("請問您的修改方向是指哪一種？"));
  assert.ok(messages[1].content.includes("(Recommended) 方案 A"));

  assert.equal(messages[2].tool_name, "browser_subagent");
  assert.ok(messages[2].content.includes("Verify Localhost UI"));
  assert.equal(messages[2].output, "Server connection refused");

  assert.equal(messages[3].tool_name, "error");
  assert.ok(messages[3].content.includes("The model produced an invalid tool call."));

  const subagentMeta = {
    stepCount: 4,
    status: "CASCADE_RUN_STATUS_IDLE",
    createdTime: "2026-10-30T05:00:00Z",
    lastModifiedTime: "2026-10-30T05:03:00Z",
    agentName: "QA",
    parentConversationId: "parent-uuid-1234",
    workspaces: [{ workspaceFolderAbsoluteUri: "file:///d:/work/project" }],
  };

  const md = formatMarkdown("[QA] Visual Testing", "sub-uuid-5678", subagentMeta, messages);
  assert.ok(md.includes("- **Agent**: `QA`"));
  assert.ok(md.includes("- **Parent Cascade ID**: `parent-uuid-1234`"));
  assert.ok(md.includes("### 🔧 Tool: `grep_search`"));
  assert.ok(md.includes("### 🔧 Tool: `ask_question`"));
  assert.ok(md.includes("### 🔧 Tool: `browser_subagent`"));
  assert.ok(md.includes("### 🔧 Tool: `error`"));

  const record = buildConversationRecord("sub-uuid-5678", "[QA] Visual Testing", subagentMeta, messages);
  assert.equal(record.agent_name, "QA");
  assert.equal(record.parent_cascade_id, "parent-uuid-1234");
});

test("redactFull anonymizes Windows paths and file:// URIs containing the username", () => {
  const anonymizer = new Anonymizer(["AliceWin"]);
  const input = [
    "Path1: C:\\Users\\ESAO_NB27\\AppData\\Local\\Programs\\Antigravity IDE",
    "Path2: c:/Users/ESAO_NB27/.gemini/antigravity/conversations",
    "URI1: file:///c:/Users/ESAO_NB27/Desktop/project",
    "URI2: file:///c%3A/Users/ESAO_NB27/Desktop/project",
    "Extra: C:\\Users\\AliceWin\\Documents",
  ].join("\n");

  const { redactedText } = redactFull(input, anonymizer);
  assert.ok(!redactedText.includes("ESAO_NB27"), `Expected ESAO_NB27 to be redacted in:\n${redactedText}`);
  assert.ok(!redactedText.includes("AliceWin"), `Expected AliceWin to be redacted in:\n${redactedText}`);
  assert.ok(redactedText.includes("user_"));
});

