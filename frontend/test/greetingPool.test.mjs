/* Greeting pool invariants.
 *
 * The landing greeting is drawn at random from `greeting.<mode>.<n>` by
 * app/lifecycle/greeting.ts, which de-duplicates whatever the locale table
 * happens to contain. That de-duplication hides a real defect: the pool was
 * eight Chinese slots holding five copies of 「随时可以开始。」, so renderGreeting
 * collapsed them to four lines and the "rotation" was mostly one sentence.
 * A pool that silently shrinks is not caught by any key-conservation check
 * (src/i18n/en.ts and zh.ts still agree on the key set).
 *
 * These tests read the locale tables as modules, not as text, so they assert
 * the sentence a user actually sees rather than the key list.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { en } from '../src/i18n/en.ts';
import { zh } from '../src/i18n/zh.ts';

const POOL_SCAN = 16; // mirrors app/lifecycle/greeting.ts

/** The same collection order renderGreeting() uses, before de-duplication. */
function pool(table, mode) {
  const base = mode === 'tutor' ? 'greeting.tutor' : 'greeting.chat';
  const slots = [];
  for (let i = 0; i < POOL_SCAN; i++) {
    const value = table[`${base}.${i}`];
    if (typeof value === 'string' && value.length > 0) slots.push(value);
  }
  return slots;
}

for (const [label, table] of [
  ['en', en],
  ['zh', zh],
]) {
  for (const mode of ['chat', 'tutor']) {
    test(`${label} ${mode} greeting pool has no duplicate lines`, () => {
      const slots = pool(table, mode);
      assert.ok(slots.length > 0, `${label} ${mode} pool is empty`);
      const seen = new Map();
      const duplicates = [];
      for (const [index, line] of slots.entries()) {
        if (seen.has(line)) duplicates.push(`${line}  (slots ${seen.get(line)} and ${index})`);
        else seen.set(line, index);
      }
      assert.deepEqual(
        duplicates,
        [],
        `${label} ${mode} repeats a line, so renderGreeting() would collapse the pool to ` +
          `${seen.size} of ${slots.length} entries: ${duplicates.join('; ')}`,
      );
    });

    test(`${label} ${mode} greeting pool keeps at least four distinct lines`, () => {
      const distinct = new Set(pool(table, mode));
      assert.ok(
        distinct.size >= 4,
        `${label} ${mode} would rotate over only ${distinct.size} distinct line(s)`,
      );
    });

    test(`${label} ${mode} greeting lines are short, single-clause invitations`, () => {
      for (const line of pool(table, mode)) {
        assert.ok(line.length <= 40, `too long for the hero: "${line}"`);
        // A greeting is one written line, not a title with a trailing label.
        assert.equal(line.trim(), line, `untrimmed whitespace in "${line}"`);
      }
    });
  }
}
