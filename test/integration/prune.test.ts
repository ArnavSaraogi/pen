import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { cloneFolder, createPenRecord, penPaths, updatePenRecord } from '../../src/modules/pen-records/index.js';
import { DAY_MS } from '../../src/platform/daily-jobs/index.js';
import { xdgStateFolder } from '../../src/platform/paths/index.js';
import { PLAYGROUND, runPen, useRealSecrets } from './helpers/index.js';

const marker = (): string => join(xdgStateFolder(), 'pruned');

function makePen({ name, daysAgo, isCloned }: { name: string; daysAgo: number; isCloned: boolean }): void {
    const record = createPenRecord({ name, repo: PLAYGROUND, startBranch: 'main' });
    updatePenRecord({ name, changes: { lastUsed: new Date(Date.now() - daysAgo * DAY_MS).toISOString() } });
    mkdirSync(join(penPaths(name).claudeFolder, 'projects'), { recursive: true });
    mkdirSync(dirname(penPaths(name).startLogFile), { recursive: true });
    writeFileSync(penPaths(name).startLogFile, 'start output\n');
    if (isCloned) mkdirSync(join(cloneFolder(record), '.git'), { recursive: true });
}

function makePurgeDue(): void {
    const twoDaysAgo = new Date(Date.now() - 2 * DAY_MS);
    if (existsSync(marker())) utimesSync(marker(), twoDaysAgo, twoDaysAgo);
}

beforeEach(() => {
    useRealSecrets();
    rmSync(marker(), { force: true });
});

describe('pen prune', () => {
    it('purges removed pens unused for more than 30 days, and nothing else', () => {
        makePen({ name: 'old-removed', daysAgo: 31, isCloned: false });
        makePen({ name: 'new-removed', daysAgo: 2, isCloned: false });
        makePen({ name: 'old-stopped', daysAgo: 90, isCloned: true });
        mkdirSync(xdgStateFolder(), { recursive: true });
        writeFileSync(marker(), '');

        expect(runPen('prune').status).toBe(0);
        expect(existsSync(penPaths('old-removed').penFolder)).toBe(false);
        expect(existsSync(penPaths('old-removed').startLogFile)).toBe(false);
        expect(existsSync(penPaths('new-removed').penFolder)).toBe(true);
        expect(existsSync(penPaths('old-stopped').penFolder)).toBe(true);
    });

    it('runs on its own at most once a day, with any command, saying what it purged', () => {
        makePen({ name: 'auto-a', daysAgo: 45, isCloned: false });
        const result = runPen('ls', '--all');
        expect(result.status).toBe(0);
        expect(result.stderr).toContain('auto-a');
        expect(existsSync(penPaths('auto-a').penFolder)).toBe(false);
        makePen({ name: 'auto-b', daysAgo: 45, isCloned: false });
        runPen('ls', '--all');
        expect(existsSync(penPaths('auto-b').penFolder)).toBe(true);

        makePurgeDue();
        runPen('ls');
        expect(existsSync(penPaths('auto-b').penFolder)).toBe(false);
    });

    it('leaves alone a pen the command names', () => {
        makePen({ name: 'named-old', daysAgo: 60, isCloned: false });
        expect(runPen('rm', 'named-old').status).toBe(0);
        expect(existsSync(penPaths('named-old').penFolder)).toBe(true);
    });
});
