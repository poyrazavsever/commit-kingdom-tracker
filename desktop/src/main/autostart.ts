import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Starting with the computer. Windows and macOS use Electron's login items; Linux has none, so Desktop writes the
 * freedesktop autostart entry (~/.config/autostart) that every desktop environment reads. An AppImage runs from its
 * own file (APPIMAGE), not from the folder it unpacks to for each run; a .deb install runs its executable in place.
 */
export function autostartEntry(exec: string): string {
  const quoted = /[\s"'\\]/.test(exec) ? `"${exec.replace(/(["\\`$])/g, '\\$1')}"` : exec;
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Commit Kingdom Desktop',
    'Comment=Counts your coding for Commit Kingdom',
    `Exec=${quoted}`,
    'Icon=commit-kingdom-desktop',
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
}

export function autostartPath(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'autostart', 'commit-kingdom-desktop.desktop');
}

/** Writes the entry when it is missing or points at another copy (an AppImage moved, or replaced by an update). */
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
