import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { autostartEntry, autostartPath, enableLinuxAutostart } from '../main/autostart';
import { editorCandidates } from '../main/editors';
import { findJetBrainsIdes, ideRoots } from '../main/jetbrains';

function touch(path: string): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, '');
}

test('on Linux the VS Code family is found by package, Snap and AppImage launchers, with the editor’s own PNG', () => {
  const root = mkdtempSync(join(tmpdir(), 'ck-linux-root-'));
  const home = mkdtempSync(join(tmpdir(), 'ck-linux-home-'));
  touch(join(root, 'usr', 'bin', 'code'));
  touch(join(root, 'usr', 'share', 'code', 'resources', 'app', 'resources', 'linux', 'code.png'));
  touch(join(root, 'snap', 'bin', 'codium'));
  touch(join(home, '.local', 'bin', 'cursor'));
  touch(join(root, 'usr', 'share', 'icons', 'hicolor', '256x256', 'apps', 'cursor.png'));

  const found = editorCandidates('linux', {}, home, root);
  assert.deepEqual(
    found.map(editor => [editor.id, editor.cli, editor.app]),
    [
      ['vscode', join(root, 'usr', 'bin', 'code'), join(root, 'usr', 'share', 'code', 'resources', 'app', 'resources', 'linux', 'code.png')],
      ['cursor', join(home, '.local', 'bin', 'cursor'), join(root, 'usr', 'share', 'icons', 'hicolor', '256x256', 'apps', 'cursor.png')],
      // No PNG: the launcher stands in, and the window shows the blank icon.
      ['vscodium', join(root, 'snap', 'bin', 'codium'), join(root, 'snap', 'bin', 'codium')],
    ],
  );
  assert.deepEqual(editorCandidates('linux', {}, mkdtempSync(join(tmpdir(), 'ck-empty-')), mkdtempSync(join(tmpdir(), 'ck-empty-'))), []);
});

test('on Linux JetBrains IDEs live in the XDG folders and start from bin/<name>.sh, with bin/<name>.png as the icon', () => {
  const home = mkdtempSync(join(tmpdir(), 'ck-linux-jb-'));
  assert.deepEqual(ideRoots('linux', {}, home), {
    config: [join(home, '.config', 'JetBrains'), join(home, '.config', 'Google')],
    system: [join(home, '.cache', 'JetBrains'), join(home, '.cache', 'Google')],
  });
  assert.deepEqual(ideRoots('linux', { XDG_CONFIG_HOME: '/x/conf', XDG_CACHE_HOME: '/x/cache' }, home).config[0], join('/x/conf', 'JetBrains'));

  const roots = ideRoots('linux', {}, home);
  const install = join(home, 'opt', 'pycharm');
  mkdirSync(join(roots.config[0], 'PyCharm2025.1'), { recursive: true });
  mkdirSync(join(roots.system[0], 'PyCharm2025.1'), { recursive: true });
  writeFileSync(join(roots.system[0], 'PyCharm2025.1', '.home'), install);
  touch(join(install, 'bin', 'format.sh'));
  touch(join(install, 'bin', 'pycharm.sh'));
  touch(join(install, 'bin', 'pycharm.png'));

  const [pycharm] = findJetBrainsIdes(roots, 'linux');
  assert.equal(pycharm.id, 'jetbrains-pycharm');
  assert.equal(pycharm.pluginsDir, join(roots.config[0], 'PyCharm2025.1', 'plugins'));
  assert.equal(pycharm.app, join(install, 'bin', 'pycharm.png'));
});

test('Linux starts Desktop with the computer through a freedesktop autostart entry, rewritten only when it changes', () => {
  const home = mkdtempSync(join(tmpdir(), 'ck-autostart-'));
  const path = autostartPath({}, home);
  assert.equal(path, join(home, '.config', 'autostart', 'commit-kingdom-desktop.desktop'));

  assert.equal(enableLinuxAutostart('/home/me/Apps/CommitKingdomDesktop-x64.AppImage', path), true);
  const entry = readFileSync(path, 'utf8');
  assert.match(entry, /^\[Desktop Entry\]\n/);
  assert.match(entry, /\nExec=\/home\/me\/Apps\/CommitKingdomDesktop-x64\.AppImage --hidden\n/);
  assert.equal(enableLinuxAutostart('/home/me/Apps/CommitKingdomDesktop-x64.AppImage', path), false);
  // The AppImage was moved: the entry follows it.
  assert.equal(enableLinuxAutostart('/opt/Commit Kingdom Desktop/commit-kingdom-desktop', path), true);
  assert.match(readFileSync(path, 'utf8'), /\nExec="\/opt\/Commit Kingdom Desktop\/commit-kingdom-desktop" --hidden\n/);
  assert.match(autostartEntry('/a/b'), /\nExec=\/a\/b --hidden\n/);
});
