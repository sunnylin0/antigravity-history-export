#!/usr/bin/env node
import { Command } from "commander";
import chalk from "chalk";
import Conf from "conf";
import os from "os";
import path from "path";
import fs from "fs-extra";
import { SingleBar, Presets } from "cli-progress";
import { format } from "date-fns";
import { pathToFileURL } from "url";

import { getTrajectorySteps } from "./api.js";
import {
  discoverLanguageServers,
  findWorkingEndpoint,
  gatherConversations,
  inspectStorageDirs,
  isCurrentWorkspace,
  DEFAULT_AG_DIRS,
  WorkingEndpoint,
} from "./discovery.js";
import { parseSteps, FieldLevel } from "./parser.js";
import { Anonymizer, redactFull } from "./redactor.js";
import {
  formatMarkdown,
  formatJson,
  buildConversationRecord,
  writeConversation,
} from "./formatters.js";
import { playAlert, sleep } from "./utils.js";

const pkg = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf-8"));
const program = new Command();
const config = new Conf({ projectName: "ag-export" });

const AG_DIRS = DEFAULT_AG_DIRS;

/**
 * Connect to a running Antigravity Hub Daemon or LanguageServer instance.
 */
async function connect(port?: number, token?: string): Promise<WorkingEndpoint> {
  if (port && token) {
    console.log(`  Using manual endpoint: port=${port}`);
    const manualEndpoint = await findWorkingEndpoint([], port, token, AG_DIRS);
    return manualEndpoint || { port, csrf: token, pid: 0, protocol: "https" };
  }

  console.log(chalk.cyan("  🔍 Discovering Antigravity Hub Daemon / LanguageServer instances..."));
  // Try fast daemon file discovery first before slow process scan
  let endpoint = await findWorkingEndpoint([], undefined, undefined, AG_DIRS);
  if (!endpoint) {
    const servers = await discoverLanguageServers(AG_DIRS);
    if (servers.length === 0) {
      console.error(chalk.red("  ✗ No running Antigravity instances found."));
      console.error("    Please open Antigravity IDE and try again.");
      process.exit(1);
    }

    console.log(`  Found ${servers.length} process(es), probing ports...`);
    endpoint = await findWorkingEndpoint(servers, port, token, AG_DIRS);
  }

  if (!endpoint) {
    console.error(chalk.red("  ✗ Could not connect to any Hub Daemon or LanguageServer."));
    console.error("    Try specifying --port and --token manually.");
    process.exit(1);
  }

  const verInfo = endpoint.lsVersion ? `, v${endpoint.lsVersion}` : "";
  console.log(
    chalk.green(`  ✓ Connected`) +
      ` (PID ${endpoint.pid}, ${endpoint.protocol}://127.0.0.1:${endpoint.port}${verInfo})`
  );
  return endpoint;
}

/**
 * Handle implicit conversation symlinking (to match Python version's logic of reading from one dir).
 * On Windows, we just read from both dirs directly in gatherConversations.
 */
function buildReport(exported: number, failed: number, messages: number, total: number, output: string) {
  const lines = [
    "=".repeat(60),
    "  ag-export — Export Report",
    "=".repeat(60),
    "",
    `  Date:           ${format(new Date(), "yyyy-MM-dd HH:mm:ss")}`,
    `  Output:         ${output}`,
    `  Total found:    ${total}`,
    `  Exported:       ${exported}`,
    `  Failed:         ${failed}`,
    `  Messages:       ${messages}`,
    "",
    "=".repeat(60),
  ];
  return lines.join("\n");
}

program
  .name("ag-export")
  .description(`Export Antigravity AI conversations locally with built-in privacy redaction.
      \nag export -o ./curLog --current`)
  .version(pkg.version);

program
  .command("init")
  .description("Initialize configuration and default output path.")
  .action(async () => {
    console.log(`\n${chalk.bold("ag-export init")}\n`);
    const readline = await import("readline");
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    const currentOutput = config.get("output_dir", "");
    rl.question(`Default output directory [${currentOutput}]: `, (answer) => {
      if (answer) {
        config.set("output_dir", path.resolve(answer));
        console.log(chalk.green(`  ✓ Output directory set to: ${config.get("output_dir")}`));
      }
      rl.question(`Extra usernames to anonymize (comma-separated): `, (users) => {
        if (users) {
          config.set("redact_usernames", users);
          console.log(chalk.green(`  ✓ Extra usernames saved.`));
        }
        console.log(`\n  Configuration saved to: ${config.path}\n`);
        rl.close();
      });
    });
  });

program
  .command("export")
  .description("Export all Antigravity conversations.")
  .option("-o, --output <dir>", "Output directory")
  .option("--no-implicit", "Exclude archived conversations")
  .option("--no-redact", "Skip redacted version")
  .option("--redact-only", "Only generate redacted version")
  .option("-l, --level <level>", "Detail level: default/thinking/full", "full")
  .option("-f, --format <format>", "Output format: md/json/all", "all")
  .option("--port <port>", "Manual LanguageServer port")
  .option("--token <token>", "Manual CSRF token")
  .option("--redact-usernames <users>", "Comma-separated extra usernames to anonymize")
  .option("--current", "Only export conversations from the current directory project")
  .action(async (options) => {
    console.log(`\n${chalk.bold("ag-export")} — Antigravity Conversation Exporter\n`);

    const output = options.output || config.get("output_dir");
    if (!output) {
      console.error(chalk.red("  ✗ Error: Output directory is required."));
      console.error("    Use --output <dir> or run 'ag init' to set a default.");
      process.exit(1);
    }

    const endpoint = await connect(
      options.port ? parseInt(options.port, 10) : undefined,
      options.token
    );

    console.log("  📋 Fetching conversation list...");
    let conversations = await gatherConversations(endpoint, AG_DIRS);
    if (conversations.length === 0) {
      console.log(chalk.yellow("  No conversations found."));
      process.exit(0);
    }

    if (options.current) {
      const cwdUri = pathToFileURL(process.cwd()).toString();
      console.log(chalk.cyan(`  🎯 Filtering for current project: ${process.cwd()}`));
      conversations = conversations.filter((c) => isCurrentWorkspace(c, cwdUri));
      if (conversations.length === 0) {
        console.log(chalk.yellow("  No conversations found for the current project."));
        process.exit(0);
      }
    }

    const indexed = conversations.filter((c) => c.title).length;
    console.log(
      `  Found ${conversations.length} conversations (${indexed} indexed, ${conversations.length - indexed} unindexed)\n`
    );

    const originalDir = path.join(output, "original");
    const redactedDir = path.join(output, "redacted");

    if (!options.redactOnly) await fs.ensureDir(originalDir);
    if (options.redact !== false || options.redactOnly) await fs.ensureDir(redactedDir);

    const extraUsernames = (options.redactUsernames || config.get("redact_usernames", ""))
      .split(",")
      .filter(Boolean);
    const anonymizer = new Anonymizer(extraUsernames);

    const progress = new SingleBar({
      format: "  Exporting |" + chalk.cyan("{bar}") + "| {percentage}% || {value}/{total} Convs",
      barCompleteChar: "\u2588",
      barIncompleteChar: "\u2591",
      hideCursor: true,
    }, Presets.shades_classic);

    progress.start(conversations.length, 0);

    let totalMessages = 0;
    let exported = 0;
    let failed = 0;
    const allRecords = [];

    for (const conv of conversations) {
      try {
        const steps = await getTrajectorySteps(
          endpoint.port,
          endpoint.csrf,
          conv.cascade_id,
          conv.step_count,
          endpoint.protocol
        );
        const messages = parseSteps(steps, options.level as any);
        totalMessages += messages.length;

        if (messages.length === 0) {
          exported++;
          progress.increment();
          continue;
        }

        const title = conv.title || `[unindexed] ${conv.cascade_id.slice(0, 8)}...`;
        const record = buildConversationRecord(conv.cascade_id, title, conv.metadata, messages);
        allRecords.push(record);

        if (!options.redactOnly) {
          if (options.format === "md" || options.format === "all") {
            const md = formatMarkdown(title, conv.cascade_id, conv.metadata, messages);
            await writeConversation(md, title, originalDir, ".md");
          }
        }

        if (options.redact !== false || options.redactOnly) {
          if (options.format === "md" || options.format === "all") {
            const md = formatMarkdown(title, conv.cascade_id, conv.metadata, messages);
            const { redactedText } = redactFull(md, anonymizer);
            await writeConversation(redactedText, title, redactedDir, ".md");
          }
        }

        exported++;
      } catch (e) {
        failed++;
        // console.error(`\n  ✗ Failed: ${conv.title || conv.cascade_id} - ${e}`);
      }
      progress.increment();
    }
    progress.stop();

    // Write JSON files
    if (options.format === "json" || options.format === "all") {
      if (!options.redactOnly && allRecords.length > 0) {
        const jsonContent = formatJson(allRecords);
        await fs.writeFile(path.join(originalDir, "conversations_export.json"), jsonContent);
      }
      if (options.redact !== false || options.redactOnly) {
        const jsonContent = formatJson(allRecords);
        const { redactedText } = redactFull(jsonContent, anonymizer);
        await fs.writeFile(path.join(redactedDir, "conversations_export.json"), redactedText);
      }
    }

    const report = buildReport(exported, failed, totalMessages, conversations.length, output);
    await fs.writeFile(path.join(output, "export_report.txt"), report);

    console.log(chalk.green("\n  ✓ Done!"));
    console.log(`    Exported: ${exported} conversations, ${totalMessages} messages`);
    if (failed > 0) console.log(chalk.red(`    Failed:   ${failed}`));
    console.log(`    Output:   ${output}/`);
    if (!options.redactOnly) console.log("              ├── original/   (raw)");
    if (options.redact !== false || options.redactOnly) console.log("              ├── redacted/   (privacy-safe)");
    console.log("              └── export_report.txt\n");
  });

program
  .command("list")
  .description("List all Antigravity conversations.")
  .option("--port <port>", "Manual LanguageServer port")
  .option("--token <token>", "Manual CSRF token")
  .option("--current", "Only list conversations from the current directory project")
  .action(async (options) => {
    console.log(`\n${chalk.bold("ag-export list")}\n`);
    const endpoint = await connect(
      options.port ? parseInt(options.port, 10) : undefined,
      options.token
    );

    let conversations = await gatherConversations(endpoint, AG_DIRS);
    if (options.current) {
      const cwdUri = pathToFileURL(process.cwd()).toString();
      console.log(chalk.cyan(`  🎯 Filtering for current project: ${process.cwd()}`));
      conversations = conversations.filter((c) => isCurrentWorkspace(c, cwdUri));
    }
    console.log(`\n  Total: ${conversations.length} conversations\n`);
    conversations.forEach((conv, i) => {
      const title = conv.title || `[unindexed] ${conv.cascade_id.slice(0, 8)}...`;
      console.log(`  ${(i + 1).toString().padStart(4)}. ${title}`);
      console.log(`        Steps: ${conv.step_count}  |  ID: ${conv.cascade_id.slice(0, 12)}...`);
    });
    console.log();
  });

program
  .command("info")
  .description("Show Antigravity storage and Hub Daemon / LanguageServer info.")
  .action(async () => {
    console.log(`\n${chalk.bold("ag-export info")}\n`);

    const overview = inspectStorageDirs(AG_DIRS);
    for (const dir of overview.directories) {
      console.log(`  📂 Storage Directory [${dir.name}]: ${dir.path}`);
      if (dir.summariesIndexCount > 0) {
        console.log(`     Summaries DB (conversation_summaries.db): ${dir.summariesIndexCount} indexed`);
      }
      console.log(`     Active Conversation DBs (.db):            ${dir.activeDbCount} .db files`);
      if (dir.doneMarkerCount > 0) {
        console.log(`     Migrated Markers (.done):                 ${dir.doneMarkerCount} .done files`);
      }
      if (dir.legacyPbCount > 0) {
        console.log(`     Legacy Conversations (.pb):               ${dir.legacyPbCount} .pb files`);
      }
    }
    console.log(
      `\n  📊 Unique Active Conversation DBs (.db): ${overview.uniqueActiveDbCount}` +
        (overview.totalLegacyPbCount > 0
          ? `  |  Legacy (.pb): ${overview.totalLegacyPbCount}`
          : "") +
        "\n"
    );

    const servers = await discoverLanguageServers(AG_DIRS);
    if (servers.length > 0) {
      console.log(`  🖥️  Hub Daemon / LanguageServer instances: ${servers.length}`);
      servers.forEach((srv) => {
        const ports = [
          srv.httpsPort ? `https=${srv.httpsPort}` : "",
          srv.hubPort ? `http=${srv.hubPort}` : "",
        ]
          .filter(Boolean)
          .join(", ");
        const ver = srv.lsVersion ? ` v${srv.lsVersion}` : "";
        console.log(
          `     PID ${srv.pid}${ver}: token=${srv.csrf.slice(0, 12)}...${ports ? ` (${ports})` : ""}`
        );
      });
    } else {
      console.log(chalk.yellow("  ⚠ No running Hub Daemon / LanguageServer instances found"));
    }
    console.log();
  });

program
  .command("monitor")
  .description("Monitor Antigravity for Deny/Allow prompts and play sound alerts.")
  .option("--interval <ms>", "Polling interval in milliseconds", "2000")
  .action(async (options) => {
    console.log(`\n${chalk.bold("ag-export monitor")}`);
    console.log(chalk.cyan("  🔔  Sound alerts enabled (Windows Beep)"));
    console.log(`  🕒  Interval: ${options.interval}ms\n`);

    const interval = parseInt(options.interval, 10);
    const alertedExecutions = new Set<string>();
    let lastCascadeId = "";

    while (true) {
      try {
        const endpoint = await findWorkingEndpoint([], undefined, undefined, AG_DIRS) ||
          await findWorkingEndpoint(await discoverLanguageServers(AG_DIRS), undefined, undefined, AG_DIRS);
        if (!endpoint) {
          process.stdout.write(chalk.gray("\r  Waiting for Antigravity...      "));
          await sleep(interval);
          continue;
        }

        const conversations = await gatherConversations(endpoint, AG_DIRS);
        if (conversations.length === 0) {
          process.stdout.write(chalk.gray("\r  No conversations found...     "));
          await sleep(interval);
          continue;
        }

        const latest = conversations[0];
        if (latest.cascade_id !== lastCascadeId) {
          lastCascadeId = latest.cascade_id;
          console.log(chalk.gray(`  👀  Monitoring conversation: ${latest.cascade_id.slice(0, 12)}...`));
        }

        const steps = await getTrajectorySteps(endpoint.port, endpoint.csrf, latest.cascade_id, 10, endpoint.protocol);
        const pendingSteps = steps.filter(
          (s: any) => s.status === "CORTEX_STEP_STATUS_WAITING" && s.requestedInteraction
        );

        if (pendingSteps.length > 0) {
          for (const step of pendingSteps) {
            const execId = step.metadata?.executionId;
            if (execId && !alertedExecutions.has(execId)) {
              const action = step.requestedInteraction?.permission?.resource?.action || "action";
              const target = step.requestedInteraction?.permission?.resource?.target || "unknown";

              console.log(`\n${chalk.bgYellow.black(" ✋  PERMISSION REQUIRED ")} ${chalk.yellow(action)}: ${chalk.bold(target)}`);
              await playAlert(1000, 400); // Higher beep
              await sleep(200);
              await playAlert(1200, 400); // Beep-beep

              alertedExecutions.add(execId);
            }
          }
        } else {
          process.stdout.write(chalk.gray(`\r  Listening for prompts... [${new Date().toLocaleTimeString()}]`));
        }

      } catch (e: any) {
        console.error(chalk.red(`\n  ✗ Error in monitor loop: ${e.message}`));
      }
      await sleep(interval);
    }
  });

program
  .command("monitor-test")
  .description("Test the system alert sound (PowerShell Beep).")
  .action(async () => {
    console.log(`\n${chalk.bold("ag-export monitor-test")}`);
    console.log(chalk.cyan("  🔊  Playing test sound (Beep-Beep)..."));

    await playAlert(1000, 400);
    await sleep(200);
    await playAlert(1200, 400);

    console.log(chalk.green("  ✓ Done.\n"));
  });

program.parse();
