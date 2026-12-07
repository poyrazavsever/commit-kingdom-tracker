import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** The Commit Kingdom Tracker extension on the VS Code Marketplace and Open VSX (publisher commitkingdom, 2026-11-04). */
export const EXTENSION_ID = 'commitkingdom.commit-kingdom-tracker';
/**
 * The id the extension had before the stores (Tudi Daily's publisher). Desktop 0.2.0 and earlier installed it; it is
 * removed when the new one goes in, so no editor counts twice.
 */
export const LEGACY_EXTENSION_ID = 'tudidaily.tudi-tracker';

export type EditorId = 'vscode' | 'vscode-insiders' | 'cursor' | 'windsurf' | 'vscodium' | 'antigravity';
/** `cli` starts the editor's command line; `app` is the editor itself, whose icon the window shows. */
export type EditorCandidate = { id: EditorId; name: string; cli: string; app: string };
export type Editor = EditorCandidate & { hasExtension: boolean };

/**
 * Where the VS Code family keeps its command-line launcher. Found by install location, not PATH: Cursor, for one,
 * puts its own `code` on PATH, so `code` alone would install into the wrong editor.
 */
export function editorCandidates(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = homedir(), root = '/'): EditorCandidate[] {
  if (platform === 'win32') {
    const local = join(env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'Programs');
    const programs = env.ProgramFiles ?? 'C:\\Program Files';
    return [
      // The launcher sits in <install>\bin (Cursor: <install>\resources\app\bin); the editor's .exe in <install>.
      { id: 'vscode', name: 'VS Code', cli: [join(local, 'Microsoft VS Code', 'bin', 'code.cmd'), join(programs, 'Microsoft VS Code', 'bin', 'code.cmd')], exe: 'Code.exe', depth: 1 },
      { id: 'vscode-insiders', name: 'VS Code Insiders', cli: [join(local, 'Microsoft VS Code Insiders', 'bin', 'code-insiders.cmd'), join(programs, 'Microsoft VS Code Insiders', 'bin', 'code-insiders.cmd')], exe: 'Code - Insiders.exe', depth: 1 },
      { id: 'cursor', name: 'Cursor', cli: [join(local, 'cursor', 'resources', 'app', 'bin', 'cursor.cmd')], exe: 'Cursor.exe', depth: 3 },
      { id: 'windsurf', name: 'Windsurf', cli: [join(local, 'Windsurf', 'bin', 'windsurf.cmd')], exe: 'Windsurf.exe', depth: 1 },
      { id: 'vscodium', name: 'VSCodium', cli: [join(local, 'VSCodium', 'bin', 'codium.cmd'), join(programs, 'VSCodium', 'bin', 'codium.cmd')], exe: 'VSCodium.exe', depth: 1 },
      { id: 'antigravity', name: 'Antigravity', cli: [join(local, 'Antigravity IDE', 'bin', 'antigravity-ide.cmd')], exe: 'Antigravity IDE.exe', depth: 1 },
    ].flatMap(editor => first(editor, cli => join(up(dirname(cli), editor.depth), editor.exe)));
  }
  if (platform === 'darwin') {
    const app = (bundle: string, bin: string) => ['/Applications', join(home, 'Applications')].map(root => join(root, bundle, 'Contents', 'Resources', 'app', 'bin', bin));
    return [
      { id: 'vscode', name: 'VS Code', cli: app('Visual Studio Code.app', 'code') },
      { id: 'vscode-insiders', name: 'VS Code Insiders', cli: app('Visual Studio Code - Insiders.app', 'code') },
      { id: 'cursor', name: 'Cursor', cli: app('Cursor.app', 'cursor') },
      { id: 'windsurf', name: 'Windsurf', cli: app('Windsurf.app', 'windsurf') },
      { id: 'vscodium', name: 'VSCodium', cli: app('VSCodium.app', 'codium') },
      { id: 'antigravity', name: 'Antigravity', cli: app('Antigravity IDE.app', 'antigravity-ide') },
    ].flatMap(editor => first(editor, cli => cli.slice(0, cli.indexOf('.app') + 4)));
  }
  if (platform === 'linux') {
    // Distribution packages (deb/rpm) put the launcher on /usr/bin and the editor under /usr/share or /opt; Snap and
    // Flatpak have their own exports; Cursor and others also ship as an AppImage linked into ~/.local/bin.
    const at = (...parts: string[]) => join(root, ...parts);
    const flatpak = (id: string) => [at('var', 'lib', 'flatpak', 'exports', 'bin', id), join(home, '.local', 'share', 'flatpak', 'exports', 'bin', id)];
    const local = (bin: string) => join(home, '.local', 'bin', bin);
    return [
      { id: 'vscode', name: 'VS Code', cli: [at('usr', 'bin', 'code'), at('usr', 'share', 'code', 'bin', 'code'), at('snap', 'bin', 'code'), ...flatpak('com.visualstudio.code')], share: 'code', icons: ['vscode', 'code', 'com.visualstudio.code'] },
      { id: 'vscode-insiders', name: 'VS Code Insiders', cli: [at('usr', 'bin', 'code-insiders'), at('usr', 'share', 'code-insiders', 'bin', 'code-insiders'), at('snap', 'bin', 'code-insiders')], share: 'code-insiders', icons: ['vscode-insiders', 'code-insiders'] },
      { id: 'cursor', name: 'Cursor', cli: [at('usr', 'bin', 'cursor'), at('usr', 'share', 'cursor', 'bin', 'cursor'), at('opt', 'cursor', 'resources', 'app', 'bin', 'cursor'), at('opt', 'Cursor', 'resources', 'app', 'bin', 'cursor'), local('cursor')], share: 'cursor', icons: ['cursor', 'co.anysphere.cursor'] },
      { id: 'windsurf', name: 'Windsurf', cli: [at('usr', 'bin', 'windsurf'), at('usr', 'share', 'windsurf', 'bin', 'windsurf'), local('windsurf')], share: 'windsurf', icons: ['windsurf'] },
      { id: 'vscodium', name: 'VSCodium', cli: [at('usr', 'bin', 'codium'), at('usr', 'share', 'codium', 'bin', 'codium'), at('snap', 'bin', 'codium'), ...flatpak('com.vscodium.codium')], share: 'codium', icons: ['vscodium', 'codium', 'com.vscodium.codium'] },
      { id: 'antigravity', name: 'Antigravity', cli: [at('usr', 'bin', 'antigravity'), at('usr', 'bin', 'antigravity-ide'), at('usr', 'share', 'antigravity', 'bin', 'antigravity'), local('antigravity')], share: 'antigravity', icons: ['antigravity', 'antigravity-ide'] },
    ].flatMap(editor => first(editor, cli => linuxIcon(root, editor.share, editor.icons) ?? cli));
  }
  return [];
}

/**
 * Linux keeps no icon inside the launcher: the editor's PNG from its own package (VS Code family:
 * resources/app/resources/linux/<name>.png) or the desktop icon theme. The icon reader opens the .png as it is.
 */
export function linuxIcon(root: string, share: string, names: string[]): string | null {
  const at = (...parts: string[]) => join(root, ...parts);
  const candidates = [
    ...names.map(name => at('usr', 'share', share, 'resources', 'app', 'resources', 'linux', `${name}.png`)),
    ...names.flatMap(name => ['512x512', '256x256', '128x128'].map(size => at('usr', 'share', 'icons', 'hicolor', size, 'apps', `${name}.png`))),
    ...names.map(name => at('usr', 'share', 'pixmaps', `${name}.png`)),
  ];
  return candidates.find(path => existsSync(path)) ?? null;
}

function up(path: string, levels: number): string {
  return levels === 0 ? path : up(dirname(path), levels - 1);
}

/** Keeps the editor when one of its launcher paths exists, with that path and the editor app beside it. */
function first(editor: { id: string; name: string; cli: string[] }, appOf: (cli: string) => string): EditorCandidate[] {
  const cli = editor.cli.find(path => existsSync(path));
  return cli ? [{ id: editor.id as EditorId, name: editor.name, cli, app: appOf(cli) }] : [];
}

export type RunEditorCli = (cli: string, args: string[]) => Promise<string>;

/** Local builds and packaged Desktop carry the VSIX until the extension is available in editor marketplaces. */
export function extensionSource(resources: string, developmentVsix: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env.TUDI_VSIX) return env.TUDI_VSIX;
  const bundled = join(resources, 'extensions', 'tudi-tracker.vsix');
  if (existsSync(bundled)) return bundled;
  if (existsSync(developmentVsix)) return developmentVsix;
  return EXTENSION_ID;
}

/** Each installed editor, and whether the Tudi Tracker extension is already in it. */
export async function findEditors(run: RunEditorCli = runEditorCli, candidates = editorCandidates()): Promise<Editor[]> {
  return Promise.all(
    candidates.map(async editor => {
      try {
        const listed = (await run(editor.cli, ['--list-extensions'])).split(/\r?\n/).map(line => line.trim().toLowerCase());
        return { ...editor, hasExtension: listed.includes(EXTENSION_ID) };
      } catch {
        return { ...editor, hasExtension: false };
      }
    }),
  );
}

/**
 * Installs the resolved local/bundled VSIX; the marketplace id is only the final fallback after publication.
 */
export async function installExtension(editor: EditorCandidate, run: RunEditorCli = runEditorCli, source = process.env.TUDI_VSIX || EXTENSION_ID): Promise<void> {
  await run(editor.cli, ['--install-extension', source, '--force']);
  // Usually not there: the editor's refusal is the expected answer.
  await run(editor.cli, ['--uninstall-extension', LEGACY_EXTENSION_ID]).catch(() => undefined);
}

/** Editor launchers on Windows are .cmd files, which Node only starts through cmd.exe. */
export function runEditorCli(cli: string, args: string[]): Promise<string> {
  const windows = process.platform === 'win32';
  const quote = (value: string) => `"${value.replace(/"/g, '')}"`;
  const [file, argv] = windows ? [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${[cli, ...args].map(quote).join(' ')}"`]] : [cli, args];
  // Tudi Desktop is itself Electron; the editor's launcher must not inherit that.
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve, reject) => {
    execFile(file, argv, { timeout: 120_000, windowsHide: true, windowsVerbatimArguments: windows, env }, (error, stdout, stderr) => {
      if (error) reject(new Error((stderr || error.message).trim()));
      else resolve(stdout);
    });
  });
}
