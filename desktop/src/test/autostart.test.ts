import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  autostartEntry,
  disableLinuxAutostart,
  enableLinuxAutostart,
  HIDDEN_ARG,
  linuxAutostartTurnedOff,
  loadSettings,
  parseRegQuery,
  saveSettings,
  startedAtLogin,
  startupAtLaunch,
  STORE_TASK_ID,
  storePackageFamily,
  storeTaskKey,
  storeTaskOn,
  windowsRunHasArgs,
  windowsRunsAtLogin,
} from '../main/autostart';

test('a run started with the computer opens no window: --hidden everywhere, the login item flag on macOS', () => {
  assert.equal(startedAtLogin(['C:\\CK\\Commit Kingdom Desktop.exe', HIDDEN_ARG], 'win32'), true);
  assert.equal(startedAtLogin(['/opt/ck/commit-kingdom-desktop', HIDDEN_ARG], 'linux'), true);
  assert.equal(startedAtLogin(['/Applications/Commit Kingdom Desktop.app/Contents/MacOS/x'], 'darwin', true), true);
  // Opened by the member: the window shows.
  assert.equal(startedAtLogin(['C:\\CK\\Commit Kingdom Desktop.exe'], 'win32'), false);
  assert.equal(startedAtLogin(['/opt/ck/commit-kingdom-desktop'], 'linux', true), false);
  assert.equal(startedAtLogin(['/Applications/x'], 'darwin', false), false);
});

test('starting with the computer is on by default; after the first run the system’s own switch decides', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ck-settings-')), 'nested', 'settings.json');
  assert.equal(loadSettings(path), null);
  // First run (also an update from 0.2.3, which kept no settings): on, whatever the system says.
  assert.equal(startupAtLaunch(null, false), true);
  assert.equal(startupAtLaunch(null, true), true);
  saveSettings(path, { openAtLogin: true });
  assert.deepEqual(loadSettings(path), { openAtLogin: true });
  // Turned off in Task Manager / Login Items / GNOME Tweaks: it stays off.
  assert.equal(startupAtLaunch({ openAtLogin: true }, false), false);
  assert.equal(startupAtLaunch({ openAtLogin: false }, true), true);
  saveSettings(path, { openAtLogin: false });
  assert.deepEqual(loadSettings(path), { openAtLogin: false });
  writeFileSync(path, 'not json');
  assert.equal(loadSettings(path), null);
});

test('the Linux autostart entry starts Desktop hidden, can be removed, and a desktop’s own “off” is read', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ck-autostart-off-')), 'autostart', 'commit-kingdom-desktop.desktop');
  assert.match(autostartEntry('/a/b'), new RegExp(`\\nExec=/a/b ${HIDDEN_ARG}\\n`));
  assert.match(autostartEntry('/a b/c'), new RegExp(`\\nExec="/a b/c" ${HIDDEN_ARG}\\n`));
  // A 0.2.3 entry (no --hidden) is rewritten.
  enableLinuxAutostart('/a/b', path);
  writeFileSync(path, readFileSync(path, 'utf8').replace(` ${HIDDEN_ARG}`, ''));
  assert.equal(enableLinuxAutostart('/a/b', path), true);
  assert.equal(linuxAutostartTurnedOff(path), false);
  writeFileSync(path, readFileSync(path, 'utf8').replace('X-GNOME-Autostart-enabled=true', 'X-GNOME-Autostart-enabled=false'));
  assert.equal(linuxAutostartTurnedOff(path), true);
  disableLinuxAutostart(path);
  disableLinuxAutostart(path);
  assert.throws(() => readFileSync(path));
  assert.equal(linuxAutostartTurnedOff(path), false);
});

test('the Microsoft Store manifest declares the startup task the code reads, with --hidden', () => {
  const manifest = readFileSync(join(__dirname, '..', '..', 'build', 'appxmanifest.xml'), 'utf8');
  assert.match(manifest, /<desktop:Extension Category="windows\.startupTask" Executable="\$\{executable\}" EntryPoint="Windows\.FullTrustApplication" uap10:Parameters="--hidden">/);
  assert.match(manifest, new RegExp(`<desktop:StartupTask TaskId="${STORE_TASK_ID}" Enabled="true"`));
  assert.match(manifest, /IgnorableNamespaces="uap10"/);
  assert.ok(manifest.includes(`uap10:Parameters="${HIDDEN_ARG}"`));
  // XML comments may not hold "--".
  for (const comment of manifest.match(/<!--[\s\S]*?-->/g) ?? []) assert.ok(!comment.slice(4, -3).includes('--'), comment);
});

test('the Store copy reads its startup task’s state where Windows keeps it, by its package family', () => {
  const exe = String.raw`C:\Program Files\WindowsApps\PoyrazAvsever.CommitKingdomDesktop_0.2.4.0_x64__6qr4rmyzsnbag\app\Commit Kingdom Desktop.exe`;
  assert.equal(storePackageFamily(exe), 'PoyrazAvsever.CommitKingdomDesktop_6qr4rmyzsnbag');
  assert.equal(storePackageFamily(String.raw`C:\Users\me\AppData\Local\Programs\tudi-desktop\Commit Kingdom Desktop.exe`), null);
  assert.equal(
    storeTaskKey('PoyrazAvsever.CommitKingdomDesktop_6qr4rmyzsnbag'),
    String.raw`HKCU\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData\PoyrazAvsever.CommitKingdomDesktop_6qr4rmyzsnbag\CommitKingdomDesktopStartup`,
  );
  const reg = (state: string) => `\r\nHKEY_CURRENT_USER\\Software\\${STORE_TASK_ID}\r\n    State    REG_DWORD    ${state}\r\n`;
  assert.equal(storeTaskOn(reg('0x2')), true);
  assert.equal(storeTaskOn(reg('0x4')), true);
  assert.equal(storeTaskOn(reg('0x1')), false);
  assert.equal(storeTaskOn(reg('0x0')), false);
  // Not run once yet: the manifest's Enabled="true".
  assert.equal(storeTaskOn(''), true);
});

test('Windows: the Run value starts Desktop unless Task Manager turned it off; a 0.2.3 value has no --hidden', () => {
  const exe = 'C:\\Users\\me\\AppData\\Local\\Programs\\tudi-desktop\\Commit Kingdom Desktop.exe';
  const run = parseRegQuery(
    [
      '',
      'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      '    OneDrive    REG_SZ    "C:\\OneDrive.exe" /background',
      `    electron.app.Commit Kingdom Desktop    REG_SZ    "${exe}" --hidden`,
      '',
    ].join('\r\n'),
  );
  assert.equal(run.get('electron.app.Commit Kingdom Desktop'), `"${exe}" --hidden`);
  assert.equal(windowsRunHasArgs(exe, [HIDDEN_ARG], run), true);
  assert.equal(windowsRunHasArgs(exe, [HIDDEN_ARG], new Map([['electron.app.Commit Kingdom Desktop', `"${exe}"`]])), false);

  // No StartupApproved entry yet (a fresh value), or an even first byte: on. An odd first byte: turned off.
  assert.equal(windowsRunsAtLogin(exe, run, new Map()), true);
  const approved = (flag: string) => parseRegQuery(`    electron.app.Commit Kingdom Desktop    REG_BINARY    ${flag}`);
  assert.equal(windowsRunsAtLogin(exe, run, approved('020000000000000000000000')), true);
  assert.equal(windowsRunsAtLogin(exe, run, approved('0300000066AF9C7C5A46D901')), false);
  // Another copy's value (the path differs) does not count.
  assert.equal(windowsRunsAtLogin('D:\\Other\\Commit Kingdom Desktop.exe', run, new Map()), false);
});
