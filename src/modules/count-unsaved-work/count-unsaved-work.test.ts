import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
    countUnsavedWork,
    describeUnsavedWork,
    isWorkSaved,
    listCloneWorktrees,
    summarizeUnsavedWork,
} from './count-unsaved-work.js';

const WORKSPACE = '/workspaces/repo';

function git({ folder, args }: { folder: string; args: string[] }): string {
    return execFileSync('git', args, {
        cwd: folder,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
            ...process.env,
            GIT_AUTHOR_NAME: 'Test',
            GIT_AUTHOR_EMAIL: 'test@example.com',
            GIT_COMMITTER_NAME: 'Test',
            GIT_COMMITTER_EMAIL: 'test@example.com',
            GIT_CONFIG_GLOBAL: '/dev/null',
        },
    });
}

let clone: string;
const countWork = () => countUnsavedWork({ cloneFolder: clone, workspaceFolder: WORKSPACE });

beforeEach(() => {
    const root = mkdtempSync(join(tmpdir(), 'pen-git-'));
    const seed = join(root, 'seed');
    mkdirSync(seed);
    git({ folder: seed, args: ['init', '-q', '-b', 'main'] });
    writeFileSync(join(seed, 'app.js'), 'one\n');
    writeFileSync(join(seed, 'other.js'), 'two\n');
    git({ folder: seed, args: ['add', '.'] });
    git({ folder: seed, args: ['commit', '-q', '-m', 'first'] });
    git({ folder: root, args: ['clone', '-q', '--bare', seed, 'origin.git'] });
    git({ folder: root, args: ['clone', '-q', join(root, 'origin.git'), 'repo'] });
    clone = join(root, 'repo');
});

function commit({ folder, file, message }: { folder: string; file: string; message: string }): void {
    writeFileSync(join(folder, file), message + '\n');
    git({ folder, args: ['add', file] });
    git({ folder, args: ['commit', '-q', '-m', message] });
}

function toContainerPaths({ worktree, id }: { worktree: string; id: string }): void {
    const admin = join(clone, '.git', 'worktrees', id);
    writeFileSync(join(admin, 'gitdir'), readFileSync(join(admin, 'gitdir'), 'utf8').replace(clone, WORKSPACE));
    writeFileSync(join(worktree, '.git'), `gitdir: ${WORKSPACE}/.git/worktrees/${id}\n`);
}

describe('counting unsaved work', () => {
    it('finds nothing in a fresh clone', async () => {
        const work = await countWork();
        expect(work).toEqual({ changedFiles: 0, unpushed: [] });
        expect(isWorkSaved(work)).toBe(true);
    });

    it('counts changed, staged, renamed and untracked files', async () => {
        writeFileSync(join(clone, 'app.js'), 'changed\n');
        writeFileSync(join(clone, 'new.js'), 'new\n');
        mkdirSync(join(clone, 'dir'));
        writeFileSync(join(clone, 'dir', 'a.js'), 'a\n');
        git({ folder: clone, args: ['mv', 'other.js', 'renamed.js'] });
        const work = await countWork();
        expect(work.changedFiles).toBe(4);
        expect(isWorkSaved(work)).toBe(false);
    });

    it('counts commits on any branch that GitHub does not have, until pushed', async () => {
        commit({ folder: clone, file: 'app.js', message: 'on main' });
        git({ folder: clone, args: ['switch', '-q', '-c', 'feature'] });
        commit({ folder: clone, file: 'a.js', message: 'feature 1' });
        commit({ folder: clone, file: 'b.js', message: 'feature 2' });
        git({ folder: clone, args: ['switch', '-q', 'main'] });
        expect((await countWork()).unpushed).toEqual([
            { branch: 'feature', commits: 3 },
            { branch: 'main', commits: 1 },
        ]);

        git({ folder: clone, args: ['push', '-q', 'origin', 'main', 'feature'] });
        expect((await countWork()).unpushed).toEqual([]);
    });

    it('counts commits on a detached HEAD that no branch holds', async () => {
        git({ folder: clone, args: ['switch', '-q', '--detach'] });
        commit({ folder: clone, file: 'x.js', message: 'detached' });
        expect((await countWork()).unpushed).toEqual([{ branch: 'detached HEAD', commits: 1 }]);
    });

    it("counts work in Claude Code's worktrees in .claude/worktrees/, whose records use container paths", async () => {
        const worktree = join(clone, '.claude', 'worktrees', 'wt');
        git({ folder: clone, args: ['worktree', 'add', '-q', '-b', 'wt-branch', worktree] });
        toContainerPaths({ worktree: worktree, id: 'wt' });
        // git on the machine can't follow the container path on its own.
        expect(() => git({ folder: worktree, args: ['status'] })).toThrow();

        expect(listCloneWorktrees({ cloneFolder: clone, workspaceFolder: WORKSPACE })).toEqual([
            { path: worktree, gitFolder: join(clone, '.git', 'worktrees', 'wt') },
        ]);
        expect(await countWork()).toEqual({ changedFiles: 0, unpushed: [] });

        writeFileSync(join(worktree, 'app.js'), 'changed in the worktree\n');
        writeFileSync(join(worktree, 'untracked.js'), 'x\n');
        expect((await countWork()).changedFiles).toBe(2);

        git({
            folder: clone,
            args: ['--git-dir', join(clone, '.git', 'worktrees', 'wt'), '--work-tree', worktree, 'add', 'app.js'],
        });
        git({
            folder: clone,
            args: [
                '--git-dir',
                join(clone, '.git', 'worktrees', 'wt'),
                '--work-tree',
                worktree,
                'commit',
                '-q',
                '-m',
                'in worktree',
            ],
        });
        const work = await countWork();
        expect(work.changedFiles).toBe(1);
        expect(work.unpushed).toEqual([{ branch: 'wt-branch', commits: 1 }]);
    });

    const gitVersion = /(\d+)\.(\d+)/.exec(execFileSync('git', ['--version'], { encoding: 'utf8' }));
    const relativePaths = Number(gitVersion?.[1]) > 2 || Number(gitVersion?.[2]) >= 48;

    it.runIf(relativePaths)('counts worktrees recorded with relative paths (git 2.48 or newer)', async () => {
        const worktree = join(clone, '.claude', 'worktrees', 'rel');
        git({ folder: clone, args: ['worktree', 'add', '-q', '--relative-paths', '-b', 'rel-branch', worktree] });
        writeFileSync(join(worktree, 'new.js'), 'x\n');
        expect(
            listCloneWorktrees({ cloneFolder: clone, workspaceFolder: WORKSPACE }).map((found) => found.path),
        ).toEqual([worktree]);
        expect((await countWork()).changedFiles).toBe(1);
    });

    it('leaves out worktrees outside the clone, which exist only in the container', async () => {
        const outside = join(clone, '..', 'outside');
        git({ folder: clone, args: ['worktree', 'add', '-q', '-b', 'outside-branch', outside] });
        const admin = join(clone, '.git', 'worktrees', 'outside');
        writeFileSync(join(admin, 'gitdir'), '/home/node/outside/.git\n');
        renameSync(outside, outside + '-gone');
        expect(listCloneWorktrees({ cloneFolder: clone, workspaceFolder: WORKSPACE })).toEqual([]);
        expect((await countWork()).changedFiles).toBe(0);
    });
});

describe('describing unsaved work', () => {
    const onOneBranch = { changedFiles: 1, unpushed: [{ branch: 'main', commits: 2 }] };
    const onTwoBranches = {
        changedFiles: 3,
        unpushed: [
            { branch: 'a', commits: 1 },
            { branch: 'detached HEAD', commits: 2 },
        ],
    };

    it('names every branch', () => {
        expect(describeUnsavedWork(onOneBranch)).toBe('1 file changed, 2 commits not pushed on main');
        expect(describeUnsavedWork(onTwoBranches)).toBe(
            '3 files changed, 1 commit not pushed on a, 2 commits not pushed on detached HEAD',
        );
    });

    it('fits in a table', () => {
        expect(summarizeUnsavedWork({ changedFiles: 0, unpushed: [] })).toBe('all pushed');
        expect(summarizeUnsavedWork(onOneBranch)).toBe('1 file changed, 2 commits not pushed');
        expect(summarizeUnsavedWork(onTwoBranches)).toBe('3 files changed, 2 branches not pushed');
    });
});
