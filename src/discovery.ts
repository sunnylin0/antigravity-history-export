import { execSync } from 'child_process';
import os from 'os';
import { callApi } from './api.js';

export interface ServerInstance {
  pid: number;
  csrf: string;
  cmd: string;
}

/**
 * Discover all running Antigravity LanguageServer processes.
 */
export async function discoverLanguageServers(): Promise<ServerInstance[]> {
  const platform = os.platform();
  if (platform === 'darwin') return discoverMacos();
  if (platform === 'win32') return discoverWindows();
  return [];
}

function discoverMacos(): ServerInstance[] {
  const servers: ServerInstance[] = [];
  try {
    const pgrepOutput = execSync('pgrep -f language_server_macos', { encoding: 'utf-8' });
    const pids = pgrepOutput.trim().split('\n');
    for (const pidStr of pids) {
      const pid = parseInt(pidStr.trim(), 10);
      if (isNaN(pid)) continue;
      const cmdOutput = execSync(`ps -p ${pid} -o args=`, { encoding: 'utf-8' }).trim();
      const csrfMatch = cmdOutput.match(/--csrf_token\s+(\S+)/);
      servers.push({
        pid,
        csrf: csrfMatch ? csrfMatch[1] : '',
        cmd: cmdOutput
      });
    }
  } catch (e) {
    // Ignore errors from missing processes
  }
  return servers;
}

function discoverWindows(): ServerInstance[] {
  const servers: ServerInstance[] = [];
  try {
    const psCommand = `Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'language_server*' } | Select-Object ProcessId, CommandLine | ConvertTo-Json`;
    const result = execSync(`powershell -Command "${psCommand}"`, { encoding: 'utf-8', timeout: 15000 }).trim();
    if (!result) return [];
    
    let data = JSON.parse(result);
    if (!Array.isArray(data)) data = [data];

    for (const proc of data) {
      const cmd = proc.CommandLine || '';
      const pid = proc.ProcessId;
      const csrfMatch = cmd.match(/--csrf_token\s+(\S+)/);
      servers.push({
        pid,
        csrf: csrfMatch ? csrfMatch[1] : '',
        cmd
      });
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
      if (line.includes('LISTEN') && line.includes('language_')) {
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

/**
 * Find the first working LanguageServer endpoint.
 */
export async function findWorkingEndpoint(
  servers: ServerInstance[],
  manualPort?: number,
  manualToken?: string
) {
  if (manualPort && manualToken) {
    return { port: manualPort, csrf: manualToken, pid: 0 };
  }

  for (const srv of servers) {
    const ports = findPorts(srv.pid);
    for (const port of ports) {
      const result = await callApi(port, srv.csrf, "GetAllCascadeTrajectories", {}, 3000);
      if (result !== null) {
        return { port, csrf: srv.csrf, pid: srv.pid };
      }
    }
  }
  return null;
}
