import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findPenContainer } from '../../src/modules/pen-containers/index.js';
import { cloneFolder, createPenRecord, findPenRecord, penPaths } from '../../src/modules/pen-records/index.js';
import {
    PLAYGROUND,
    PLAYGROUND_WORKSPACE,
    listContainerIds,
    runDocker,
    runGitInClone,
    runPen,
    type Terminal,
    useTestPens,
    waitUntilClaudeStops,
} from './helpers/index.js';

const pens = useTestPens();

describe('pen rm', () => {
    const name = pens.nameFor('rm');
    const clone = cloneFolder({ name, repo: PLAYGROUND });
    let claude: Terminal;

    it("won't remove a pen while Claude is working in it", async () => {
        claude = await pens.createPen(name);
        const result = runPen('rm', name);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain(`Claude is working in ${name}`);
        expect(existsSync(clone)).toBe(true);
    }, 600_000);

    it("won't remove a pen with work that isn't on GitHub", async () => {
        claude.close();
        await waitUntilClaudeStops(name);
        runGitInClone({ name, args: ['switch', '--quiet', '--create', 'test-rm-branch'] });
        writeFileSync(join(clone, 'notes.txt'), 'x\n');
        runGitInClone({ name, args: ['add', 'notes.txt'] });
        runGitInClone({ name, args: ['commit', '--quiet', '-m', 'not pushed'] });
        writeFileSync(join(clone, 'scratch.txt'), 'y\n');

        const result = runPen('rm', name);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('test-rm-branch');
    });

    it('with --force, removes everything but the record and the chats, even files made as root', async () => {
        // A folder made as root inside the container can't be deleted from the machine.
        const container = await findPenContainer(name);
        const script = `mkdir -p ${PLAYGROUND_WORKSPACE}/root-only && touch ${PLAYGROUND_WORKSPACE}/root-only/file`;
        runDocker('exec', '-u', 'root', container?.id ?? '', 'sh', '-c', script);

        const result = runPen('rm', name, '--force');
        expect(result.status).toBe(0);

        const paths = penPaths(name);
        expect(findPenRecord(name)?.removedBranch).toBe('test-rm-branch');
        expect(existsSync(paths.cloneParentFolder)).toBe(false);
        expect(existsSync(join(paths.claudeFolder, 'stub-calls.jsonl'))).toBe(true);
        expect(existsSync(paths.startLogFile)).toBe(true);
        expect(listContainerIds(name)).toEqual([]);
        expect(runPen('ls', '--all').stdout).toMatch(new RegExp(`${name}\\s+${PLAYGROUND}\\s+removed`));
    }, 120_000);

    it("won't remove a pen when git can't check its work, unless forced", () => {
        const broken = pens.nameFor('rmb');
        const folder = cloneFolder(createPenRecord({ name: broken, repo: PLAYGROUND, startBranch: 'main' }));
        mkdirSync(join(folder, '.git'), { recursive: true });
        writeFileSync(join(folder, 'notes.txt'), 'x\n');
        expect(runPen('rm', broken).status).toBe(1);
        expect(existsSync(join(folder, 'notes.txt'))).toBe(true);
        expect(runPen('rm', broken, '--force').status).toBe(0);
        expect(existsSync(folder)).toBe(false);
    });

    it('remembers the branch when --force stops Claude', async () => {
        const other = pens.nameFor('rmf');
        const open = await pens.createPen(other);
        runGitInClone({ name: other, args: ['switch', '--quiet', 'main'] });
        expect(runPen('rm', other, '--force').status).toBe(0);
        await open.waitFor('PEN_EXIT=');
        expect(findPenRecord(other)?.removedBranch).toBe('main');
    }, 600_000);

    it('keeps the chats when run again on a removed pen', () => {
        expect(runPen('rm', name).status).toBe(0);
        expect(existsSync(penPaths(name).claudeFolder)).toBe(true);
    });

    it('with --purge, deletes the chats and the start log too', () => {
        const result = runPen('rm', name, '--purge');
        expect(result.status).toBe(0);
        expect(existsSync(penPaths(name).penFolder)).toBe(false);
        expect(existsSync(penPaths(name).startLogFile)).toBe(false);

        expect(runPen('rm', name).status).toBe(1);
    });
});
