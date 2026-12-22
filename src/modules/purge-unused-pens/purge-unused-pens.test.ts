import { describe, expect, it } from 'vitest';
import { DAY_MS } from '../../platform/daily-jobs/index.js';
import { KEEP_DAYS, isPurgeDue } from './purge-unused-pens.js';

const now = new Date('2026-12-17T12:00:00Z');

function daysAgo(days: number): string {
    return new Date(now.getTime() - days * DAY_MS).toISOString();
}

describe('which pens are purged', () => {
    it.each([
        ['removed and unused for longer', { isRemoved: true, lastUsed: daysAgo(KEEP_DAYS + 1) }, true],
        ['removed, but used since', { isRemoved: true, lastUsed: daysAgo(KEEP_DAYS - 1) }, false],
        ['removed exactly that long ago', { isRemoved: true, lastUsed: daysAgo(KEEP_DAYS) }, false],
        ['unused for longer, but not removed', { isRemoved: false, lastUsed: daysAgo(KEEP_DAYS + 60) }, false],
    ])('%s: %j -> %s', (_what, pen, isDue) => {
        expect(isPurgeDue({ ...pen, now })).toBe(isDue);
    });
});
