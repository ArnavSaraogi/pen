import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as docker from '../../src/integrations/docker/index.js';
import { findPenContainer } from '../../src/modules/pen-containers/index.js';
import { cloneFolder, findPenRecord, penPaths } from '../../src/modules/pen-records/index.js';
import {
    PLAYGROUND,
    PLAYGROUND_WORKSPACE,
    makeDotfiles,
    readStubCalls,
    runDocker,
    runGitInClone,
    runPen,
    runWithConfig,
    type Terminal,
    useTestPens,
    waitUntilClaudeStops,
} from './helpers/index.js';

const pens = useTestPens();
const name = pens.nameFor('res');
function readLastArgs(pen = name): string[] | undefined {
    return readStubCalls(pen).at(-1)?.args;
}

function runGit(...args: string[]): string {
    return runGitInClone({ name, args });
}

async function quit(terminal: Terminal): Promise<void> {
    terminal.close();
    await waitUntilClaudeStops(name);
}

describe('pen resume', () => {
    let terminal: Terminal;

    it('stops when there is no pen by that name', () => {
        expect(runPen('resume', 'no-such-pen').status).toBe(1);
        expect(existsSync(penPaths('no-such-pen').penFolder)).toBe(false);
    });

    it("refuses while Claude is open, and starts a new chat when there's none yet", async () => {
        terminal = await pens.createPen(name);
        const active = runPen('resume', name);
        expect(active.status).toBe(1);
        expect(active.stderr).toContain('already open');

        await quit(terminal);
        writeFileSync(join(cloneFolder({ name, repo: PLAYGROUND }), '.stub-chat'), '');
        terminal = pens.openPen('resume', name);
        await terminal.waitFor('stub claude is open');
        expect(readLastArgs()).not.toContain('--continue');
    }, 600_000);

    it('continues the latest chat, or lets you pick one with --pick', async () => {
        await quit(terminal);
        terminal = pens.openPen('resume', name);
        await terminal.waitFor('stub claude is open');
        expect(readLastArgs()).toContain('--continue');

        await quit(terminal);
        terminal = pens.openPen('resume', name, '--pick');
        await terminal.waitFor('stub claude is open');
        expect(readLastArgs()).toContain('--resume');
    }, 120_000);

    it('starts a stopped container first', async () => {
        await quit(terminal);
        expect(runPen('stop', name).status).toBe(0);
        terminal = pens.openPen('resume', name);
        await terminal.waitFor('stub claude is open');
        expect(readLastArgs()).toContain('--continue');
    }, 180_000);

    it('clones a removed pen again, on the branch it was on, keeping the chats', async () => {
        await quit(terminal);
        rmSync(join(cloneFolder({ name, repo: PLAYGROUND }), '.stub-chat'));
        runGit('switch', '--quiet', 'main');
        expect(runPen('rm', name).status).toBe(0);
        expect(findPenRecord(name)?.removedBranch).toBe('main');

        terminal = pens.openPen('resume', name);
        await terminal.waitFor('stub claude is open');
        expect(runGit('branch', '--show-current')).toBe('main');
        expect(readLastArgs()).toContain('--continue');
        const record = findPenRecord(name);
        expect(record?.removedBranch).toBeUndefined();
        expect(record?.isSetUp).toBe(true);
    }, 600_000);

    it("starts from the starting branch when that branch isn't on GitHub", async () => {
        await quit(terminal);
        runGit('switch', '--quiet', '--create', 'test-not-on-github');
        expect(runPen('rm', name).status).toBe(0);

        terminal = pens.openPen('resume', name);
        const screen = await terminal.waitFor('stub claude is open');
        expect(screen).toContain('test-not-on-github');
        expect(runGit('branch', '--show-current')).toBe('simple');
    }, 600_000);

    it('deletes the old container and rebuilds when the clone was deleted by hand', async () => {
        await quit(terminal);
        const old = await findPenContainer(name);
        expect(old?.state).toBe(docker.ContainerState.Running);
        rmSync(penPaths(name).cloneParentFolder, { recursive: true });

        terminal = pens.openPen('resume', name);
        await terminal.waitFor('stub claude is open');
        const container = await findPenContainer(name);
        expect(container?.id).not.toBe(old?.id);
        writeFileSync(join(cloneFolder({ name, repo: PLAYGROUND }), 'marker'), '');
        expect(runDocker('exec', container?.id ?? '', 'ls', PLAYGROUND_WORKSPACE)).toContain('marker');
    }, 600_000);

    it('finishes a pen new that was interrupted', async () => {
        const other = pens.nameFor('resi');
        const waitTheFirstTime = '[ -e ~/.claude/waited ] || { touch ~/.claude/waited; sleep 60; }';
        await runWithConfig({
            config: { dotfiles: { path: makeDotfiles(waitTheFirstTime) } },
            run: async () => {
                const interrupted = pens.openPen('new', PLAYGROUND, other, '--from', 'simple');
                await vi.waitUntil(() => existsSync(join(penPaths(other).claudeFolder, 'waited')), 30_000);
                interrupted.pressKeys('C-c');
                await interrupted.waitFor('PEN_EXIT=130');
                expect(findPenRecord(other)?.isSetUp).toBe(false);

                const resumed = pens.openPen('resume', other);
                await resumed.waitFor('stub claude is open');
                expect(findPenRecord(other)?.isSetUp).toBe(true);
                expect(readLastArgs(other)).not.toContain('--continue');
            },
        });
    }, 600_000);

    it('refuses to start a stopped pen beyond maxRunning', async () => {
        await quit(terminal);
        expect(runPen('stop', name).status).toBe(0);
        await runWithConfig({
            config: { maxRunning: 1 },
            run: async () => {
                for (const command of ['resume', 'shell']) {
                    const result = runPen(command, name);
                    expect(result.status).toBe(1);
                    expect(result.stderr).toContain('maxRunning');
                }
                expect((await findPenContainer(name))?.state).toBe(docker.ContainerState.Exited);
            },
        });
    }, 120_000);
});
