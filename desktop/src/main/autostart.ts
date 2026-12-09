import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Starting with the computer (on by default; the member can turn it off in the window or the tray menu).
 *
 * - Windows installer (NSIS): Electron's login item, the HKCU Run key, with `--hidden`.
 * - Microsoft Store (MSIX): a package cannot write a real Run key (HKCU writes stay inside the package), so the
 *   manifest declares a `windows.startupTask` (build/appxmanifest.xml) that passes `--hidden`; its state is read from
 *   the registry and switched on Windows' own Startup apps page.
 * - macOS: Electron's login item; `wasOpenedAtLogin` tells a login start apart.
 * - Linux has no login items, so Desktop writes the freedesktop autostart entry (~/.config/autostart) that every
 *   desktop environment reads. An AppImage runs from its own file (APPIMAGE), not from the folder it unpacks to for
 *   each run; a .deb install runs its executable in place.
 *
 * Started with the computer, Desktop stays in the tray and opens no window.
 */
export const HIDDEN_ARG = '--hidden';

/** The startup task's id in build/appxmanifest.xml. */
export const STORE_TASK_ID = 'CommitKingdomDesktopStartup';

/** Whether this run was started with the computer: such a run opens no window. */
export function startedAtLogin(argv: readonly string[], platform: NodeJS.Platform, wasOpenedAtLogin = false): boolean {
  return argv.includes(HIDDEN_ARG) || (platform === 'darwin' && wasOpenedAtLogin);
}

export type Settings = { openAtLogin: boolean };

/** Desktop's own settings (userData/settings.json); null before the first run that saves them (also 0.2.3 and older). */
export function loadSettings(path: string): Settings | null {
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8')) as Partial<Settings>;
    return { openAtLogin: saved.openAtLogin !== false };
  } catch {
    return null;
  }
}

/**
 * What starting with the computer should be at launch. The first run (no settings yet) turns it on: that is the
 * default. After that the system's own switch is the truth: a member who turned Desktop off in Task Manager, the
 * Startup apps page, macOS Login Items or GNOME Tweaks keeps it off, and the window shows it off.
 */
export function startupAtLaunch(saved: Settings | null, systemOn: boolean): boolean {
  return saved === null ? true : systemOn;
}

export function saveSettings(path: string, settings: Settings): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, `${JSON.stringify(settings, null, 2)}\n`);
}

export function autostartEntry(exec: string): string {
  const quoted = /[\s"'\\]/.test(exec) ? `"${exec.replace(/(["\\`$])/g, '\\$1')}"` : exec;
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Commit Kingdom Desktop',
    'Comment=Counts your coding for Commit Kingdom',
    `Exec=${quoted} ${HIDDEN_ARG}`,
    'Icon=commit-kingdom-desktop',
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

export function autostartPath(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'autostart', 'commit-kingdom-desktop.desktop');
}

/**
 * Writes the entry when it is missing or points at another copy (an AppImage moved, or replaced by an update, or an
 * entry from 0.2.3 without `--hidden`).
 */
export function enableLinuxAutostart(exec: string, path = autostartPath()): boolean {
  const entry = autostartEntry(exec);
  try {
    if (readFileSync(path, 'utf8') === entry) return false;
  } catch {
    // Not there yet.
  }
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, entry);
  return true;
}

export function disableLinuxAutostart(path = autostartPath()): void {
  rmSync(path, { force: true });
}

/** The member turned the entry off in the desktop's own startup settings (GNOME Tweaks, KDE): that choice stands. */
export function linuxAutostartTurnedOff(path = autostartPath()): boolean {
  try {
    const entry = readFileSync(path, 'utf8');
    return /^X-GNOME-Autostart-enabled=false$/m.test(entry) || /^Hidden=true$/m.test(entry);
  } catch {
    return false;
  }
}

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const APPROVED_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';

/** `reg query` output as name → data (names may hold spaces: Electron's is “electron.app.Commit Kingdom Desktop”). */
export function parseRegQuery(output: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const match = /^ {4}(.+?) {4}REG_\w+ {4}(.*)$/.exec(line);
    if (match) values.set(match[1], match[2].trim());
  }
  return values;
}

/**
 * Whether Windows starts this executable at login: a Run value that starts it, not turned off in Task Manager or the
 * Startup apps page (StartupApproved: an even first byte, or no entry at all, is on). Electron's own
 * getLoginItemSettings missed the value it had just written (0.2.4 install test), so the registry is read here.
 */
export function windowsRunsAtLogin(execPath: string, run: Map<string, string>, approved: Map<string, string>): boolean {
  const exe = execPath.toLowerCase();
  for (const [name, command] of run) {
    if (!command.toLowerCase().includes(exe)) continue;
    const flag = approved.get(name);
    if (!flag || parseInt(flag.slice(0, 2), 16) % 2 === 0) return true;
  }
  return false;
}

/** The Run value that starts this executable with exactly these arguments (Electron writes `"exe" --hidden`). */
export function windowsRunHasArgs(execPath: string, args: readonly string[], run: Map<string, string>): boolean {
  const expected = [`"${execPath}"`, ...args].join(' ').toLowerCase();
  return [...run.values()].some(command => command.toLowerCase() === expected);
}

export async function windowsRunState(): Promise<{ run: Map<string, string>; approved: Map<string, string> }> {
  const query = (key: string) =>
    new Promise<Map<string, string>>(resolve =>
      execFile('reg.exe', ['query', key], { windowsHide: true, timeout: 10_000 }, (_error, stdout) => resolve(parseRegQuery(String(stdout ?? '')))),
    );
  const [run, approved] = await Promise.all([query(RUN_KEY), query(APPROVED_KEY)]);
  return { run, approved };
}

/** Removes Task Manager's “disabled” mark from the Run values that start this executable. */
export async function windowsClearDisabled(execPath: string, run: Map<string, string>): Promise<void> {
  const exe = execPath.toLowerCase();
  const names = [...run].filter(([, command]) => command.toLowerCase().includes(exe)).map(([name]) => name);
  await Promise.all(
    names.map(
      name => new Promise<void>(resolve => execFile('reg.exe', ['delete', APPROVED_KEY, '/v', name, '/f'], { windowsHide: true, timeout: 10_000 }, () => resolve())),
    ),
  );
}

/**
 * The Microsoft Store copy's package family (Name_PublisherId), from its install folder
 * `…\WindowsApps\<Name>_<Version>_<Arch>_<ResourceId>_<PublisherId>\app\Commit Kingdom Desktop.exe`.
 */
export function storePackageFamily(execPath: string): string | null {
  const match = /[\\/]WindowsApps[\\/]([^_\\/]+)_[^_\\/]+_[^_\\/]*_[^_\\/]*_([^_\\/]+)[\\/]/i.exec(execPath);
  return match ? `${match[1]}_${match[2]}` : null;
}

/**
 * Where Windows keeps the startup task's state (StartupTaskState: 0 Disabled, 1 DisabledByUser, 2 Enabled,
 * 3 DisabledByPolicy, 4 EnabledByPolicy). The StartupTask API itself needs the package identity, which the processes
 * Desktop starts do not get (tried in the 0.2.4 package test), so the state is read here and changed only on Windows'
 * own Startup apps page.
 */
export function storeTaskKey(family: string): string {
  return `HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\SystemAppData\\${family}\\${STORE_TASK_ID}`;
}

/** Whether the task's `State` (as `reg query` shows it) starts Desktop. No value yet: the manifest's Enabled="true". */
export function storeTaskOn(regOutput: string): boolean {
  const state = parseRegQuery(regOutput).get('State');
  return state === undefined || state === '0x2' || state === '0x4';
}

export function storeTaskRunsAtLogin(execPath: string): Promise<boolean> {
  const family = storePackageFamily(execPath);
  if (!family) return Promise.resolve(false);
  return new Promise(resolve =>
    execFile('reg.exe', ['query', storeTaskKey(family), '/v', 'State'], { windowsHide: true, timeout: 10_000 }, (_error, stdout) =>
      resolve(storeTaskOn(String(stdout ?? ''))),
    ),
  );
}
