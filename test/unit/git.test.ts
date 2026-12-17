import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { countWork, gitAuthEnv, isSaved, worktreesInClone } from '../../src/git.js';

const WORKSPACE = '/workspaces/repo';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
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

/** A bare "GitHub" repo with one commit on main, and a clone of it. */
beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'pen-git-'));
  const seed = join(root, 'seed');
  mkdirSync(seed);
  git(seed, 'init', '-q', '-b', 'main');
  writeFileSync(join(seed, 'app.js'), 'one\n');
  writeFileSync(join(seed, 'other.js'), 'two\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-q', '-m', 'first');
  git(root, 'clone', '-q', '--bare', seed, 'origin.git');
  git(root, 'clone', '-q', join(root, 'origin.git'), 'repo');
  clone = join(root, 'repo');
});

function commit(cwd: string, file: string, message: string) {
  writeFileSync(join(cwd, file), message + '\n');
  git(cwd, 'add', file);
  git(cwd, 'commit', '-q', '-m', message);
}

/** Moves a worktree's records to container paths, as if Claude made it inside the pen. */
function toContainerPaths(worktree: string, id: string) {
  const admin = join(clone, '.git', 'worktrees', id);
  writeFileSync(join(admin, 'gitdir'), readFileSync(join(admin, 'gitdir'), 'utf8').replace(clone, WORKSPACE));
  writeFileSync(join(worktree, '.git'), `gitdir: ${WORKSPACE}/.git/worktrees/${id}\n`);
}

describe('counting unsaved work', () => {
  it('finds nothing in a fresh clone', async () => {
    const work = await countWork(clone, WORKSPACE);
    expect(work).toEqual({ changedFiles: 0, unpushed: [] });
    expect(isSaved(work)).toBe(true);
  });

  it('counts changed, staged, renamed and untracked files', async () => {
    writeFileSync(join(clone, 'app.js'), 'changed\n');
    writeFileSync(join(clone, 'new.js'), 'new\n');
    mkdirSync(join(clone, 'dir'));
    writeFileSync(join(clone, 'dir', 'a.js'), 'a\n');
    git(clone, 'mv', 'other.js', 'renamed.js');
    const work = await countWork(clone, WORKSPACE);
    expect(work.changedFiles).toBe(4);
    expect(isSaved(work)).toBe(false);
  });

  it('counts commits on any branch that GitHub does not have, until pushed', async () => {
    commit(clone, 'app.js', 'on main');
    git(clone, 'switch', '-q', '-c', 'feature');
    commit(clone, 'a.js', 'feature 1');
    commit(clone, 'b.js', 'feature 2');
    git(clone, 'switch', '-q', 'main');
    expect((await countWork(clone, WORKSPACE)).unpushed).toEqual([
      { branch: 'feature', commits: 3 },
      { branch: 'main', commits: 1 },
    ]);

    git(clone, 'push', '-q', 'origin', 'main', 'feature');
    expect((await countWork(clone, WORKSPACE)).unpushed).toEqual([]);
  });

  it('counts commits on a detached HEAD that no branch holds', async () => {
    git(clone, 'switch', '-q', '--detach');
    commit(clone, 'x.js', 'detached');
    expect((await countWork(clone, WORKSPACE)).unpushed).toEqual([{ branch: 'detached HEAD', commits: 1 }]);
  });

  it("counts work in Claude Code's worktrees in .claude/worktrees/, whose records use container paths", async () => {
    const worktree = join(clone, '.claude', 'worktrees', 'wt');
    git(clone, 'worktree', 'add', '-q', '-b', 'wt-branch', worktree);
    toContainerPaths(worktree, 'wt');
    // git on the machine can't follow the container path on its own.
    expect(() => git(worktree, 'status')).toThrow();

    expect(worktreesInClone(clone, WORKSPACE)).toEqual([{ path: worktree, gitDir: join(clone, '.git', 'worktrees', 'wt') }]);
    expect(await countWork(clone, WORKSPACE)).toEqual({ changedFiles: 0, unpushed: [] });

    writeFileSync(join(worktree, 'app.js'), 'changed in the worktree\n');
    writeFileSync(join(worktree, 'untracked.js'), 'x\n');
    expect((await countWork(clone, WORKSPACE)).changedFiles).toBe(2);

    git(clone, '--git-dir', join(clone, '.git', 'worktrees', 'wt'), '--work-tree', worktree, 'add', 'app.js');
    git(clone, '--git-dir', join(clone, '.git', 'worktrees', 'wt'), '--work-tree', worktree, 'commit', '-q', '-m', 'in worktree');
    const work = await countWork(clone, WORKSPACE);
    expect(work.changedFiles).toBe(1);
    expect(work.unpushed).toEqual([{ branch: 'wt-branch', commits: 1 }]);
  });

  const gitVersion = /(\d+)\.(\d+)/.exec(execFileSync('git', ['--version'], { encoding: 'utf8' }));
  const relativePaths = Number(gitVersion?.[1]) > 2 || Number(gitVersion?.[2]) >= 48;

  it.runIf(relativePaths)('counts worktrees recorded with relative paths (git 2.48 or newer)', async () => {
    const worktree = join(clone, '.claude', 'worktrees', 'rel');
    git(clone, 'worktree', 'add', '-q', '--relative-paths', '-b', 'rel-branch', worktree);
    writeFileSync(join(worktree, 'new.js'), 'x\n');
    expect(worktreesInClone(clone, WORKSPACE).map((w) => w.path)).toEqual([worktree]);
    expect((await countWork(clone, WORKSPACE)).changedFiles).toBe(1);
  });

  it('leaves out worktrees outside the clone, which exist only in the container', async () => {
    const outside = join(clone, '..', 'outside');
    git(clone, 'worktree', 'add', '-q', '-b', 'outside-branch', outside);
    const admin = join(clone, '.git', 'worktrees', 'outside');
    writeFileSync(join(admin, 'gitdir'), '/home/node/outside/.git\n');
    renameSync(outside, outside + '-gone');
    expect(worktreesInClone(clone, WORKSPACE)).toEqual([]);
    expect((await countWork(clone, WORKSPACE)).changedFiles).toBe(0);
  });
});

describe('git credentials', () => {
  it('come from the environment, with the token only in GH_TOKEN', () => {
    const env = gitAuthEnv('ghp_secretvalue');
    const withToken = Object.entries(env).filter(([, value]) => value.includes('ghp_secretvalue'));
    expect(withToken.map(([key]) => key)).toEqual(['GH_TOKEN']);
    expect(env.GIT_CONFIG_VALUE_1).toContain('$GH_TOKEN');
  });
});
