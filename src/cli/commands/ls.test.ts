import { describe, expect, it } from 'vitest';
import { PenState } from '../../modules/read-pen-status/index.js';
import type { PenRecord } from '../../modules/pen-records/index.js';
import { formatTable, formatTimeAgo } from '../terminal/index.js';
import { formatPenRow } from './ls.js';

const now = new Date('2026-12-17T12:00:00Z');

function makeRecord({ name, lastUsed }: { name: string; lastUsed: string }): PenRecord {
    return { version: 1, name, repo: 'ArnavSaraogi/myapp', startBranch: 'main', created: lastUsed, lastUsed };
}

describe('last used', () => {
    it.each([
        ['2026-12-17T11:59:30Z', 'now'],
        ['2026-12-17T11:55:00Z', '5 min ago'],
        ['2026-12-17T11:00:00Z', '1 hour ago'],
        ['2026-12-17T07:00:00Z', '5 hours ago'],
        ['2026-12-16T11:00:00Z', '1 day ago'],
        ['2026-11-17T12:00:00Z', '30 days ago'],
    ])('%s is "%s"', (then, words) => {
        expect(formatTimeAgo({ then: new Date(then), now })).toBe(words);
    });
});

describe('the pen ls table', () => {
    it('lines up the columns', () => {
        const fix = formatPenRow({
            status: {
                record: makeRecord({ name: 'fix-login', lastUsed: '2026-12-17T11:55:00Z' }),
                state: PenState.Idle,
                container: undefined,
                unsavedWork: { changedFiles: 0, unpushed: [] },
                unsavedWorkProblem: undefined,
            },
            now,
        });
        const add = formatPenRow({
            status: {
                record: makeRecord({ name: 'add-tests', lastUsed: '2026-12-17T10:00:00Z' }),
                state: PenState.Active,
                container: undefined,
                unsavedWork: { changedFiles: 4, unpushed: [] },
                unsavedWorkProblem: undefined,
            },
            now,
        });
        expect(formatTable([['NAME', 'REPO', 'STATE', 'WORK', 'LAST USED'], fix, add])).toEqual([
            'NAME        REPO                 STATE    WORK              LAST USED',
            'fix-login   ArnavSaraogi/myapp   idle     all pushed        5 min ago',
            'add-tests   ArnavSaraogi/myapp   active   4 files changed   now',
        ]);
    });

    it("shows a removed pen without work, and work that couldn't be counted", () => {
        const record = makeRecord({ name: 'old', lastUsed: '2026-12-17T10:00:00Z' });
        const base = { record, container: undefined, unsavedWork: undefined };
        expect(
            formatPenRow({ status: { ...base, state: PenState.Removed, unsavedWorkProblem: undefined }, now })[3],
        ).toBe('-');
        expect(
            formatPenRow({ status: { ...base, state: PenState.Stopped, unsavedWorkProblem: 'git failed' }, now })[3],
        ).toBe("couldn't count");
    });
});
