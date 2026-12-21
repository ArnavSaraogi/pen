import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isClaudeRunning } from '../../src/modules/claude-in-pen/index.js';
import * as docker from '../../src/integrations/docker/index.js';
import { findMainContainer, listPenContainers } from '../../src/modules/pen-docker-objects/index.js';
import { logFile } from '../../src/platform/paths/index.js';
import { PLAYGROUND, PLAYGROUND_PROMPT, deleteLabelled, useRealSecrets, useStubTools } from './helpers.js';
import { PEN, openTerminal, type Terminal } from './terminal.js';

const name = `test-stop-${Math.random().toString(36).slice(2, 7)}`;
const terminals: Terminal[] = [];

beforeAll(async () => {
    useRealSecrets();
    await useStubTools();
});
afterAll(() => {
    for (const terminal of terminals) terminal.close();
    deleteLabelled(name);
});

function runPen(...args: string[]): SpawnSyncReturns<string> {
    return spawnSync('node', [PEN, ...args], { encoding: 'utf8' });
}

async function readMainState(): Promise<docker.ContainerState | undefined> {
    return (await findMainContainer(name))?.state;
}

describe('pen stop', () => {
    let claude: Terminal;

    it("won't stop a pen while Claude is working in it", async () => {
        claude = openTerminal({ session: `pen-test-${name}`, penArgs: ['new', PLAYGROUND, name, '--from', 'simple'] });
        terminals.push(claude);
        await claude.waitFor('stub claude is open');
        for (const args of [[name], ['--all']]) {
            const result = runPen('stop', ...args);
            expect(result.status).toBe(1);
            expect(result.stderr).toContain(`Claude is working in ${name}, and stopping would stop it mid-task.`);
            expect(result.stderr).toContain('add --force');
        }
        expect(await readMainState()).toBe(docker.ContainerState.Running);
        const container = await findMainContainer(name);
        expect(await isClaudeRunning(container?.id ?? '')).toBe(true);
    }, 600_000);

    it('with --force has the helper stop Claude, then stops the container', async () => {
        const result = runPen('stop', name, '--force');
        expect(result.status).toBe(0);
        expect(result.stdout).toBe(`stopped ${name}\n`);
        expect(await claude.waitFor('PEN_EXIT=')).toContain('PEN_EXIT=0');
        expect((await listPenContainers(name)).map((container) => container.state)).toEqual([
            docker.ContainerState.Exited,
        ]);
        expect(readFileSync(logFile(), 'utf8')).toContain(`stopped pen ${name} (Claude was working, --force)`);

        const again = runPen('stop', name);
        expect(again.status).toBe(0);
        expect(again.stdout).toBe(`${name} is already stopped.\n`);
        expect(runPen('stop', '--all').stdout).toBe('No pens are running.\n');
    }, 60_000);

    it('with --all stops every running pen', async () => {
        const shell = openTerminal({ session: `pen-test-${name}-shell`, penArgs: ['shell', name] });
        terminals.push(shell);
        await shell.waitFor(PLAYGROUND_PROMPT);
        shell.typeLine('exit');
        await shell.waitFor('PEN_EXIT=0');
        const result = runPen('stop', '--all');
        expect(result.status).toBe(0);
        expect(result.stdout).toBe(`stopped ${name}\n`);
        expect(await readMainState()).toBe(docker.ContainerState.Exited);
    }, 180_000);

    it('asks for a name or --all, not both or neither', () => {
        for (const args of [[], [name, '--all']]) {
            const result = runPen('stop', ...args);
            expect(result.status).toBe(2);
            expect(result.stderr).toContain('give the name of a pen to stop, or --all, but not both.');
        }
    });
});
