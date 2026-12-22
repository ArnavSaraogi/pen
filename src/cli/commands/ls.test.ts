import { describe, expect, it } from 'vitest';
import { PenState } from '../../modules/pen-status/index.js';
import type { PenRecord } from '../../modules/pen-records/index.js';
import { formatPenRow } from './ls.js';

const now = new Date('2026-12-17T12:00:00Z');

function makeRecord({ name, lastUsed }: { name: string; lastUsed: string }): PenRecord {
    return {
        version: 1,
        name,
        repo: 'ArnavSaraogi/myapp',
        startBranch: 'main',
        isSetUp: true,
        created: lastUsed,
        lastUsed,
    };
}

describe('the pen ls table', () => {
    it("shows a removed pen without work, and work that couldn't be counted", () => {
        const record = makeRecord({ name: 'old', lastUsed: '2026-12-17T10:00:00Z' });
        const base = { record, unsavedWork: undefined };
        expect(formatPenRow({ pen: { ...base, state: PenState.Removed, unsavedWorkProblem: undefined }, now })[3]).toBe(
            '-',
        );
        expect(
            formatPenRow({ pen: { ...base, state: PenState.Stopped, unsavedWorkProblem: 'git failed' }, now })[3],
        ).toBe("couldn't count");
    });
});
