import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findPenContainer } from '../../src/modules/pen-containers/index.js';
import { cloneFolder } from '../../src/modules/pen-records/index.js';
import { PLAYGROUND, runDocker, runPen, type Terminal, useTestPens, waitUntilClaudeStops } from './helpers/index.js';

const pens = useTestPens();
const name = pens.nameFor('ls');
const clone = cloneFolder({ name, repo: PLAYGROUND });
let terminal: Terminal | undefined;

function runLs(...args: string[]): { lines: string[]; stderr: string } {
    const result = runPen('ls', ...args);
    expect(result.status).toBe(0);
    return { lines: result.stdout.trim().split('\n'), stderr: result.stderr };
}

function splitColumns(line: string | undefined): string[] {
    return (line ?? '').split(/\s{3,}/);
}

describe('pen ls', () => {
    it('says how to make a pen when there are none', () => {
        const result = runLs();
        expect(result.lines).toEqual(['']);
        expect(result.stderr).toContain('pen new');
    });

    it('shows an active pen while Claude is open', async () => {
        terminal = await pens.createPen(name);
        const { lines } = runLs();
        expect(lines[0]).toMatch(/^NAME\s+REPO\s+STATE\s+WORK\s+LAST USED$/);
        expect(splitColumns(lines[1])).toEqual([name, PLAYGROUND, 'active', 'all pushed', 'now']);
    }, 600_000);

    it('shows it idle after Claude exits, with unsaved work counted', async () => {
        terminal?.close();
        writeFileSync(join(clone, 'scratch.txt'), 'x\n');
        await waitUntilClaudeStops(name);
        expect(splitColumns(runLs().lines[1]).slice(2, 4)).toEqual(['idle', '1 file changed']);
    }, 60_000);

    it('shows it stopped when the container is stopped, still counting work', async () => {
        const container = await findPenContainer(name);
        runDocker('stop', '-t', '1', container?.id ?? '');
        expect(splitColumns(runLs().lines[1]).slice(2, 4)).toEqual(['stopped', '1 file changed']);
    }, 60_000);

    it('hides a removed pen unless --all is given', () => {
        renameSync(clone, `${clone}-gone`);
        try {
            const plain = runLs();
            expect(plain.lines).toEqual(['']);
            expect(plain.stderr).toContain('1 removed pen hidden (`pen ls --all`)');
            expect(splitColumns(runLs('--all').lines[1]).slice(0, 4)).toEqual([name, PLAYGROUND, 'removed', '-']);
        } finally {
            renameSync(`${clone}-gone`, clone);
        }
    });
});
