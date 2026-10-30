import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "fs-extra";
import os from "node:os";
import path from "node:path";
import {
  findWorkingEndpoint,
  parseProcessCommandLine,
  inspectStorageDirs,
  gatherConversations,
  isCurrentWorkspace,
} from "./discovery.js";
import { DatabaseSync } from "node:sqlite";

test("findWorkingEndpoint discovers Hub Daemon from daemon/hub_<port>.json over HTTP when HTTPS is unavailable", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ag-test-daemon-"));
  const daemonDir = path.join(tmpDir, "daemon");
  await fs.ensureDir(daemonDir);

  const expectedCsrf = "test-csrf-token-123";
  let receivedHeaders: http.IncomingHttpHeaders = {};

  const server = http.createServer((req, res) => {
    if (req.url === "/exa.language_server_pb.LanguageServerService/GetAllCascadeTrajectories") {
      receivedHeaders = req.headers;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ trajectorySummaries: {} }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  const httpPort = address.port;

  try {
    await fs.writeJson(path.join(daemonDir, `hub_${httpPort}.json`), {
      pid: 42424,
      httpsPort: 1, // unreachable port to verify fallback to httpPort
      httpPort,
      lsVersion: "2.28.2",
      csrfToken: expectedCsrf,
    });

    const endpoint = await findWorkingEndpoint([], undefined, undefined, [tmpDir]);
    assert.ok(endpoint, "Expected an endpoint to be discovered from daemon JSON");
    assert.equal(endpoint.port, httpPort);
    assert.equal(endpoint.csrf, expectedCsrf);
    assert.equal(endpoint.pid, 42424);
    assert.equal(endpoint.protocol, "http");
    assert.equal(endpoint.lsVersion, "2.28.2");
    assert.equal(receivedHeaders["x-codeium-csrf-token"], expectedCsrf);
  } finally {
    server.close();
    await fs.remove(tmpDir);
  }
});

test("parseProcessCommandLine extracts csrfToken and hubPort from both agy --hub and legacy language_server flags", () => {
  const agyCmd = `C:\\Users\\user\\.gemini\\bin\\agy.exe --hub --hub-port=61334 --app_data_dir=antigravity --csrf_token=0256a210-38a2-46d0-a689-ca7a78a89e71`;
  const parsedAgy = parseProcessCommandLine(18628, agyCmd);
  assert.equal(parsedAgy.pid, 18628);
  assert.equal(parsedAgy.csrf, "0256a210-38a2-46d0-a689-ca7a78a89e71");
  assert.equal(parsedAgy.hubPort, 61334);

  const legacyCmd = `/Applications/Antigravity.app/language_server_macos --csrf_token legacy-token-999`;
  const parsedLegacy = parseProcessCommandLine(9001, legacyCmd);
  assert.equal(parsedLegacy.pid, 9001);
  assert.equal(parsedLegacy.csrf, "legacy-token-999");
  assert.equal(parsedLegacy.hubPort, undefined);
});

test("inspectStorageDirs counts Conversation Databases (.db), Summaries Database rows, .done migration markers, and Legacy Implicit (.pb) files", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ag-test-storage-"));
  const agDir = path.join(tmpRoot, "antigravity");
  const ideDir = path.join(tmpRoot, "antigravity-ide");

  try {
    await fs.ensureDir(path.join(agDir, "conversations"));
    await fs.writeFile(path.join(agDir, "conversations", "conv-1.db"), "sqlite");
    await fs.writeFile(path.join(agDir, "conversations", "conv-1.db-wal"), "wal");
    await fs.writeFile(path.join(agDir, "conversations", "conv-2.db"), "sqlite");

    const sumDbPath = path.join(agDir, "conversation_summaries.db");
    const db = new DatabaseSync(sumDbPath);
    db.exec(`CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, title TEXT)`);
    db.prepare(`INSERT INTO conversation_summaries VALUES ('conv-1', 'First'), ('conv-2', 'Second'), ('conv-3', 'Third')`).run();
    db.close();

    await fs.ensureDir(path.join(ideDir, "conversations"));
    await fs.ensureDir(path.join(ideDir, "implicit"));
    await fs.writeFile(path.join(ideDir, "conversations", "conv-1.db"), "sqlite");
    await fs.writeFile(path.join(ideDir, "conversations", ".conv-1.done"), "");
    await fs.writeFile(path.join(ideDir, "implicit", "legacy-1.pb"), "pb");
    await fs.writeFile(path.join(ideDir, "implicit", "legacy-2.pb"), "pb");

    const stats = inspectStorageDirs([agDir, ideDir]);
    assert.equal(stats.directories.length, 2);

    assert.equal(stats.directories[0].name, "antigravity");
    assert.equal(stats.directories[0].activeDbCount, 2);
    assert.equal(stats.directories[0].summariesIndexCount, 3);
    assert.equal(stats.directories[0].doneMarkerCount, 0);
    assert.equal(stats.directories[0].legacyPbCount, 0);

    assert.equal(stats.directories[1].name, "antigravity-ide");
    assert.equal(stats.directories[1].activeDbCount, 1);
    assert.equal(stats.directories[1].doneMarkerCount, 1);
    assert.equal(stats.directories[1].legacyPbCount, 2);

    assert.equal(stats.uniqueActiveDbCount, 2);
    assert.equal(stats.totalLegacyPbCount, 2);
  } finally {
    await fs.remove(tmpRoot);
  }
});

test("gatherConversations merges Summaries Database, physical .db files, and API while filtering workspaces and excluding orphan .pb files", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ag-test-catalog-"));
  const agDir = path.join(tmpRoot, "antigravity");
  const ideDir = path.join(tmpRoot, "antigravity-ide");

  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url === "/exa.language_server_pb.LanguageServerService/GetAllCascadeTrajectories") {
      res.end(
        JSON.stringify({
          trajectorySummaries: {
            "active-api-id": {
              summary: "Active In-Memory Conv",
              stepCount: 15,
              lastModifiedTime: "2026-10-30T06:00:00Z",
              workspaces: [{ workspaceFolderAbsoluteUri: "file:///c:/github/antigravity-history-export" }],
            },
          },
        })
      );
      return;
    }
    if (req.url === "/exa.language_server_pb.LanguageServerService/GetConversationMetadata") {
      res.end(
        JSON.stringify({
          metadata: {
            workspaces: [{ workspaceFolderAbsoluteUri: "file:///c:/github/unindexed-repo" }],
            createdAt: "2026-10-29T01:00:00Z",
          },
          numSteps: 42,
        })
      );
      return;
    }
    res.end(JSON.stringify({}));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;

  try {
    await fs.ensureDir(path.join(agDir, "conversations"));
    await fs.ensureDir(path.join(ideDir, "implicit"));

    // Physical .db files
    await fs.writeFile(path.join(agDir, "conversations", "sqlite-conv-1.db"), "sqlite");
    await fs.writeFile(path.join(agDir, "conversations", "subagent-conv-2.db"), "sqlite");
    await fs.writeFile(path.join(agDir, "conversations", "unindexed-db-3.db"), "sqlite");
    // Orphan legacy .pb file that should be excluded in 2.x mode
    await fs.writeFile(path.join(ideDir, "implicit", "orphan-legacy-4.pb"), "pb");

    // Populate conversation_summaries.db
    const sumDbPath = path.join(agDir, "conversation_summaries.db");
    const db = new DatabaseSync(sumDbPath);
    db.exec(`
      CREATE TABLE conversation_summaries (
        conversation_id TEXT PRIMARY KEY,
        title TEXT NOT NULL DEFAULT "",
        preview TEXT NOT NULL DEFAULT "",
        step_count INTEGER NOT NULL DEFAULT 0,
        last_modified_time DATETIME NOT NULL,
        workspace_uris TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT "",
        agent_name TEXT NOT NULL DEFAULT "",
        parent_conversation_id TEXT NOT NULL DEFAULT "",
        nesting_depth INTEGER NOT NULL DEFAULT 0
      )
    `);
    db.prepare(`
      INSERT INTO conversation_summaries VALUES
      ('sqlite-conv-1', 'SQLite Indexed Title', 'Preview 1', 88, '2026-10-28 12:00:00+00:00', '["file:///c:/github/antigravity-history-export"]', 'CASCADE_RUN_STATUS_IDLE', '', '', 0),
      ('subagent-conv-2', '', 'Subagent Topic Preview', 35, '2026-10-29 15:30:00+00:00', '["file:///d:/other/project"]', 'CASCADE_RUN_STATUS_IDLE', 'Architect', 'sqlite-conv-1', 1)
    `).run();
    db.close();

    const convs = await gatherConversations(
      { port, csrf: "tok", pid: 1, protocol: "http" },
      [agDir, ideDir]
    );

    // Should include: active-api-id, subagent-conv-2, sqlite-conv-1, unindexed-db-3 (4 total, NOT orphan-legacy-4)
    assert.equal(convs.length, 4);
    assert.ok(!convs.some((c) => c.cascade_id === "orphan-legacy-4"));

    const subConv = convs.find((c) => c.cascade_id === "subagent-conv-2");
    assert.ok(subConv);
    assert.equal(subConv.title, "[Architect] Subagent Topic Preview");
    assert.equal(subConv.metadata.agentName, "Architect");
    assert.equal(subConv.metadata.parentConversationId, "sqlite-conv-1");

    const unindexedConv = convs.find((c) => c.cascade_id === "unindexed-db-3");
    assert.ok(unindexedConv);
    assert.equal(unindexedConv.step_count, 42);
    assert.equal(
      unindexedConv.metadata.workspaces?.[0]?.workspaceFolderAbsoluteUri,
      "file:///c:/github/unindexed-repo"
    );

    // Workspace filtering check
    const matchingCurrent = convs.filter((c) =>
      isCurrentWorkspace(c, "file:///C:/github/antigravity-history-export/src")
    );
    assert.deepEqual(
      matchingCurrent.map((c) => c.cascade_id),
      ["active-api-id", "sqlite-conv-1"]
    );
  } finally {
    server.close();
    await fs.remove(tmpRoot);
  }
});

test("gatherConversations falls back to SearchConversations + GetConversationMetadata when Summaries Database is absent", async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "ag-test-fallback-"));
  const agDir = path.join(tmpRoot, "antigravity");

  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url === "/exa.language_server_pb.LanguageServerService/GetAllCascadeTrajectories") {
      res.end(JSON.stringify({ trajectorySummaries: {} }));
      return;
    }
    if (req.url === "/exa.language_server_pb.LanguageServerService/SearchConversations") {
      res.end(
        JSON.stringify({
          results: [
            {
              cascadeId: "search-only-conv",
              title: "Recovered From Search API",
              snippet: "First prompt",
              lastModifiedTime: "2026-10-30T05:00:00Z",
            },
          ],
        })
      );
      return;
    }
    if (req.url === "/exa.language_server_pb.LanguageServerService/GetConversationMetadata") {
      res.end(
        JSON.stringify({
          metadata: {
            workspaces: [{ workspaceFolderAbsoluteUri: "file:///c:/github/fallback-repo" }],
          },
          numSteps: 19,
        })
      );
      return;
    }
    res.end(JSON.stringify({}));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;

  try {
    await fs.ensureDir(path.join(agDir, "conversations"));
    await fs.writeFile(path.join(agDir, "conversations", "search-only-conv.db"), "sqlite");

    const convs = await gatherConversations(
      { port, csrf: "tok", pid: 1, protocol: "http" },
      [agDir]
    );

    assert.equal(convs.length, 1);
    assert.equal(convs[0].cascade_id, "search-only-conv");
    assert.equal(convs[0].title, "Recovered From Search API");
    assert.equal(convs[0].step_count, 19);
    assert.ok(isCurrentWorkspace(convs[0], "file:///c:/github/fallback-repo"));
  } finally {
    server.close();
    await fs.remove(tmpRoot);
  }
});

