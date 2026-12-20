import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { cloneFolder, createPenRecord, penPaths, writePenRecord } from '../../src/modules/pen-records/index.js';
import { logFile, xdgStateFolder } from '../../src/platform/paths/index.js';
import { PLAYGROUND, useRealSecrets } from './helpers.js';
import { PEN } from './terminal.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const marker = (): string => join(xdgStateFolder(), 'pruned');

function runPen(...args: string[]): SpawnSyncReturns<string> {
    return spawnSync('node', [PEN, ...args], { encoding: 'utf8' });
}

function makePen({ name, daysAgo, isCloned }: { name: string; daysAgo: number; isCloned: boolean }): void {
    const record = createPenRecord({ name, repo: PLAYGROUND, startBranch: 'main' });
    writePenRecord({ ...record, lastUsed: new Date(Date.now() - daysAgo * DAY_MS).toISOString() });
    mkdirSync(join(penPaths(name).claudeFolder, 'projects'), { recursive: true });
    mkdirSync(dirname(penPaths(name).buildLogFile), { recursive: true });
    writeFileSync(penPaths(name).buildLogFile, 'build output\n');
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

        const result = runPen('prune');
        expect(result.status).toBe(0);
        expect(result.stdout).toBe('purged old-removed\n');
        expect(existsSync(penPaths('old-removed').penFolder)).toBe(false);
        expect(existsSync(penPaths('old-removed').buildLogFile)).toBe(false);
        expect(existsSync(penPaths('new-removed').penFolder)).toBe(true);
        expect(existsSync(penPaths('old-stopped').penFolder)).toBe(true);
        expect(readFileSync(logFile(), 'utf8')).toMatch(
            /pen prune: purged pen old-removed \(removed, last used \d{4}-\d\d-\d\d\)/,
        );

        expect(runPen('prune').stdout).toBe('Nothing to purge: no removed pen has gone unused for 30 days.\n');
    });

    it('runs on its own at most once a day, with any command, saying what it purged', () => {
        makePen({ name: 'auto-a', daysAgo: 45, isCloned: false });
        let result = runPen('ls', '--all');
        expect(result.status).toBe(0);
        expect(result.stderr).toContain('pen: purged auto-a: removed and not used for 30 days.');
        expect(existsSync(penPaths('auto-a').penFolder)).toBe(false);
        expect(readFileSync(logFile(), 'utf8')).toContain('pen ls --all: purged pen auto-a automatically');

        makePen({ name: 'auto-b', daysAgo: 45, isCloned: false });
        result = runPen('ls', '--all');
        expect(result.stderr).not.toContain('purged');
        expect(existsSync(penPaths('auto-b').penFolder)).toBe(true);

        makePurgeDue();
        runPen('ls');
        expect(existsSync(penPaths('auto-b').penFolder)).toBe(false);
    });

    it('leaves alone a pen the command names', () => {
        makePen({ name: 'named-old', daysAgo: 60, isCloned: false });
        const result = runPen('rm', 'named-old');
        expect(result.status).toBe(0);
        expect(result.stdout).toContain('named-old is already removed.');
        expect(existsSync(penPaths('named-old').penFolder)).toBe(true);
    });
});
