import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDailyJobDue, markDailyJobDone } from './daily-jobs.js';

afterEach(() => {
    vi.useRealTimers();
});

describe('daily jobs', () => {
    it('are due without a mark, and not again until a day has passed', () => {
        const now = new Date('2026-12-18T10:00:00Z');
        vi.useFakeTimers({ now, toFake: ['Date'] });
        expect(isDailyJobDue('test-job')).toBe(true);
        markDailyJobDone('test-job');
        vi.setSystemTime(now.getTime() + 23 * 3600_000);
        expect(isDailyJobDue('test-job')).toBe(false);
        vi.setSystemTime(now.getTime() + 24 * 3600_000);
        expect(isDailyJobDue('test-job')).toBe(true);
    });
});
