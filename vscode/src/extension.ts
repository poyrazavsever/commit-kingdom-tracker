import { unwatchFile, watchFile } from 'node:fs';
import * as vscode from 'vscode';
import { basename } from 'node:path';
import { agentOf, isIgnored, nextAgentBeat, OwnSaves, Throttle } from './ai';
import { CliSettings, runCli, sendAiHeartbeat, sendHeartbeat } from './cli';
import { configPath, isSignedIn, SETUP_URL } from './config';
import { HeartbeatGate } from './gate';
import { LineCounter } from './lines';

const TODAY_EVERY_MS = 5 * 60 * 1000;

/** The terminal shell-integration events (VS Code 1.93+), looked up at run time so older editors keep working. */
type ShellExecution = { commandLine: { value: string }; cwd?: vscode.Uri };
type ShellExecutionEvent = { execution: ShellExecution };
type TerminalEvents = {
  onDidStartTerminalShellExecution?: vscode.Event<ShellExecutionEvent>;
  onDidEndTerminalShellExecution?: vscode.Event<ShellExecutionEvent>;
};

/**
 * Commit Kingdom Tracker for VS Code, Cursor, Windsurf, VSCodium and Antigravity (ADR-024): reports coding to tudi-cli, which
 * strips everything private before anything leaves the computer. The extension itself never reads file contents.
 * Signing in belongs to Commit Kingdom Desktop (ADR-027): it writes the key to tudi-cli's config and installs tudi-cli; until
 * then the extension sends nothing and points to Commit Kingdom Desktop.
 */
export function activate(context: vscode.ExtensionContext): void {
  const gate = new HeartbeatGate();
  const lines = new LineCounter();
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10);
  status.command = 'tudi.today';
  status.text = '$(flame) Kingdom';
  status.tooltip = 'Commit Kingdom Tracker';
  status.show();

  const settings = (): CliSettings => {
    const config = vscode.workspace.getConfiguration('tudi');
    const version = (context.extension.packageJSON as { version: string }).version;
    return { cliPath: config.get<string>('cliPath', ''), apiUrl: config.get<string>('apiUrl', ''), plugin: `vscode/${vscode.version} tudi-vscode/${version}` };
  };

  let signedIn = isSignedIn();

  // AI work the person does not type (ai.ts): its own gate and line counts, apart from the person's.
  const aiGate = new HeartbeatGate();
  const aiLines = new LineCounter();
  const aiTouched = new Set<string>();
  const ownSaves = new OwnSaves();
  const throttle = new Throttle();
  const aiBeat = (file: string, isWrite: boolean, force = false) => {
    if (!signedIn || isIgnored(file)) return;
    const now = Date.now();
    // The lines wait for the file's next heartbeat when the throttle holds this one back.
    if (aiGate.shouldSend(file, force, now) && throttle.take(now)) sendAiHeartbeat({ file, aiLines: aiLines.take(file), isWrite }, settings());
  };

  const beat = (document: vscode.TextDocument | undefined, isWrite: boolean) => {
    if (!signedIn || !document || document.uri.scheme !== 'file') return;
    const file = document.uri.fsPath;
    // Lines gather between heartbeats and go with the next one for this file.
    if (gate.shouldSend(file, isWrite, Date.now())) sendHeartbeat(file, isWrite, settings(), lines.take(file));
  };

  const refreshToday = async () => {
    signedIn = isSignedIn();
    if (!signedIn) {
      status.text = '$(flame) Commit Kingdom: set up';
      status.tooltip = 'Install Commit Kingdom Desktop and sign in to count your coding.';
      status.command = 'tudi.setup';
      return;
    }
    status.command = 'tudi.today';
    try {
      const today = await runCli(['--today'], settings());
      status.text = `$(flame) ${today || 'Kingdom'}`;
      status.tooltip = 'Commit Kingdom Tracker: today';
    } catch {
      // Signed in, but tudi-cli is missing or cannot answer: Commit Kingdom Desktop installs and updates it.
      status.text = '$(flame) Kingdom';
      status.tooltip = 'Commit Kingdom Tracker: open Commit Kingdom Desktop to finish setting up.';
    }
  };

  context.subscriptions.push(
    status,
    vscode.workspace.onDidChangeTextDocument(event => {
      if (event.contentChanges.length === 0 || event.document.uri.scheme !== 'file') return;
      const file = event.document.uri.fsPath;
      // A document that is not in front of the person changes: an agent in the editor is writing it.
      if (event.document !== vscode.window.activeTextEditor?.document) {
        if (!vscode.window.visibleTextEditors?.some(editor => editor.document === event.document)) {
          aiLines.add(file, event.contentChanges);
          aiTouched.add(file);
          aiBeat(file, false);
        }
        return;
      }
      lines.add(file, event.contentChanges);
      beat(event.document, false);
    }),
    // Marked before the write, so the file watcher never takes the editor's own save for an agent's.
    vscode.workspace.onWillSaveTextDocument?.(event => {
      if (event.document.uri.scheme === 'file') ownSaves.mark(event.document.uri.fsPath, Date.now());
    }) ?? { dispose() {} },
    vscode.workspace.onDidSaveTextDocument(document => {
      if (document.uri.scheme === 'file') ownSaves.mark(document.uri.fsPath, Date.now());
      // Saving a file an agent changed out of sight is the agent's save.
      if (document.uri.scheme === 'file' && aiTouched.delete(document.uri.fsPath)) aiBeat(document.uri.fsPath, true, true);
      else beat(document, true);
    }),
    vscode.window.onDidChangeActiveTextEditor(editor => beat(editor?.document, false)),
    vscode.commands.registerCommand('tudi.setup', () => vscode.env.openExternal(vscode.Uri.parse(SETUP_URL))),
    vscode.commands.registerCommand('tudi.today', () => refreshToday()),
  );

  watchAgents(context, aiBeat, ownSaves, () => signedIn, settings);

  void refreshToday();
  const timer = setInterval(() => void refreshToday(), TODAY_EVERY_MS);
  // Signing in or out in Commit Kingdom Desktop shows up within a few seconds.
  const config = configPath();
  watchFile(config, { interval: 5000 }, () => void refreshToday());
  context.subscriptions.push({ dispose: () => clearInterval(timer) }, { dispose: () => unwatchFile(config) });
}

export function deactivate(): void {}

/**
 * Agents outside the editor's documents: files written on disk by another program in the open workspace (an agent in a
 * terminal), and AI agents started in the integrated terminal, which get an "ai coding" heartbeat about every two
 * minutes while they run. Everything is looked up at run time: an editor without these APIs simply skips them.
 */
function watchAgents(
  context: vscode.ExtensionContext,
  aiBeat: (file: string, isWrite: boolean) => void,
  ownSaves: OwnSaves,
  signedIn: () => boolean,
  settings: () => CliSettings,
): void {
  const watcher = vscode.workspace.createFileSystemWatcher?.('**/*', false, false, true);
  if (watcher) {
    const onDisk = (uri: vscode.Uri) => {
      if (uri.scheme !== 'file' || ownSaves.isOwn(uri.fsPath, Date.now())) return;
      // A file open with unsaved edits is the editor's; one written from outside is an agent's (or a tool's: isIgnored).
      if (vscode.workspace.textDocuments?.some(document => document.uri.fsPath === uri.fsPath && document.isDirty)) return;
      aiBeat(uri.fsPath, true);
    };
    context.subscriptions.push(watcher, watcher.onDidChange(onDisk), watcher.onDidCreate(onDisk));
  }

  const terminals = vscode.window as unknown as TerminalEvents;
  if (!terminals.onDidStartTerminalShellExecution || !terminals.onDidEndTerminalShellExecution) return;
  const running = new Map<ShellExecution, NodeJS.Timeout>();
  const send = (execution: ShellExecution, agent: string) => {
    if (signedIn()) {
      const folder = (execution.cwd && vscode.workspace.getWorkspaceFolder?.(execution.cwd)) ?? vscode.workspace.workspaceFolders?.[0];
      sendAiHeartbeat({ agent, project: folder ? folder.name : basename(execution.cwd?.fsPath ?? 'terminal') }, settings());
    }
    running.set(execution, setTimeout(() => send(execution, agent), nextAgentBeat()));
  };
  context.subscriptions.push(
    terminals.onDidStartTerminalShellExecution(({ execution }) => {
      const agent = agentOf(execution.commandLine.value);
      if (agent) send(execution, agent);
    }),
    terminals.onDidEndTerminalShellExecution(({ execution }) => {
      clearTimeout(running.get(execution));
      running.delete(execution);
    }),
    { dispose: () => running.forEach(timer => clearTimeout(timer)) },
  );
}
