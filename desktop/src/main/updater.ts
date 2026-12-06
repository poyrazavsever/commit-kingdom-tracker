import { app } from 'electron';
import { autoUpdater } from 'electron-updater';

/** How often an installed Desktop looks for a new release on GitHub Releases: hourly, since updating is required. */
const CHECK_EVERY_MS = 60 * 60_000;

/**
 * Updates come from GitHub Releases (ADR-027) and bring the matching tudi-cli with them. A new version downloads in
 * the background; `onReady` puts the required “Update available!” screen up, and it also installs when Desktop quits. Development
 * runs (not packaged) never update, and neither does the Microsoft Store copy: the Store updates its own package, and
 * an MSIX install cannot replace itself.
 */
export function startUpdates(onReady: (version: string) => void): void {
  if (!app.isPackaged || process.windowsStore) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', info => onReady(info.version));
  autoUpdater.on('error', () => undefined);
  const check = () => void autoUpdater.checkForUpdates().catch(() => undefined);
  check();
  setInterval(check, CHECK_EVERY_MS);
}

export function restartToUpdate(): void {
  autoUpdater.quitAndInstall();
}
