import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as docker from '../../src/integrations/docker/index.js';
import * as git from '../../src/integrations/git/index.js';
import { BASE_IMAGE } from '../../src/modules/base-image/index.js';
import { findMainContainer, listRunningPenNames } from '../../src/modules/pen-docker-objects/index.js';
import { cloneFolder, findPenRecord, penPaths } from '../../src/modules/pen-records/index.js';
import { readGitHubToken, readSecrets } from '../../src/modules/secrets/index.js';
import { configFile } from '../../src/platform/paths/index.js';
import {
    PLAYGROUND,
    PLAYGROUND_WORKSPACE,
    deleteLabelled,
    makeDotfiles,
    useRealSecrets,
    useStubTools,
    waitUntilClaudeStops,
} from './helpers.js';
import { PEN, openTerminal, type Terminal } from './terminal.js';

const suffix = Math.random().toString(36).slice(2, 7);
const name = `test-res-${suffix}`;
const made: string[] = [name];
const terminals: Terminal[] = [];
const START = ['--dangerously-skip-permissions', '--settings', '{"skipDangerousModePermissionPrompt":true}'];

beforeAll(async () => {
    useRealSecrets();
    await useStubTools();
});
afterAll(() => {
    for (const terminal of terminals) terminal.close();
    for (const pen of made) deleteLabelled(pen);
});

function runPen(...args: string[]): SpawnSyncReturns<string> {
    return spawnSync('node', [PEN, ...args], { encoding: 'utf8' });
}

let count = 0;
function openPenTerminal(args: string[]): Terminal {
    count++;
    const terminal = openTerminal({ session: `pen-test-${args[1] ?? ''}-${count}`, penArgs: args });
    terminals.push(terminal);
    return terminal;
}

function readLastArgs(pen = name): string[] {
    const lines = readFileSync(join(penPaths(pen).claudeFolder, 'stub-calls.jsonl'), 'utf8')
        .trim()
        .split('\n');
    return (JSON.parse(lines.at(-1) ?? '{}') as { args: string[] }).args;
}

/** With GitHub access: a blobless clone fetches files on checkout. */
function runGit(...args: string[]): string {
    const env = { ...process.env, ...git.credentialEnvironment({ token: readGitHubToken(readSecrets()) }) };
    return execFileSync('git', args, { cwd: cloneFolder({ name, repo: PLAYGROUND }), encoding: 'utf8', env }).trim();
}

async function quit(terminal: Terminal): Promise<void> {
    terminal.close();
    await waitUntilClaudeStops(name);
}

describe('pen resume', () => {
    let terminal: Terminal;

    it('stops when there is no pen by that name', () => {
        const result = runPen('resume', 'no-such-pen');
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("there's no pen called no-such-pen on this machine.");
        expect(result.stderr).toContain('pen ls --all');
    });

    it("refuses while Claude is open, and starts a new chat when there's none yet", async () => {
        terminal = openPenTerminal(['new', PLAYGROUND, name, '--from', 'simple']);
        await terminal.waitFor('stub claude is open');
        const active = runPen('resume', name);
        expect(active.status).toBe(1);
        expect(active.stderr).toContain(`Claude is already open for ${name} in another terminal.`);

        await quit(terminal);
        writeFileSync(join(cloneFolder({ name, repo: PLAYGROUND }), '.stub-chat'), '');
        terminal = openPenTerminal(['resume', name]);
        await terminal.waitFor('stub claude is open');
        expect(readLastArgs()).toEqual(START);
    }, 600_000);

    it('continues the latest chat, or lets you pick one with --pick', async () => {
        await quit(terminal);
        terminal = openPenTerminal(['resume', name]);
        await terminal.waitFor('stub claude is open');
        expect(readLastArgs()).toEqual([...START, '--continue']);

        await quit(terminal);
        terminal = openPenTerminal(['resume', name, '--pick']);
        await terminal.waitFor('stub claude is open');
        expect(readLastArgs()).toEqual([...START, '--resume']);
    }, 120_000);

    it('starts a stopped container first', async () => {
        await quit(terminal);
        expect(runPen('stop', name).status).toBe(0);
        terminal = openPenTerminal(['resume', name]);
        const screen = await terminal.waitFor('stub claude is open');
        expect(screen).toContain('starting the container...');
        expect(readLastArgs()).toEqual([...START, '--continue']);
    }, 180_000);

    it('clones a removed pen again, on the branch it was on, keeping the chats', async () => {
        await quit(terminal);
        rmSync(join(cloneFolder({ name, repo: PLAYGROUND }), '.stub-chat'));
        runGit('switch', '--quiet', 'main');
        expect(runPen('rm', name).status).toBe(0);
        expect(findPenRecord(name)?.removedBranch).toBe('main');

        terminal = openPenTerminal(['resume', name]);
        const screen = await terminal.waitFor('stub claude is open');
        expect(screen).toContain(`cloning ${PLAYGROUND} (main)`);
        expect(screen).toContain('starting the container...');
        expect(runGit('branch', '--show-current')).toBe('main');
        expect(readLastArgs()).toEqual([...START, '--continue']);
        const record = findPenRecord(name);
        expect(record?.removedBranch).toBeUndefined();
        expect(record?.image).toBe(BASE_IMAGE);
    }, 600_000);

    it("starts from the starting branch when that branch isn't on GitHub", async () => {
        await quit(terminal);
        runGit('switch', '--quiet', '--create', `test-local-${suffix}`);
        expect(runPen('rm', name).status).toBe(0);

        terminal = openPenTerminal(['resume', name]);
        const screen = await terminal.waitFor('stub claude is open');
        expect(screen).toContain(`test-local-${suffix} is gone from GitHub; starting from simple`);
        expect(screen).toContain(`cloning ${PLAYGROUND} (simple)`);
        expect(runGit('branch', '--show-current')).toBe('simple');
    }, 600_000);

    it('deletes the old container and rebuilds when the clone was deleted by hand', async () => {
        await quit(terminal);
        const old = await findMainContainer(name);
        expect(old?.state).toBe(docker.ContainerState.Running);
        rmSync(penPaths(name).cloneParentFolder, { recursive: true });

        terminal = openPenTerminal(['resume', name]);
        const screen = await terminal.waitFor('stub claude is open');
        expect(screen).toContain(`cloning ${PLAYGROUND} (simple)`);
        expect(screen).toContain('starting the container...');
        const container = await findMainContainer(name);
        expect(container?.id).not.toBe(old?.id);
        writeFileSync(join(cloneFolder({ name, repo: PLAYGROUND }), `marker-${suffix}`), '');
        const listing = execFileSync('docker', ['exec', container?.id ?? '', 'ls', PLAYGROUND_WORKSPACE], {
            encoding: 'utf8',
        });
        expect(listing).toContain(`marker-${suffix}`);
    }, 600_000);

    it('finishes a pen new that was interrupted', async () => {
        const other = `test-resi-${suffix}`;
        made.push(other);
        const waitTheFirstTime = '[ -e waited ] || { touch waited; sleep 60; }';
        writeFileSync(configFile(), JSON.stringify({ dotfiles: { path: makeDotfiles(waitTheFirstTime) } }));
        try {
            const interrupted = openPenTerminal(['new', PLAYGROUND, other, '--from', 'simple']);
            await interrupted.waitFor('installing your dotfiles...');
            interrupted.pressKeys('C-c');
            await interrupted.waitFor('PEN_EXIT=130');
            expect(findPenRecord(other)?.image).toBeUndefined();

            const resumed = openPenTerminal(['resume', other]);
            const screen = await resumed.waitFor('stub claude is open');
            expect(screen).toContain('installing your dotfiles...');
            expect(findPenRecord(other)?.image).toBe(BASE_IMAGE);
            expect(readLastArgs(other)).toEqual(START);
        } finally {
            writeFileSync(configFile(), '{}');
        }
    }, 600_000);

    it('refuses to start a stopped pen beyond maxRunning', async () => {
        await quit(terminal);
        expect(runPen('stop', name).status).toBe(0);
        const running = (await listRunningPenNames()).length;
        writeFileSync(configFile(), JSON.stringify({ maxRunning: running }));
        try {
            const result = runPen('resume', name);
            expect(result.status).toBe(1);
            expect(result.stderr).toMatch(/running, the most maxRunning in config.json allows\./);
            expect((await findMainContainer(name))?.state).toBe(docker.ContainerState.Exited);
        } finally {
            writeFileSync(configFile(), '{}');
        }
    }, 120_000);
});
