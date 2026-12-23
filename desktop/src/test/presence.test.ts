import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { IDLE_LIMIT_S, nextPresenceWait, PRESENCE_MIN_MS, PRESENCE_SPREAD_MS, presenceDue } from '../main/presence';

test('presence pings wait an uneven 90 to 150 seconds', () => {
  assert.equal(nextPresenceWait(() => 0), PRESENCE_MIN_MS);
  assert.equal(nextPresenceWait(() => 0.9999999), PRESENCE_MIN_MS + PRESENCE_SPREAD_MS - 1);
});

test('a ping goes only when the wait has passed and the person used the computer in the last minute', () => {
  assert.equal(presenceDue(0, 100_000, 100_000, 5), true);
  assert.equal(presenceDue(0, 100_000, 99_999, 5), false);
  assert.equal(presenceDue(0, 100_000, 200_000, IDLE_LIMIT_S), false);
  assert.equal(presenceDue(0, 100_000, 200_000, 600), false);
});
