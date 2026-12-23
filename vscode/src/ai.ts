import { basename } from 'node:path';

/**
 * AI work the person does not type (2026-12-24). Agents write files while the person watches or prompts: an agent in
 * the editor (Copilot agent, Cursor, Windsurf, Antigravity) changes documents that are not the one in front of the
 * person; an agent in a terminal (Claude Code, Codex, Aider, Gemini CLI…) writes straight to disk; and the agent runs in
 * the integrated terminal for minutes without a single keystroke in a file. Each becomes an "ai coding" heartbeat, so
 * the server can count it as AI-assisted time. Only the fact and line counts are sent, never contents or names.
 */

/** Terminal commands of AI coding agents, by the program that starts them (npx/pnpm dlx/uvx prefixes allowed). */
const AGENTS: [RegExp, string][] = [
  [/^claude(\s|$)/, 'Claude Code'],
  [/^codex(\s|$)/, 'Codex'],
  [/^aider(\s|$)/, 'Aider'],
  [/^gemini(\s|$)/, 'Gemini CLI'],
  [/^(copilot|gh\s+copilot)(\s|$)/, 'Copilot CLI'],
  [/^(cursor-agent|agent)(\s|$)/, 'Cursor Agent'],
  [/^opencode(\s|$)/, 'opencode'],
  [/^amp(\s|$)/, 'Amp'],
  [/^goose(\s|$)/, 'Goose'],
  [/^qwen(\s|$)/, 'Qwen Code'],
  [/^(kiro|kiro-cli)(\s|$)/, 'Kiro'],
  [/^crush(\s|$)/, 'Crush'],
  [/^droid(\s|$)/, 'Droid'],
  [/^cline(\s|$)/, 'Cline'],
  [/^kimi(\s|$)/, 'Kimi'],
  [/^auggie(\s|$)/, 'Augment'],
  [/^(plandex|pdx)(\s|$)/, 'Plandex'],
];

const RUNNERS = /^(npx|pnpx|bunx|uvx|pipx\s+run|pnpm\s+dlx|yarn\s+dlx|bun\s+x)\s+(-y\s+|--yes\s+)?/;

/** The AI agent a terminal command starts, or null. Paths and package scopes are dropped: `/usr/bin/claude`, `@anthropic-ai/claude-code`. */
export function agentOf(commandLine: string): string | null {
  let line = commandLine.trim().replace(RUNNERS, '');
  const [program = '', ...rest] = line.split(/\s+/);
  const name = basename(program.replace(/\\/g, '/')).replace(/\.(exe|cmd|ps1|bat)$/i, '').replace(/^@[^/]+\//, '');
  line = [name === 'claude-code' ? 'claude' : name, ...rest].join(' ').toLowerCase();
  for (const [pattern, tool] of AGENTS) if (pattern.test(line)) return tool;
  return null;
}

/** Folders whose files are tools' output, not code anyone wrote: changes there are never heartbeats. */
const IGNORED = /[\\/](\.git|node_modules|\.next|\.nuxt|\.turbo|\.cache|\.gradle|\.idea|\.vs|\.vscode-test|dist|build|out|bin|obj|target|coverage|__pycache__|\.venv|venv|vendor|\.expo|\.dart_tool|Pods|DerivedData)([\\/]|$)/;
const IGNORED_FILES = /(\.log|\.lock|\.tmp|\.swp|~|\.map|\.min\.js|-lock\.json|-lock\.yaml|\.tsbuildinfo|\.pyc|\.class|\.o|\.dll|\.exe|\.png|\.jpg|\.jpeg|\.gif|\.webp|\.zip)$/i;

export function isIgnored(path: string): boolean {
  return IGNORED.test(path) || IGNORED_FILES.test(path);
}

/** How long after the editor saved a file a change on disk is still the editor's own save. */
export const OWN_SAVE_MS = 3_000;

/** Files the editor itself saved a moment ago: their change on disk is not an agent's. */
export class OwnSaves {
  private readonly saved = new Map<string, number>();

  mark(file: string, now: number): void {
    this.saved.set(file, now);
    if (this.saved.size > 500) for (const [key, at] of this.saved) if (now - at > OWN_SAVE_MS) this.saved.delete(key);
  }

  isOwn(file: string, now: number): boolean {
    const at = this.saved.get(file);
    return at !== undefined && now - at <= OWN_SAVE_MS;
  }
}

/** About every two minutes while an agent runs in the terminal; uneven so the heartbeats never keep a machine's beat. */
export function nextAgentBeat(random: () => number = Math.random): number {
  return 90_000 + Math.floor(random() * 60_000);
}

/** At most one AI heartbeat this often from the editor: a git checkout or an agent touching 50 files starts one CLI, not 50. */
export const AI_EVERY_MS = 20_000;

export class Throttle {
  private last = -Infinity;

  constructor(private readonly every = AI_EVERY_MS) {}

  take(now: number): boolean {
    if (now - this.last < this.every) return false;
    this.last = now;
    return true;
  }
}
