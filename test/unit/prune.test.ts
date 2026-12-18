import { describe, expect, it } from 'vitest';
import { choosePurge, KEEP_DAYS } from '../../src/commands/prune.js';
import { newRecord } from '../../src/record.js';

const now = new Date('2026-12-17T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
const pen = (name: string, lastUsedDaysAgo: number, removed: boolean) => ({
  record: { ...newRecord(name, 'o/r', 'main'), lastUsed: daysAgo(lastUsedDaysAgo) },
  removed,
});

describe('choosing what to purge', () => {
  it(`purges removed pens not used for more than ${KEEP_DAYS} days`, () => {
    const picked = choosePurge(
      [pen('old-removed', 31, true), pen('just-under', 29.9, true), pen('exactly', 30, true), pen('recent', 1, true)],
      now,
    );
    expect(picked.map((r) => r.name)).toEqual(['old-removed']);
  });

  it('never purges pens with a clone, however old (stopped ones may hold unpushed work)', () => {
    expect(choosePurge([pen('stopped', 400, false), pen('idle', 31, false)], now)).toEqual([]);
  });

  it('leaves a pen with an unreadable date alone', () => {
    const odd = { record: { ...newRecord('odd', 'o/r', 'main'), lastUsed: 'not a date' }, removed: true };
    expect(choosePurge([odd], now)).toEqual([]);
  });
});
