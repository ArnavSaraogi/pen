import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { renameSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE_IMAGE, PEN_USER } from '../../src/modules/base-image/index.js';
import { isClaudeRunning } from '../../src/modules/claude-in-pen/index.js';
import { findMainContainer, isContainerRunning } from '../../src/modules/pen-docker-objects/index.js';
import { cloneFolder, findPenRecord } from '../../src/modules/pen-records/index.js';
import {
    PLAYGROUND,
    PLAYGROUND_PROMPT,
    PLAYGROUND_WORKSPACE,
    deleteLabelled,
    useRealSecrets,
    useStubTools,
} from './helpers.js';
import { PEN, openTerminal, type Terminal } from './terminal.js';

const name = `test-shell-${Math.random().toString(36).slice(2, 7)}`;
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

function openPenTerminal({ label, args }: { label: string; args: string[] }): Terminal {
    const terminal = openTerminal({ session: `pen-test-${name}-${label}`, penArgs: args });
    terminals.push(terminal);
    return terminal;
}

async function isClaudeRunningInPen(): Promise<boolean> {
    const container = await findMainContainer(name);
    return container !== undefined && (await isClaudeRunning(container.id));
}

describe('pen shell', () => {
    it('opens a shell next to Claude, with the tokens and tools', async () => {
        const claude = openPenTerminal({ label: 'claude', args: ['new', PLAYGROUND, name, '--from', 'simple'] });
        await claude.waitFor('stub claude is open');

        const shell = openPenTerminal({ label: 'shell', args: ['shell', name] });
        await shell.waitFor(PLAYGROUND_PROMPT);
        shell.typeLine(
            'clear; echo "IN=$PWD CFG=$CLAUDE_CONFIG_DIR"; command -v claude; command -v gh; test -n "$GH_TOKEN" && echo GH-TOKEN-SET',
        );
        let screen = await shell.waitFor('GH-TOKEN-SET');
        expect(screen).toContain(`IN=${PLAYGROUND_WORKSPACE} CFG=${PEN_USER.home}/.claude`);
        expect(screen).toContain('/opt/pen/bin/claude');
        expect(screen).toContain('/opt/pen/bin/gh');

        shell.typeLine('sleep 30');
        await new Promise((resolve) => setTimeout(resolve, 1000));
        shell.pressKeys('C-c');
        shell.typeLine('echo STILL-HERE; exit 4');
        screen = await shell.waitFor('PEN_EXIT=');
        expect(screen).toContain('STILL-HERE');
        expect(screen).toContain('PEN_EXIT=4');
        expect(await isClaudeRunningInPen()).toBe(true);
        claude.close();
    }, 600_000);

    it('starts a stopped container', async () => {
        const container = await findMainContainer(name);
        execFileSync('docker', ['stop', '-t', '1', container?.id ?? ''], { stdio: 'ignore' });
        const shell = openPenTerminal({ label: 'restart', args: ['shell', name] });
        const screen = await shell.waitFor(PLAYGROUND_PROMPT);
        expect(screen).toContain('starting the container...');
        shell.typeLine('exit');
        await shell.waitFor('PEN_EXIT=0');
        const restarted = await findMainContainer(name);
        expect(restarted !== undefined && isContainerRunning(restarted)).toBe(true);
        expect(findPenRecord(name)?.image).toBe(BASE_IMAGE);
    }, 180_000);

    it('says to run pen resume first on a removed pen', () => {
        const clone = cloneFolder({ name, repo: PLAYGROUND });
        renameSync(clone, `${clone}-gone`);
        try {
            const result = runPen('shell', name);
            expect(result.status).toBe(1);
            expect(result.stderr).toContain(`${name} is removed.`);
            expect(result.stderr).toContain(`pen resume ${name}`);
        } finally {
            renameSync(`${clone}-gone`, clone);
        }
    });
});
