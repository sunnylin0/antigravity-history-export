export enum FieldLevel {
  DEFAULT = "default",
  THINKING = "thinking",
  FULL = "full",
}

export interface Message {
  role: "user" | "assistant" | "tool";
  content: string;
  timestamp?: string;
  thinking?: string;
  stop_reason?: string;
  model?: string;
  thinking_duration?: string;
  tool_name?: string;
  file_path?: string;
  diff?: string;
  cwd?: string;
  exit_code?: number;
  output?: string;
  num_lines?: number;
  num_bytes?: number;
  search_summary?: string;
  active_file?: string;
}

/**
 * Normalizes unified diff objects into a standard string format.
 */
function normalizeDiff(diff: any): string {
  if (typeof diff === "string") return diff;
  if (typeof diff === "object" && diff !== null) {
    const linesData = diff.unifiedDiff?.lines || [];
    if (linesData.length === 0) return JSON.stringify(diff);

    const DIFF_PREFIX: Record<string, string> = {
      UNIFIED_DIFF_LINE_TYPE_INSERT: "+",
      UNIFIED_DIFF_LINE_TYPE_DELETE: "-",
      UNIFIED_DIFF_LINE_TYPE_CONTEXT: " ",
    };

    return linesData
      .map((line: any) => {
        const prefix = DIFF_PREFIX[line.type] || " ";
        return prefix + (line.text || "");
      })
      .join("\n");
  }
  return String(diff);
}

/**
 * Parse a single step from the LanguageServer API.
 */
function parseStep(
  step: any,
  stepType: string,
  includeThinking: boolean,
  includeFull: boolean
): Message | null {
  if (stepType === "CORTEX_STEP_TYPE_USER_INPUT") {
    const ui = step.userInput || {};
    const content = ui.userResponse || "";
    if (!content) return null;
    const msg: Message = { role: "user", content };
    if (includeFull) {
      const state = ui.activeUserState || {};
      const activeDoc = state.activeDocument || {};
      if (activeDoc.absoluteUri) {
        msg.active_file = activeDoc.absoluteUri;
      }
    }
    return msg;
  }

  if (stepType === "CORTEX_STEP_TYPE_PLANNER_RESPONSE") {
    const pr = step.plannerResponse || {};
    const content = pr.modifiedResponse || pr.response || "";
    if (!content) return null;
    const msg: Message = { role: "assistant", content };
    if (includeThinking) {
      if (pr.thinking) msg.thinking = pr.thinking;
      if (pr.stopReason) msg.stop_reason = pr.stopReason;
    }
    if (includeFull) {
      const metadata = step.metadata || {};
      if (metadata.generatorModel) msg.model = metadata.generatorModel;
      if (pr.thinkingDuration) msg.thinking_duration = pr.thinkingDuration;
    }
    return msg;
  }

  if (stepType === "CORTEX_STEP_TYPE_CODE_ACTION") {
    const ca = step.codeAction || {};
    const description = ca.description || "";
    let filePath = "";
    const ar = ca.actionResult || {};
    const edit = ar.edit || {};
    if (edit.absoluteUri) {
      filePath = edit.absoluteUri;
    } else if (ca.actionSpec?.createFile?.path) {
      filePath = ca.actionSpec.createFile.path;
    }

    let summary = filePath ? `[Code Edit] ${filePath}` : "[Code Edit]";
    if (description) summary += `\n${description}`;

    const msg: Message = { role: "tool", tool_name: "code_edit", content: summary };
    if (filePath) msg.file_path = filePath;
    if (includeFull) {
      if (edit.diff) msg.diff = normalizeDiff(edit.diff);
    }
    return msg;
  }

  if (stepType === "CORTEX_STEP_TYPE_RUN_COMMAND") {
    const rc = step.runCommand || {};
    const command = rc.commandLine || rc.command || "";
    if (!command) return null;
    const msg: Message = { role: "tool", tool_name: "run_command", content: command };
    if (includeThinking) {
      if (rc.cwd) msg.cwd = rc.cwd;
      if (rc.exitCode !== undefined) msg.exit_code = rc.exitCode;
    }
    if (includeFull) {
      const output = rc.combinedOutput?.full;
      if (output) msg.output = output;
    }
    return msg;
  }

  if (stepType === "CORTEX_STEP_TYPE_VIEW_FILE") {
    const vf = step.viewFile || {};
    const path = vf.absolutePathUri || vf.filePath || vf.path || "";
    if (!path) return null;
    const msg: Message = { role: "tool", tool_name: "view_file", content: path };
    if (includeThinking) {
      if (vf.numLines) msg.num_lines = vf.numLines;
      if (vf.numBytes) msg.num_bytes = vf.numBytes;
    }
    return msg;
  }

  if (stepType === "CORTEX_STEP_TYPE_FIND") {
    const find = step.find || {};
    return { role: "tool", tool_name: "find", content: find.query || "[File Search]" };
  }

  if (stepType === "CORTEX_STEP_TYPE_LIST_DIRECTORY") {
    const ld = step.listDirectory || {};
    const path = ld.directoryPath || ld.path || "";
    return { role: "tool", tool_name: "list_dir", content: path || "[List Directory]" };
  }

  if (stepType === "CORTEX_STEP_TYPE_SEARCH_WEB") {
    const sw = step.searchWeb || {};
    const query = sw.query || "";
    const msg: Message = { role: "tool", tool_name: "search_web", content: query || "[Web Search]" };
    if (includeFull) {
      if (sw.summary) msg.search_summary = sw.summary;
    }
    return msg;
  }

  if (stepType === "CORTEX_STEP_TYPE_READ_URL_CONTENT") {
    const ru = step.readUrlContent || {};
    return { role: "tool", tool_name: "read_url", content: ru.url || "[Read URL]" };
  }

  if (stepType === "CORTEX_STEP_TYPE_COMMAND_STATUS") {
    return { role: "tool", tool_name: "command_status", content: "[Check Command Status]" };
  }

  if (stepType === "CORTEX_STEP_TYPE_GREP_SEARCH") {
    const gs = step.grepSearch || {};
    const query = gs.query || "";
    const pathUri = gs.searchPathUri || "";
    const countSuffix = gs.totalResults !== undefined ? ` (${gs.totalResults} results)` : "";
    const targetSuffix = pathUri ? ` in ${pathUri}` : "";
    const content = query ? `${query}${targetSuffix}${countSuffix}` : "[Grep Search]";
    const msg: Message = { role: "tool", tool_name: "grep_search", content };
    if (includeFull && gs.rawOutput) {
      msg.output = gs.rawOutput;
    }
    return msg;
  }

  if (stepType === "CORTEX_STEP_TYPE_ASK_QUESTION") {
    const aq = step.askQuestion || step.completedInteractions?.[0]?.request?.askQuestion || {};
    const questions = Array.isArray(aq.questions) ? aq.questions : [];
    const formatted = questions
      .map((q: any) => {
        const opts = Array.isArray(q.options)
          ? q.options.map((o: any) => `  - ${o.text || o.id || ""}`).join("\n")
          : "";
        return opts ? `${q.question || ""}\n${opts}` : `${q.question || ""}`;
      })
      .filter(Boolean)
      .join("\n\n");
    return {
      role: "tool",
      tool_name: "ask_question",
      content: formatted || "[Ask Question]",
    };
  }

  if (stepType === "CORTEX_STEP_TYPE_BROWSER_SUBAGENT") {
    const bs = step.browserSubagent || {};
    const title = bs.taskName ? `[${bs.taskName}] ` : "";
    const task = bs.task || bs.taskSummary || "[Browser Subagent]";
    const msg: Message = {
      role: "tool",
      tool_name: "browser_subagent",
      content: `${title}${task}`,
    };
    if (includeFull && bs.result) {
      msg.output = String(bs.result);
    }
    return msg;
  }

  if (stepType === "CORTEX_STEP_TYPE_ERROR_MESSAGE") {
    const em = step.errorMessage?.error || step.errorMessage || {};
    const errText = em.userErrorMessage || em.modelErrorMessage || em.message || "[Step Error]";
    const msg: Message = {
      role: "tool",
      tool_name: "error",
      content: String(errText),
    };
    if (includeFull && em.modelErrorMessage && em.modelErrorMessage !== errText) {
      msg.output = String(em.modelErrorMessage);
    }
    return msg;
  }

  return null;
}

/**
 * Parse an array of raw steps into structured Message objects.
 */
export function parseSteps(steps: any[], level: FieldLevel = FieldLevel.DEFAULT): Message[] {
  const includeThinking = level === FieldLevel.THINKING || level === FieldLevel.FULL;
  const includeFull = level === FieldLevel.FULL;

  const messages: Message[] = [];
  for (const step of steps) {
    const stepType = step.type || "";
    const metadata = step.metadata || {};
    const timestamp = includeThinking ? metadata.createdAt : undefined;

    const msg = parseStep(step, stepType, includeThinking, includeFull);
    if (msg) {
      if (timestamp) msg.timestamp = timestamp;
      messages.push(msg);
    }
  }
  return messages;
}
