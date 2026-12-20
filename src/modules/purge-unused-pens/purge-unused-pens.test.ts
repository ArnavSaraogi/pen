import { describe, expect, it } from 'vitest';
import type { PenRecord } from '../pen-records/index.js';
import { KEEP_DAYS, choosePensToPurge } from './purge-unused-pens.js';
import type { PurgeCandidate } from './types.js';

const now = new Date('2026-12-17T12:00:00Z');

function makeCandidate({
    name,
    daysAgo,
    isRemoved,
}: {
    name: string;
    daysAgo: number;
    isRemoved: boolean;
}): PurgeCandidate {
    const lastUsed = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000).toISOString();
    const record: PenRecord = { version: 1, name, repo: 'o/r', startBranch: 'main', created: lastUsed, lastUsed };
    return { record, isRemoved };
}

describe('choosing what to purge', () => {
    it(`purges removed pens not used for more than ${KEEP_DAYS} days`, () => {
        const candidates = [
            makeCandidate({ name: 'old-removed', daysAgo: 31, isRemoved: true }),
            makeCandidate({ name: 'just-under', daysAgo: 29.9, isRemoved: true }),
            makeCandidate({ name: 'exactly', daysAgo: 30, isRemoved: true }),
            makeCandidate({ name: 'recent', daysAgo: 1, isRemoved: true }),
        ];
        expect(choosePensToPurge({ candidates, now }).map((record) => record.name)).toEqual(['old-removed']);
    });

    it('never purges pens with a clone, however old (stopped ones may hold unpushed work)', () => {
        const candidates = [
            makeCandidate({ name: 'stopped', daysAgo: 400, isRemoved: false }),
            makeCandidate({ name: 'idle', daysAgo: 31, isRemoved: false }),
        ];
        expect(choosePensToPurge({ candidates, now })).toEqual([]);
    });

    it('leaves a pen with an unreadable date alone', () => {
        const odd = makeCandidate({ name: 'odd', daysAgo: 0, isRemoved: true });
        expect(
            choosePensToPurge({ candidates: [{ ...odd, record: { ...odd.record, lastUsed: 'not a date' } }], now }),
        ).toEqual([]);
    });
});
