import fs from "fs-extra";
import path from "path";
import { format } from "date-fns";
import { Message } from "./parser.js";

/**
 * Format a conversation as a Markdown string.
 */
export function formatMarkdown(
  title: string,
  cascadeId: string,
  metadata: any,
  messages: Message[]
): string {
  const lines = [
    `# ${title}`,
    "",
    `- **Cascade ID**: \`${cascadeId}\``,
    `- **Steps**: ${metadata.stepCount ?? "?"}`,
    `- **Status**: ${metadata.status ?? "?"}`,
    `- **Created**: ${metadata.createdTime ?? "?"}`,
    `- **Last Modified**: ${metadata.lastModifiedTime ?? "?"}`,
  ];

  if (metadata.agentName) {
    lines.push(`- **Agent**: \`${metadata.agentName}\``);
  }
  if (metadata.parentConversationId) {
    lines.push(`- **Parent Cascade ID**: \`${metadata.parentConversationId}\``);
  }

  const workspaces = metadata.workspaces || metadata.trajectoryMetadata?.workspaces || [];
  if (workspaces && Array.isArray(workspaces)) {
    const uris = workspaces
      .map((w: any) => w.workspaceFolderAbsoluteUri)
      .filter(Boolean);
    if (uris.length > 0) {
      lines.push(`- **Workspace**: ${uris.join(", ")}`);
    }
  }

  lines.push(`- **Exported**: ${format(new Date(), "yyyy-MM-dd HH:mm:ss")}`);
  lines.push("", "---", "");

  for (const msg of messages) {
    lines.push(...formatMessageMd(msg));
  }

  return lines.join("\n");
}

function formatMessageMd(msg: Message): string[] {
  const role = msg.role;
  const content = msg.content;
  const timestamp = msg.timestamp;
  const tsSuffix = timestamp ? `  \`${timestamp.slice(0, 19).replace("T", " ")}\`` : "";
  const lines: string[] = [];

  if (role === "user") {
    lines.push(`## 🧑 User${tsSuffix}`);
    lines.push(content);
    lines.push("");
  } else if (role === "assistant") {
    lines.push(`## 🤖 Assistant${tsSuffix}`);
    if (msg.thinking) {
      lines.push("<details><summary>💭 Thinking</summary>");
      lines.push("");
      lines.push(msg.thinking);
      lines.push("");
      lines.push("</details>");
      lines.push("");
    }
    lines.push(content);

    const extras = [];
    if (msg.model) extras.push(`Model: \`${msg.model}\``);
    if (msg.stop_reason) extras.push(`Stop: \`${msg.stop_reason}\``);
    if (msg.thinking_duration) extras.push(`Think: \`${msg.thinking_duration}\``);

    if (extras.length > 0) {
      lines.push("");
      lines.push(`*${extras.join(" | ")}*`);
    }
    lines.push("");
  } else if (role === "tool") {
    const toolName = msg.tool_name || "unknown";
    lines.push(`### 🔧 Tool: \`${toolName}\`${tsSuffix}`);

    if (toolName === "code_edit") {
      lines.push(content);
      if (msg.diff) {
        lines.push("");
        lines.push("```diff");
        if (msg.diff.length > 3000) {
          lines.push(msg.diff.slice(0, 3000));
          lines.push(`... (truncated, ${msg.diff.length} chars total)`);
        } else {
          lines.push(msg.diff);
        }
        lines.push("```");
      }
    } else if (toolName === "run_command") {
      lines.push("```bash");
      lines.push(content);
      lines.push("```");
      const metaParts = [];
      if (msg.cwd) metaParts.push(`in \`${msg.cwd}\``);
      if (msg.exit_code !== undefined) metaParts.push(`exit ${msg.exit_code}`);
      if (metaParts.length > 0) {
        lines.push(`*${metaParts.join(" → ")}*`);
      }
      if (msg.output) {
        lines.push("");
        lines.push("<details><summary>📤 Output</summary>");
        lines.push("");
        lines.push("```");
        if (msg.output.length > 5000) {
          lines.push(msg.output.slice(0, 5000));
          lines.push(`... (truncated, ${msg.output.length} chars total)`);
        } else {
          lines.push(msg.output);
        }
        lines.push("```");
        lines.push("");
        lines.push("</details>");
      }
    } else if (toolName === "search_web") {
      lines.push(`Query: ${content}`);
      if (msg.search_summary) {
        lines.push("");
        lines.push("<details><summary>🔍 Search Results</summary>");
        lines.push("");
        lines.push(msg.search_summary);
        lines.push("");
        lines.push("</details>");
      }
    } else if (toolName === "view_file") {
      const sizeParts = [];
      if (msg.num_lines) sizeParts.push(`${msg.num_lines} lines`);
      if (msg.num_bytes) sizeParts.push(`${msg.num_bytes} bytes`);
      const sizeInfo = sizeParts.length > 0 ? ` (${sizeParts.join(", ")})` : "";
      lines.push(`\`${content}\`${sizeInfo}`);
    } else {
      if (content) {
        lines.push(`\`${content.slice(0, 500)}\``);
      }
      if (msg.output) {
        lines.push("");
        lines.push("<details><summary>📤 Details</summary>");
        lines.push("");
        lines.push("```");
        lines.push(
          msg.output.length > 3000
            ? `${msg.output.slice(0, 3000)}\n... (truncated)`
            : msg.output
        );
        lines.push("```");
        lines.push("");
        lines.push("</details>");
      }
    }
    lines.push("");
  }

  return lines;
}

/**
 * Format conversations as a JSON string.
 */
export function formatJson(conversations: any[]): string {
  return JSON.stringify(conversations, null, 2);
}

/**
 * Build a structured record for a single conversation.
 */
export function buildConversationRecord(
  cascadeId: string,
  title: string,
  metadata: any,
  messages: Message[]
): any {
  const record: any = {
    cascade_id: cascadeId,
    title,
    step_count: metadata.stepCount || 0,
    created_time: metadata.createdTime || "",
    last_modified_time: metadata.lastModifiedTime || "",
    messages,
  };

  if (metadata.agentName) {
    record.agent_name = metadata.agentName;
  }
  if (metadata.parentConversationId) {
    record.parent_cascade_id = metadata.parentConversationId;
  }

  const workspaces = metadata.workspaces || [];
  if (Array.isArray(workspaces) && workspaces.length > 0) {
    const uris = workspaces
      .map((w: any) => w.workspaceFolderAbsoluteUri)
      .filter(Boolean);
    if (uris.length > 0) {
      record.workspaces = uris;
    }
  }
  return record;
}

/**
 * Create a safe filename from a title.
 */
export function safeFilename(title: string, maxLen: number = 60): string {
  return title
    .replace(/[^\w\s-]/g, "_")
    .slice(0, maxLen)
    .trim();
}

/**
 * Write a conversation to disk, handling name collisions.
 */
export async function writeConversation(
  content: string,
  title: string,
  outputDir: string,
  extension: string = ".md"
): Promise<string> {
  const base = safeFilename(title);
  let filepath = path.join(outputDir, base + extension);
  let counter = 2;

  while (await fs.pathExists(filepath)) {
    filepath = path.join(outputDir, `${base}_${counter}${extension}`);
    counter++;
  }

  await fs.ensureDir(outputDir);
  await fs.writeFile(filepath, content, "utf-8");
  return filepath;
}
