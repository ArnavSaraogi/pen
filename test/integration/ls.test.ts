import { execFileSync, spawnSync } from 'node:child_process';
import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findMainContainer } from '../../src/modules/pen-docker-objects/index.js';
import { cloneFolder } from '../../src/modules/pen-records/index.js';
import { PLAYGROUND, deleteLabelled, useRealSecrets, useStubTools } from './helpers.js';
import { PEN, openTerminal, type Terminal } from './terminal.js';

const name = `test-ls-${Math.random().toString(36).slice(2, 7)}`;
const clone = cloneFolder({ name, repo: PLAYGROUND });
let terminal: Terminal | undefined;

beforeAll(async () => {
    useRealSecrets();
    await useStubTools();
});
afterAll(() => {
    terminal?.close();
    deleteLabelled(name);
});

function runLs(...args: string[]): { lines: string[]; stderr: string } {
    const result = spawnSync('node', [PEN, 'ls', ...args], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    return { lines: result.stdout.trim().split('\n'), stderr: result.stderr };
}

function splitColumns(line: string | undefined): string[] {
    return (line ?? '').split(/\s{3,}/);
}

async function eventually(check: () => void): Promise<void> {
    const deadline = Date.now() + 20_000;
    for (;;) {
        try {
            check();
            return;
        } catch (error) {
            if (Date.now() > deadline) throw error;
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
    }
}

describe('pen ls', () => {
    it('says how to make a pen when there are none', () => {
        const result = runLs();
        expect(result.lines).toEqual(['']);
        expect(result.stderr).toContain('pen new');
    });

    it('shows an active pen while Claude is open', async () => {
        terminal = openTerminal({
            session: `pen-test-${name}`,
            penArgs: ['new', PLAYGROUND, name, '--from', 'simple'],
        });
        await terminal.waitFor('stub claude is open');
        const { lines } = runLs();
        expect(lines[0]).toMatch(/^NAME\s+REPO\s+STATE\s+WORK\s+LAST USED$/);
        expect(splitColumns(lines[1])).toEqual([name, PLAYGROUND, 'active', 'all pushed', 'now']);
    }, 600_000);

    it('shows it idle after Claude exits, with unsaved work counted', async () => {
        terminal?.close();
        writeFileSync(join(clone, 'scratch.txt'), 'x\n');
        await eventually(() => {
            expect(splitColumns(runLs().lines[1]).slice(2, 4)).toEqual(['idle', '1 file changed']);
        });
    }, 60_000);

    it('shows it stopped when the container is stopped, still counting work', async () => {
        const container = await findMainContainer(name);
        execFileSync('docker', ['stop', '-t', '1', container?.id ?? ''], { stdio: 'ignore' });
        expect(splitColumns(runLs().lines[1]).slice(2, 4)).toEqual(['stopped', '1 file changed']);
    }, 60_000);

    it('hides a removed pen unless --all is given', () => {
        renameSync(clone, `${clone}-gone`);
        try {
            const plain = runLs();
            expect(plain.lines).toEqual(['']);
            expect(plain.stderr).toContain('1 removed pen with kept chats not shown');
            expect(splitColumns(runLs('--all').lines[1]).slice(0, 4)).toEqual([name, PLAYGROUND, 'removed', '-']);
        } finally {
            renameSync(`${clone}-gone`, clone);
        }
    });
});
