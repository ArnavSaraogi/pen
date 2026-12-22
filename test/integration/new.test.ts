import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PEN_USER } from '../../src/modules/base-image/index.js';
import { findPenContainer, isContainerRunning } from '../../src/modules/pen-containers/index.js';
import { cloneFolder, findPenRecord, penPaths } from '../../src/modules/pen-records/index.js';
import {
    PLAYGROUND,
    PLAYGROUND_WORKSPACE,
    isClaudeRunningInPen,
    listContainerIds,
    makeDotfiles,
    readStubCalls,
    runPen,
    runWithConfig,
    type Terminal,
    useTestPens,
    waitUntilClaudeStops,
} from './helpers/index.js';

const pens = useTestPens();

describe('pen new', () => {
    const name = pens.nameFor('new');
    let terminal: Terminal;

    it('clones, starts a container and opens Claude in the terminal, without prompts', async () => {
        terminal = pens.openPen('new', PLAYGROUND, name, '--from', 'simple');
        await terminal.waitFor('stub claude is open');
        const [call] = readStubCalls(name);
        expect(call?.args).toContain('--dangerously-skip-permissions');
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
            isSetUp: true,
        });
        expect(await isClaudeRunningInPen(name)).toBe(true);
    }, 600_000);

    it('stops Claude when its terminal closes, even when Claude ignores the hangup', async () => {
        writeFileSync(join(cloneFolder({ name, repo: PLAYGROUND }), '.stub-ignores-hangup'), '');
        terminal.close();
        await waitUntilClaudeStops(name);
        const container = await findPenContainer(name);
        expect(container !== undefined && isContainerRunning(container)).toBe(true);
    }, 60_000);

    it('refuses a name that is already used, and changes nothing', () => {
        const record = findPenRecord(name);
        expect(runPen('new', PLAYGROUND, name).status).toBe(1);
        expect(findPenRecord(name)).toEqual(record);
    });

    it('refuses more running pens than maxRunning allows, before making anything', async () => {
        const other = pens.nameFor('max');
        await runWithConfig({
            config: { maxRunning: 1 },
            run: () => {
                const result = runPen('new', PLAYGROUND, other, '--from', 'simple');
                expect(result.status).toBe(1);
                expect(result.stderr).toContain('maxRunning');
                expect(existsSync(penPaths(other).penFolder)).toBe(false);
                return Promise.resolve();
            },
        });
    });

    it("refuses a branch that doesn't exist, or a repo it can't reach, before making anything", () => {
        const missing = pens.nameFor('missing');
        const noBranch = runPen('new', PLAYGROUND, missing, '--from', 'no-such-branch');
        expect(noBranch.status).toBe(1);
        expect(noBranch.stderr).toContain('no-such-branch');
        const noRepo = runPen('new', `${PLAYGROUND}-nope`, missing);
        expect(noRepo.status).toBe(1);
        expect(noRepo.stderr).toContain(`${PLAYGROUND}-nope`);
        expect(existsSync(penPaths(missing).penFolder)).toBe(false);
    });

    it('refuses dotfiles that are missing, before making anything', async () => {
        const other = pens.nameFor('nodot');
        await runWithConfig({
            config: { dotfiles: { path: '/no/such/dotfiles' } },
            run: () => {
                const result = runPen('new', PLAYGROUND, other, '--from', 'simple');
                expect(result.status).toBe(1);
                expect(result.stderr).toContain('/no/such/dotfiles');
                expect(existsSync(penPaths(other).penFolder)).toBe(false);
                return Promise.resolve();
            },
        });
    });
});

describe('pen new when a step fails', () => {
    it('shows the error and the start log, and deletes what it made', async () => {
        const name = pens.nameFor('fail');
        await runWithConfig({
            config: { dotfiles: { path: makeDotfiles('echo "dotfiles going wrong"\nexit 3') } },
            run: () => {
                const result = runPen('new', PLAYGROUND, name, '--from', 'simple');
                expect(result.status).toBe(1);
                expect(result.stderr).toContain(penPaths(name).startLogFile);
                expect(readFileSync(penPaths(name).startLogFile, 'utf8')).toContain('dotfiles going wrong');
                expect(existsSync(penPaths(name).penFolder)).toBe(false);
                expect(listContainerIds(name)).toEqual([]);
                return Promise.resolve();
            },
        });
    }, 600_000);
});

describe('pen new interrupted', () => {
    it('leaves the pen for pen resume when Ctrl-C is pressed', async () => {
        const name = pens.nameFor('int');
        await runWithConfig({
            config: { dotfiles: { path: makeDotfiles('sleep 60') } },
            run: async () => {
                const terminal = pens.openPen('new', PLAYGROUND, name);
                await terminal.waitFor('installing your dotfiles...');
                terminal.pressKeys('C-c');
                const screen = await terminal.waitFor('PEN_EXIT=');
                expect(screen).toContain(`pen resume ${name}`);
                expect(screen).toContain('PEN_EXIT=130');
                expect(findPenRecord(name)?.name).toBe(name);
            },
        });
    }, 600_000);
});

describe('pen new while another command wants the pen', () => {
    it('keeps the container it is setting up', async () => {
        const name = pens.nameFor('busy');
        const waitUpTo10Seconds = 'timeout 10 sh -c "until [ -e ~/.claude/continue ]; do sleep 0.1; done" || true';
        await runWithConfig({
            config: { dotfiles: { path: makeDotfiles(waitUpTo10Seconds) } },
            run: async () => {
                const terminal = pens.openPen('new', PLAYGROUND, name, '--from', 'simple');
                await terminal.waitFor('installing your dotfiles...');
                const shell = runPen('shell', name);
                expect(shell.status).toBe(1);
                expect(shell.stderr).toContain('another pen command');
                writeFileSync(join(penPaths(name).claudeFolder, 'continue'), '');
                await terminal.waitFor('stub claude is open');
                expect(listContainerIds(name)).toHaveLength(1);
            },
        });
    }, 600_000);
});
