import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BASE_IMAGE, PEN_USER } from '../../src/modules/base-image/index.js';
import { isClaudeRunning } from '../../src/modules/claude-in-pen/index.js';
import {
    findMainContainer,
    isContainerRunning,
    listRunningPenNames,
} from '../../src/modules/pen-docker-objects/index.js';
import { findPenRecord, penPaths } from '../../src/modules/pen-records/index.js';
import { configFile, logFile } from '../../src/platform/paths/index.js';
import {
    PLAYGROUND,
    PLAYGROUND_WORKSPACE,
    deleteLabelled,
    listLabelled,
    makeDotfiles,
    useRealSecrets,
    useStubTools,
} from './helpers.js';
import { PEN, openTerminal, type Terminal } from './terminal.js';

const suffix = Math.random().toString(36).slice(2, 7);
const made: string[] = [];
const terminals: Terminal[] = [];

beforeAll(async () => {
    useRealSecrets();
    await useStubTools();
});
afterAll(() => {
    for (const terminal of terminals) terminal.close();
    for (const name of made) deleteLabelled(name);
});

function runPen(...args: string[]): SpawnSyncReturns<string> {
    return spawnSync('node', [PEN, ...args], { encoding: 'utf8' });
}

function openPenTerminal({ name, args }: { name: string; args: string[] }): Terminal {
    made.push(name);
    const terminal = openTerminal({ session: `pen-test-${name}`, penArgs: args });
    terminals.push(terminal);
    return terminal;
}

interface StubCall {
    readonly args: string[];
    readonly cwd: string;
    readonly tty: boolean;
    readonly env: Record<string, string>;
}

function readStubCalls(name: string): StubCall[] {
    const file = join(penPaths(name).claudeFolder, 'stub-calls.jsonl');
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as StubCall);
}

async function isClaudeRunningIn(name: string): Promise<boolean> {
    const container = await findMainContainer(name);
    return container !== undefined && (await isClaudeRunning(container.id));
}

async function waitUntil(check: () => Promise<boolean>): Promise<void> {
    const deadline = Date.now() + 20_000;
    while (!(await check())) {
        if (Date.now() > deadline) throw new Error('timed out');
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
}

describe('pen new', () => {
    const name = `test-new-${suffix}`;
    let terminal: Terminal;

    it('clones, builds and opens Claude in the terminal, without prompts', async () => {
        terminal = openPenTerminal({ name, args: ['new', PLAYGROUND, name, '--from', 'simple'] });
        const screen = await terminal.waitFor('stub claude is open');
        expect(screen).toContain(`cloning ${PLAYGROUND} (simple)`);
        expect(screen).toContain('starting the container...');
        expect(screen).toContain('starting Claude...');

        const [call] = readStubCalls(name);
        expect(call?.args).toEqual([
            '--dangerously-skip-permissions',
            '--settings',
            '{"skipDangerousModePermissionPrompt":true}',
        ]);
        expect(call?.tty).toBe(true);
        expect(call?.cwd).toBe(PLAYGROUND_WORKSPACE);
        expect(call?.env).toMatchObject({
            CLAUDE_CONFIG_DIR: `${PEN_USER.home}/.claude`,
            DISABLE_AUTOUPDATER: '1',
            GH_TOKEN: '[set]',
        });
        expect(call?.env.CLAUDE_CODE_OAUTH_TOKEN ?? call?.env.ANTHROPIC_API_KEY).toBe('[set]');
        expect(call?.env.PATH?.startsWith('/opt/pen/bin:')).toBe(true);

        expect(findPenRecord(name)).toMatchObject({
            name,
            repo: PLAYGROUND,
            startBranch: 'simple',
            image: BASE_IMAGE,
        });
        expect(readFileSync(logFile(), 'utf8')).toContain(`created pen ${name} from ${PLAYGROUND} (simple)`);
        expect(await isClaudeRunningIn(name)).toBe(true);
    }, 600_000);

    it('stops Claude when its terminal closes, even when Claude ignores the hangup', async () => {
        terminal.close();
        await waitUntil(async () => !(await isClaudeRunningIn(name)));
        const container = await findMainContainer(name);
        expect(container !== undefined && isContainerRunning(container)).toBe(true);
    }, 60_000);

    it('refuses a name that is already used, and changes nothing', () => {
        const result = runPen('new', PLAYGROUND, name);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`the name ${name} is already used on this machine.`);
    });

    it('refuses more running pens than maxRunning allows, before making anything', async () => {
        const running = (await listRunningPenNames()).length;
        expect(running).toBeGreaterThanOrEqual(1);
        writeFileSync(configFile(), JSON.stringify({ maxRunning: running }));
        try {
            const other = `test-max-${suffix}`;
            made.push(other);
            const result = runPen('new', PLAYGROUND, other, '--from', 'simple');
            expect(result.status).toBe(1);
            expect(result.stderr).toMatch(/\d+ pens? (is|are) running, the most maxRunning in config.json allows\./);
            expect(existsSync(penPaths(other).penFolder)).toBe(false);
        } finally {
            writeFileSync(configFile(), '{}');
        }
    });

    it("refuses a branch that doesn't exist, or a repo it can't reach, before making anything", () => {
        const missing = `test-missing-${suffix}`;
        let result = runPen('new', PLAYGROUND, missing, '--from', 'no-such-branch');
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`${PLAYGROUND} has no branch no-such-branch on GitHub.`);
        result = runPen('new', `${PLAYGROUND}-nope`, missing);
        expect(result.stderr).toContain("can't find");
        expect(existsSync(penPaths(missing).penFolder)).toBe(false);
    });
});

describe('pen new when a step fails', () => {
    it('shows the error and the build log, and deletes what it made', () => {
        const name = `test-fail-${suffix}`;
        made.push(name);
        const dotfiles = makeDotfiles('echo "dotfiles going wrong"\nexit 3');
        writeFileSync(configFile(), JSON.stringify({ dotfiles: { path: dotfiles } }));
        try {
            const result = runPen('new', PLAYGROUND, name, '--from', 'simple');
            expect(result.status).toBe(1);
            expect(result.stderr).toContain('starting the container failed');
            expect(result.stderr).toContain(penPaths(name).buildLogFile);
            expect(readFileSync(penPaths(name).buildLogFile, 'utf8')).toContain('dotfiles going wrong');
            expect(existsSync(penPaths(name).penFolder)).toBe(false);
            expect(listLabelled(name)).toEqual({ containers: [], images: [], volumes: [], networks: [] });
        } finally {
            writeFileSync(configFile(), '{}');
        }
    }, 600_000);
});

describe('pen new interrupted', () => {
    it('leaves the pen for pen resume when Ctrl-C is pressed', async () => {
        const name = `test-int-${suffix}`;
        writeFileSync(configFile(), JSON.stringify({ dotfiles: { path: makeDotfiles('sleep 60') } }));
        try {
            const terminal = openPenTerminal({ name, args: ['new', PLAYGROUND, name] });
            await terminal.waitFor('installing your dotfiles...');
            terminal.pressKeys('C-c');
            const screen = await terminal.waitFor('PEN_EXIT=');
            expect(screen).toContain(`Run \`pen resume ${name}\` to finish it`);
            expect(screen).toContain('PEN_EXIT=130');
            expect(findPenRecord(name)?.name).toBe(name);
            expect(readFileSync(logFile(), 'utf8')).toContain(`pen new for ${name} was interrupted`);
        } finally {
            writeFileSync(configFile(), '{}');
        }
    }, 600_000);
});
