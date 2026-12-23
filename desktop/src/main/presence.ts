/**
 * Presence (2026-12-24): while an AI agent works, the person often only watches it, so no editor sends anything. When
 * the keyboard or mouse was used on this computer in the last minute, Commit Kingdom Desktop tells the server so. The
 * server keeps it as a sign that the person is there: it adds no minutes of its own, it only keeps an agent's minutes
 * attended. Nothing else goes with it: no app name, no window title, no key or click count.
 */

/** Input in the last minute counts as being at the computer. */
export const IDLE_LIMIT_S = 60;
/** About every two minutes; uneven so the pings never keep a machine's beat. */
export const PRESENCE_MIN_MS = 90_000;
export const PRESENCE_SPREAD_MS = 60_000;

/** The next wait before a ping is due, between 90 and 150 seconds. */
export function nextPresenceWait(random: () => number = Math.random): number {
  return PRESENCE_MIN_MS + Math.floor(random() * PRESENCE_SPREAD_MS);
}

/** Whether to ping now: the wait has passed and the person used the keyboard or mouse within the last minute. */
export function presenceDue(lastAt: number, wait: number, now: number, idleSeconds: number): boolean {
  return now - lastAt >= wait && idleSeconds >= 0 && idleSeconds < IDLE_LIMIT_S;
}
