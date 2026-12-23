import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type CliSettings = { cliPath: string; apiUrl: string; plugin: string };

/** tudi-cli: the configured path, then ~/.tudi/tudi-cli, then whatever is on PATH. */
export function findCli(configured: string): string {
  if (configured && existsSync(configured)) return configured;
  const name = process.platform === 'win32' ? 'tudi-cli.exe' : 'tudi-cli';
  const home = join(homedir(), '.tudi', name);
  return existsSync(home) ? home : name;
}

export function heartbeatArgs(file: string, isWrite: boolean, settings: CliSettings, humanLines = 0): string[] {
  const args = ['--entity', file, '--plugin', settings.plugin, '--human-line-changes', String(humanLines)];
  if (isWrite) args.push('--write');
  if (settings.apiUrl) args.push('--api-url', settings.apiUrl);
  return args;
}

/** What an AI agent did, as one heartbeat (ai.ts): a file it changed, or the agent itself running in a terminal. */
export type AiWork = { file: string; aiLines: number; isWrite: boolean } | { agent: string; project: string };

/**
 * An "ai coding" heartbeat: the agent's lines go as --ai-line-changes and the person's as zero, so the server counts
 * the minutes as AI-assisted. A terminal agent has no file: it is an app heartbeat in the workspace's project, which
 * tudi-cli sends only as a salted hash.
 */
export function aiHeartbeatArgs(work: AiWork, settings: CliSettings): string[] {
  const args = 'file' in work
    ? ['--entity', work.file, '--ai-line-changes', String(work.aiLines), '--human-line-changes', '0']
    : ['--entity', work.agent, '--entity-type', 'app', '--project', work.project];
  args.push('--category', 'ai coding', '--plugin', settings.plugin);
  if ('file' in work && work.isWrite) args.push('--write');
  if (settings.apiUrl) args.push('--api-url', settings.apiUrl);
  return args;
}

/** Starts an AI heartbeat without waiting, like sendHeartbeat. */
export function sendAiHeartbeat(work: AiWork, settings: CliSettings): void {
  start(aiHeartbeatArgs(work, settings), settings);
}

/**
 * Starts a heartbeat and does not wait for it: the editor never blocks on the CLI. Errors are swallowed; the CLI keeps
 * an offline queue and retries on its own.
 */
export function sendHeartbeat(file: string, isWrite: boolean, settings: CliSettings, humanLines = 0): void {
  start(heartbeatArgs(file, isWrite, settings, humanLines), settings);
}

function start(args: string[], settings: CliSettings): void {
  try {
    const child = spawn(findCli(settings.cliPath), args, { detached: false, stdio: 'ignore', windowsHide: true });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // No CLI yet: the status bar asks the user to install it.
  }
}

/** Runs a CLI command that answers on stdout (--today) with a time limit. */
export function runCli(args: string[], settings: CliSettings, timeoutMs = 30_000): Promise<string> {
  const all = settings.apiUrl ? [...args, '--api-url', settings.apiUrl] : args;
  return new Promise((resolve, reject) => {
    execFile(findCli(settings.cliPath), [...all, '--plugin', settings.plugin], { timeout: timeoutMs, windowsHide: true }, (error, stdout, stderr) => {
      if (error) reject(new Error((stderr || error.message).trim()));
      else resolve(stdout.trim());
    });
  });
}
