import { execSync } from 'child_process';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import {
  callApi,
  EndpointProtocol,
  getAllTrajectories,
  getConversationMetadata,
  searchConversations,
} from './api.js';

export interface ServerInstance {
  pid: number;
  csrf: string;
  cmd: string;
  hubPort?: number;
  httpsPort?: number;
  lsVersion?: string;
}

export interface WorkingEndpoint {
  port: number;
  csrf: string;
  pid: number;
  protocol: EndpointProtocol;
  lsVersion?: string;
}

export interface DirectoryStorageStats {
  name: string;
  path: string;
  activeDbCount: number;
  summariesIndexCount: number;
  doneMarkerCount: number;
  legacyPbCount: number;
}

export interface StorageOverview {
  directories: DirectoryStorageStats[];
  uniqueActiveDbCount: number;
  totalLegacyPbCount: number;
}

export const DEFAULT_AG_DIRS = [
  path.join(os.homedir(), ".gemini", "antigravity"),
  path.join(os.homedir(), ".gemini", "antigravity-ide"),
];

/**
 * Parse a process command line for CSRF token and Hub port.
 */
export function parseProcessCommandLine(pid: number, cmd: string): ServerInstance {
  const csrfMatch = cmd.match(/--csrf_token(?:=|\s+)([^\s"']+)/);
  const hubPortMatch = cmd.match(/--hub-port(?:=|\s+)(\d+)/);
  return {
    pid,
    csrf: csrfMatch ? csrfMatch[1] : "",
    cmd,
    hubPort: hubPortMatch ? parseInt(hubPortMatch[1], 10) : undefined,
  };
}

/**
 * Inspect storage directories for active Conversation Databases (.db), Summaries Database rows, .done markers, and Legacy Implicit (.pb) files.
 */
export function inspectStorageDirs(agDirs: string[] = DEFAULT_AG_DIRS): StorageOverview {
  const directories: DirectoryStorageStats[] = [];
  const uniqueDbIds = new Set<string>();
  let totalLegacyPbCount = 0;

  for (const agDir of agDirs) {
    const name = path.basename(agDir);
    const convDir = path.join(agDir, "conversations");
    const implDir = path.join(agDir, "implicit");
    const sumDbPath = path.join(agDir, "conversation_summaries.db");

    let activeDbCount = 0;
    let doneMarkerCount = 0;
    let legacyPbCount = 0;
    let summariesIndexCount = 0;

    if (fs.existsSync(convDir)) {
      const files = fs.readdirSync(convDir);
      for (const f of files) {
        if (f.endsWith(".db")) {
          activeDbCount++;
          uniqueDbIds.add(path.parse(f).name);
        } else if (f.endsWith(".done")) {
          doneMarkerCount++;
        } else if (f.endsWith(".pb")) {
          legacyPbCount++;
        }
      }
    }

    if (fs.existsSync(implDir)) {
      const files = fs.readdirSync(implDir);
      for (const f of files) {
        if (f.endsWith(".pb")) {
          legacyPbCount++;
        }
      }
    }

    if (fs.existsSync(sumDbPath)) {
      try {
        const db = new DatabaseSync(sumDbPath, { open: true, readOnly: true });
        try {
          const row = db.prepare("SELECT count(*) as c FROM conversation_summaries").get() as { c?: number } | undefined;
          summariesIndexCount = Number(row?.c || 0);
        } finally {
          db.close();
        }
      } catch {
        // Ignore unreadable sqlite db
      }
    }

    totalLegacyPbCount += legacyPbCount;
    directories.push({
      name,
      path: agDir,
      activeDbCount,
      summariesIndexCount,
      doneMarkerCount,
      legacyPbCount,
    });
  }

  return {
    directories,
    uniqueActiveDbCount: uniqueDbIds.size,
    totalLegacyPbCount,
  };
}

/**
 * Read Hub Daemon metadata files from daemon/hub_*.json across Antigravity directories.
 */
export function discoverDaemonFiles(agDirs: string[] = DEFAULT_AG_DIRS): ServerInstance[] {
  const instances: ServerInstance[] = [];
  for (const agDir of agDirs) {
    const daemonDir = path.join(agDir, "daemon");
    if (!fs.existsSync(daemonDir)) continue;
    try {
      const files = fs.readdirSync(daemonDir).filter((f) => f.startsWith("hub_") && f.endsWith(".json"));
      for (const file of files) {
        try {
          const data = fs.readJsonSync(path.join(daemonDir, file));
          if (data && data.csrfToken && (data.httpsPort || data.httpPort)) {
            instances.push({
              pid: Number(data.pid) || 0,
              csrf: String(data.csrfToken),
              cmd: `daemon/${file}`,
              hubPort: data.httpPort ? Number(data.httpPort) : undefined,
              httpsPort: data.httpsPort ? Number(data.httpsPort) : undefined,
              lsVersion: data.lsVersion ? String(data.lsVersion) : undefined,
            });
          }
        } catch {
          // Ignore malformed JSON
        }
      }
    } catch {
      // Ignore unreadable daemon dir
    }
  }
  return instances;
}

/**
 * Discover all running Antigravity Hub Daemon (agy) or legacy LanguageServer processes.
 */
export async function discoverLanguageServers(agDirs: string[] = DEFAULT_AG_DIRS): Promise<ServerInstance[]> {
  const byPid = new Map<number, ServerInstance>();

  for (const daemonInst of discoverDaemonFiles(agDirs)) {
    if (daemonInst.pid) byPid.set(daemonInst.pid, daemonInst);
  }

  const platform = os.platform();
  const osProcs = platform === 'darwin' ? discoverMacos() : platform === 'win32' ? discoverWindows() : [];
  for (const proc of osProcs) {
    if (!byPid.has(proc.pid)) {
      byPid.set(proc.pid, proc);
    }
  }
  return [...byPid.values()];
}

function discoverMacos(): ServerInstance[] {
  const servers: ServerInstance[] = [];
  try {
    const pgrepOutput = execSync('pgrep -f "language_server_macos|agy.*--hub"', { encoding: 'utf-8' });
    const pids = pgrepOutput.trim().split('\n');
    for (const pidStr of pids) {
      const pid = parseInt(pidStr.trim(), 10);
      if (isNaN(pid)) continue;
      const cmdOutput = execSync(`ps -p ${pid} -o args=`, { encoding: 'utf-8' }).trim();
      servers.push(parseProcessCommandLine(pid, cmdOutput));
    }
  } catch (e) {
    // Ignore errors from missing processes
  }
  return servers;
}

function discoverWindows(): ServerInstance[] {
  const servers: ServerInstance[] = [];
  try {
    const psCommand = `Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'language_server*' -or ($_.Name -eq 'agy.exe' -and $_.CommandLine -like '*--hub*') } | Select-Object ProcessId, CommandLine | ConvertTo-Json`;
    const result = execSync(`powershell -Command "${psCommand}"`, { encoding: 'utf-8', timeout: 15000 }).trim();
    if (!result) return [];
    
    let data = JSON.parse(result);
    if (!Array.isArray(data)) data = [data];

    for (const proc of data) {
      const cmd = proc.CommandLine || '';
      const pid = proc.ProcessId;
      servers.push(parseProcessCommandLine(pid, cmd));
    }
  } catch (e) {
    // Ignore errors
  }
  return servers;
}

/**
 * Find TCP ports a given process is listening on.
 */
export function findPorts(pid: number): number[] {
  const platform = os.platform();
  if (platform === 'win32') return findPortsWindows(pid);
  return findPortsMacos(pid);
}

function findPortsMacos(pid: number): number[] {
  const ports: number[] = [];
  try {
    const output = execSync(`lsof -p ${pid} -i TCP -P -n`, { encoding: 'utf-8', timeout: 10000 });
    const lines = output.split('\n');
    for (const line of lines) {
      if (line.includes('LISTEN') && (line.includes('language_') || line.includes('agy'))) {
        const match = line.match(/:(\d+)\s+\(LISTEN\)/);
        if (match) ports.push(parseInt(match[1], 10));
      }
    }
  } catch (e) {
    // Ignore
  }
  return ports;
}

function findPortsWindows(pid: number): number[] {
  const ports: number[] = [];
  try {
    const output = execSync('netstat -ano', { encoding: 'utf-8', timeout: 10000 });
    const lines = output.split('\n');
    for (const line of lines) {
      if (line.includes('LISTENING') && line.includes(pid.toString())) {
        const match = line.match(/127\.0\.0\.1:(\d+)/);
        if (match) {
          const port = parseInt(match[1], 10);
          if (!ports.includes(port)) ports.push(port);
        }
      }
    }
  } catch (e) {
    // Ignore
  }
  return ports;
}

export interface CascadeCatalogEntry {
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
    [key: string]: any;
  };
}

/**
 * Normalize SQLite or API timestamp strings into ISO 8601 format for consistent sorting.
 */
function normalizeTimestamp(ts?: string): string {
  if (!ts) return "";
  const trimmed = String(ts).trim();
  if (!trimmed) return "";
  // Convert "2026-06-01 09:49:25.5392346+00:00" -> "2026-06-01T09:49:25.5392346+00:00"
  const isoCandidate = trimmed.includes(" ") && !trimmed.includes("T")
    ? trimmed.replace(" ", "T")
    : trimmed;
  const parsed = new Date(isoCandidate);
  return isNaN(parsed.getTime()) ? trimmed : parsed.toISOString();
}

/**
 * Format a Cascade title with optional Subagent prefix.
 */
export function formatCascadeTitle(
  rawTitle?: string,
  preview?: string,
  agentName?: string,
  cascadeId?: string
): string {
  const base = (rawTitle || preview || "").trim();
  const agent = (agentName || "").trim();
  if (agent) {
    return `[${agent}] ${base || (cascadeId ? cascadeId.slice(0, 8) : "Subagent")}`;
  }
  return base;
}

/**
 * Standardize URI for path comparison.
 */
export function normalizeUri(uri: string): string {
  try {
    const decoded = decodeURIComponent(uri);
    const url = new URL(decoded);
    return decodeURIComponent(url.toString()).toLowerCase().replace(/\/$/, "");
  } catch {
    return decodeURIComponent(uri).toLowerCase().replace(/\/$/, "");
  }
}

/**
 * Check if a conversation matches the specified workspace URI.
 */
export function isCurrentWorkspace(conv: any, targetUri: string): boolean {
  const metadata = conv.metadata || {};
  const workspaces = metadata.workspaces || metadata.trajectoryMetadata?.workspaces || [];
  if (!Array.isArray(workspaces)) return false;

  const normalizedTarget = normalizeUri(targetUri);
  return workspaces.some((w: any) => {
    const wsUri = typeof w === "string" ? w : w?.workspaceFolderAbsoluteUri;
    if (!wsUri) return false;
    const normalizedWs = normalizeUri(wsUri);
    return (
      normalizedTarget === normalizedWs ||
      normalizedTarget.startsWith(normalizedWs + "/")
    );
  });
}

/**
 * Gather all Cascade summaries using the hybrid strategy (Summaries DB + Active/Search APIs + Physical .db scan).
 */
export async function gatherConversations(
  endpointOrPort: WorkingEndpoint | number,
  csrfOrDirs?: string | string[],
  maybeDirs?: string[]
): Promise<CascadeCatalogEntry[]> {
  let endpoint: WorkingEndpoint;
  let agDirs: string[];

  if (typeof endpointOrPort === "number") {
    endpoint = {
      port: endpointOrPort,
      csrf: typeof csrfOrDirs === "string" ? csrfOrDirs : "",
      pid: 0,
      protocol: "https",
    };
    agDirs = Array.isArray(maybeDirs) ? maybeDirs : DEFAULT_AG_DIRS;
  } else {
    endpoint = endpointOrPort;
    agDirs = Array.isArray(csrfOrDirs) ? csrfOrDirs : DEFAULT_AG_DIRS;
  }

  const catalog = new Map<string, CascadeCatalogEntry["metadata"]>();
  let hasAnyDbStorage = false;

  // 1. Read Summaries Database (conversation_summaries.db)
  for (const agDir of agDirs) {
    const sumDbPath = path.join(agDir, "conversation_summaries.db");
    if (!fs.existsSync(sumDbPath)) continue;
    hasAnyDbStorage = true;
    try {
      const db = new DatabaseSync(sumDbPath, { open: true, readOnly: true });
      try {
        const rows = db
          .prepare(
            `SELECT conversation_id, title, preview, step_count, last_modified_time, workspace_uris, status, agent_name, parent_conversation_id, nesting_depth FROM conversation_summaries`
          )
          .all() as any[];
        for (const row of rows) {
          const id = String(row.conversation_id || "");
          if (!id || catalog.has(id)) continue;
          let workspaces: Array<{ workspaceFolderAbsoluteUri: string }> = [];
          if (row.workspace_uris) {
            try {
              const uris = JSON.parse(String(row.workspace_uris));
              if (Array.isArray(uris)) {
                workspaces = uris
                  .filter(Boolean)
                  .map((u: string) => ({ workspaceFolderAbsoluteUri: String(u) }));
              }
            } catch {
              // Ignore invalid JSON
            }
          }
          catalog.set(id, {
            title: row.title ? String(row.title) : "",
            preview: row.preview ? String(row.preview) : "",
            stepCount: Number(row.step_count) || 0,
            lastModifiedTime: normalizeTimestamp(row.last_modified_time),
            status: row.status ? String(row.status) : undefined,
            workspaces,
            agentName: row.agent_name ? String(row.agent_name) : undefined,
            parentConversationId: row.parent_conversation_id
              ? String(row.parent_conversation_id)
              : undefined,
            nestingDepth: row.nesting_depth ? Number(row.nesting_depth) : undefined,
            sourceFormat: "db",
          });
        }
      } finally {
        db.close();
      }
    } catch {
      // Fallback to API if SQLite fails
    }
  }

  // 2. Merge active in-memory trajectories from GetAllCascadeTrajectories
  const activeSummaries =
    (await getAllTrajectories(endpoint.port, endpoint.csrf, endpoint.protocol)) || {};
  for (const [id, rawMeta] of Object.entries<any>(activeSummaries)) {
    const existing = catalog.get(id) || {};
    const apiTitle = rawMeta.title || rawMeta.annotations?.title || rawMeta.summary || "";
    const apiWorkspaces =
      rawMeta.workspaces || rawMeta.trajectoryMetadata?.workspaces || existing.workspaces || [];
    catalog.set(id, {
      ...existing,
      ...rawMeta,
      title: apiTitle || existing.title || "",
      stepCount: rawMeta.stepCount || existing.stepCount || 0,
      lastModifiedTime:
        normalizeTimestamp(rawMeta.lastModifiedTime) || existing.lastModifiedTime || "",
      createdTime:
        normalizeTimestamp(rawMeta.createdTime || rawMeta.trajectoryMetadata?.createdAt) ||
        existing.createdTime,
      workspaces: apiWorkspaces,
      sourceFormat: existing.sourceFormat || "api",
    });
  }

  // 3. If SQLite was empty/unavailable, query SearchConversations API
  if (catalog.size <= Object.keys(activeSummaries).length) {
    const searchResults = await searchConversations(
      endpoint.port,
      endpoint.csrf,
      endpoint.protocol
    );
    for (const item of searchResults) {
      const id = item.cascadeId || item.conversationId;
      if (!id) continue;
      const existing = catalog.get(id) || {};
      catalog.set(id, {
        ...existing,
        title: existing.title || item.title || "",
        preview: existing.preview || item.snippet || "",
        lastModifiedTime:
          existing.lastModifiedTime || normalizeTimestamp(item.lastModifiedTime) || "",
        sourceFormat: existing.sourceFormat || "api",
      });
    }
  }

  // 4. Scan physical .db files (and legacy .pb files ONLY if no 2.x .db storage is active)
  const dbFilePaths = new Map<string, string>();
  const pbFilePaths = new Map<string, string>();

  for (const agDir of agDirs) {
    for (const subDir of ["conversations", "implicit"]) {
      const fullPath = path.join(agDir, subDir);
      if (!fs.existsSync(fullPath)) continue;
      const files = fs.readdirSync(fullPath);
      for (const f of files) {
        if (f.endsWith(".db")) {
          hasAnyDbStorage = true;
          const id = path.parse(f).name;
          if (!dbFilePaths.has(id)) dbFilePaths.set(id, path.join(fullPath, f));
        } else if (f.endsWith(".pb")) {
          const id = path.parse(f).name;
          if (!pbFilePaths.has(id)) pbFilePaths.set(id, path.join(fullPath, f));
        }
      }
    }
  }

  for (const [id, dbPath] of dbFilePaths.entries()) {
    const existing = catalog.get(id) || {};
    if (!existing.lastModifiedTime) {
      try {
        existing.lastModifiedTime = fs.statSync(dbPath).mtime.toISOString();
      } catch {}
    }
    existing.sourceFormat = "db";
    catalog.set(id, existing);
  }

  // Only include legacy .pb files if no 2.x .db storage exists (pure 1.x legacy environment)
  if (!hasAnyDbStorage) {
    for (const [id, pbPath] of pbFilePaths.entries()) {
      const existing = catalog.get(id) || {};
      if (!existing.lastModifiedTime) {
        try {
          existing.lastModifiedTime = fs.statSync(pbPath).mtime.toISOString();
        } catch {}
      }
      existing.sourceFormat = "pb";
      catalog.set(id, existing);
    }
  }

  // 5. Hydrate missing metadata (workspaces / stepCount) for unindexed .db entries via GetConversationMetadata
  const conversations: CascadeCatalogEntry[] = [];
  for (const [cascadeId, meta] of catalog.entries()) {
    if (
      meta.sourceFormat === "db" &&
      (!meta.workspaces || meta.workspaces.length === 0 || !meta.stepCount)
    ) {
      const remoteMeta = await getConversationMetadata(
        endpoint.port,
        endpoint.csrf,
        cascadeId,
        endpoint.protocol
      );
      if (remoteMeta) {
        if (remoteMeta.numSteps && !meta.stepCount) {
          meta.stepCount = Number(remoteMeta.numSteps);
        }
        const m = remoteMeta.metadata || {};
        if (m.workspaces && (!meta.workspaces || meta.workspaces.length === 0)) {
          meta.workspaces = m.workspaces;
        }
        if (m.createdAt && !meta.createdTime) {
          meta.createdTime = normalizeTimestamp(m.createdAt);
        }
      }
    }

    const title = formatCascadeTitle(meta.title, meta.preview, meta.agentName, cascadeId);
    const stepCount = meta.stepCount || 1000;

    conversations.push({
      cascade_id: cascadeId,
      title,
      step_count: stepCount,
      metadata: meta,
    });
  }

  conversations.sort((a, b) => {
    const timeA = a.metadata.lastModifiedTime || "";
    const timeB = b.metadata.lastModifiedTime || "";
    return timeB.localeCompare(timeA);
  });

  return conversations;
}

/**
 * Find the first working Hub Daemon or LanguageServer endpoint.
 */
export async function findWorkingEndpoint(
  servers: ServerInstance[],
  manualPort?: number,
  manualToken?: string,
  agDirs: string[] = DEFAULT_AG_DIRS
): Promise<WorkingEndpoint | null> {
  if (manualPort && manualToken) {
    const httpsOk = await callApi(manualPort, manualToken, "GetAllCascadeTrajectories", {}, 3000, "https");
    if (httpsOk !== null) {
      return { port: manualPort, csrf: manualToken, pid: 0, protocol: "https" };
    }
    const httpOk = await callApi(manualPort, manualToken, "GetAllCascadeTrajectories", {}, 3000, "http");
    if (httpOk !== null) {
      return { port: manualPort, csrf: manualToken, pid: 0, protocol: "http" };
    }
    return { port: manualPort, csrf: manualToken, pid: 0, protocol: "https" };
  }

  // 1. Try Hub Daemon JSON files first
  const daemonCandidates = discoverDaemonFiles(agDirs);
  for (const candidate of daemonCandidates) {
    if (candidate.httpsPort) {
      const res = await callApi(candidate.httpsPort, candidate.csrf, "GetAllCascadeTrajectories", {}, 2000, "https");
      if (res !== null) {
        return {
          port: candidate.httpsPort,
          csrf: candidate.csrf,
          pid: candidate.pid,
          protocol: "https",
          lsVersion: candidate.lsVersion,
        };
      }
    }
    if (candidate.hubPort) {
      const res = await callApi(candidate.hubPort, candidate.csrf, "GetAllCascadeTrajectories", {}, 2000, "http");
      if (res !== null) {
        return {
          port: candidate.hubPort,
          csrf: candidate.csrf,
          pid: candidate.pid,
          protocol: "http",
          lsVersion: candidate.lsVersion,
        };
      }
    }
  }

  // 2. Fallback to discovered OS processes
  for (const srv of servers) {
    const ports = findPorts(srv.pid);
    if (srv.hubPort && !ports.includes(srv.hubPort)) {
      ports.unshift(srv.hubPort);
    }
    for (const port of ports) {
      for (const protocol of ["https", "http"] as EndpointProtocol[]) {
        const result = await callApi(port, srv.csrf, "GetAllCascadeTrajectories", {}, 2000, protocol);
        if (result !== null) {
          return { port, csrf: srv.csrf, pid: srv.pid, protocol, lsVersion: srv.lsVersion };
        }
      }
    }
  }
  return null;
}
