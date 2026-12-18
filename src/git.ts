import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { PenError } from './errors.js';
import { run, RunError } from './run.js';

/**
 * Environment for git to use the GitHub token without saving it anywhere:
 * a credential helper, set through environment variables, that reads the
 * token from GH_TOKEN. The empty helper first drops any helpers from your
 * own git config. Used on the machine and inside pens alike. `extraConfig`
 * adds more settings the same way.
 */
export function gitAuthEnv(token?: string, extraConfig: [string, string][] = []): Record<string, string> {
  const config: [string, string][] = [
    ['credential.https://github.com.helper', ''],
    [
      'credential.https://github.com.helper',
      '!f() { test "$1" = get && echo username=x-access-token && echo "password=$GH_TOKEN"; }; f',
    ],
    ...extraConfig,
  ];
  const env: Record<string, string> = { GIT_CONFIG_COUNT: String(config.length), GIT_TERMINAL_PROMPT: '0' };
  config.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${index}`] = key;
    env[`GIT_CONFIG_VALUE_${index}`] = value;
  });
  if (token !== undefined) env.GH_TOKEN = token;
  return env;
}

export function repoUrl(repo: string): string {
  return `https://github.com/${repo}.git`;
}

/** A blobless clone: full history, with old file versions downloaded when needed. */
export async function clone(options: { token: string; repo: string; branch: string; dir: string }): Promise<void> {
  try {
    await run(
      'git',
      ['clone', '--filter=blob:none', '--branch', options.branch, '--', repoUrl(options.repo), options.dir],
      { env: gitAuthEnv(options.token) },
    );
  } catch (error) {
    if (error instanceof RunError) {
      throw new PenError(`couldn't clone ${options.repo} (${options.branch}): ${error.message}`, error.hint);
    }
    throw error;
  }
}

/** The branch the clone is on, or undefined for a detached HEAD. */
export async function currentBranch(cloneDir: string): Promise<string | undefined> {
  const result = await run('git', ['-c', 'core.fsmonitor=false', 'symbolic-ref', '--quiet', '--short', 'HEAD'], {
    cwd: cloneDir,
    env: { GIT_OPTIONAL_LOCKS: '0' },
    check: false,
  });
  return result.code === 0 ? result.stdout.trim() || undefined : undefined;
}

/** Your git name and email on this machine, if both are set. */
export async function hostGitIdentity(): Promise<{ name: string; email: string } | undefined> {
  const get = async (key: string) => (await run('git', ['config', '--get', key], { check: false })).stdout.trim();
  const [name, email] = await Promise.all([get('user.name'), get('user.email')]);
  return name && email ? { name, email } : undefined;
}

// ---------------------------------------------------------------------------
// Unsaved work

/**
 * git on the machine, reading a clone the agent also uses. `-c core.fsmonitor=false`
 * stops repo config written in the pen from running programs on the machine, and
 * GIT_OPTIONAL_LOCKS=0 keeps `git status` from taking locks Claude might need.
 */
async function hostGit(args: string[], cwd: string): Promise<string> {
  const result = await run('git', ['-c', 'core.fsmonitor=false', ...args], {
    cwd,
    env: { GIT_OPTIONAL_LOCKS: '0' },
  });
  return result.stdout;
}

/** Entries in `git status --porcelain -z` output. */
function countStatus(output: string): number {
  // Renames and copies take two NUL-separated fields.
  const fields = output.split('\0').filter((field) => field !== '');
  let count = 0;
  for (let i = 0; i < fields.length; i++) {
    count++;
    const code = fields[i]?.slice(0, 2) ?? '';
    if (code.includes('R') || code.includes('C')) i++;
  }
  return count;
}

export interface Worktree {
  /** The worktree's folder on the machine. */
  path: string;
  /** git's admin folder for it, in the clone's .git/worktrees/. */
  gitDir: string;
}

/**
 * The clone's linked worktrees that live inside it, as machine paths. Their
 * records point to container paths (`/workspaces/<repo>/...`), so each is
 * mapped from `workspace` (where the clone is in the container) to the clone
 * on the machine. Worktrees outside the clone exist only in the container,
 * and are left out.
 */
export function worktreesInClone(cloneDir: string, workspace: string): Worktree[] {
  const adminRoot = join(cloneDir, '.git', 'worktrees');
  let ids: string[];
  try {
    ids = readdirSync(adminRoot);
  } catch {
    return [];
  }
  const worktrees: Worktree[] = [];
  for (const id of ids) {
    const gitDir = join(adminRoot, id);
    let pointer: string;
    try {
      pointer = readFileSync(join(gitDir, 'gitdir'), 'utf8').trim();
    } catch {
      continue;
    }
    // `gitdir` names the worktree's .git file: absolute (a container path, or a
    // machine path for worktrees made there) or, with worktree.useRelativePaths,
    // relative to the admin folder.
    let dotGit: string;
    if (!isAbsolute(pointer)) dotGit = resolve(gitDir, pointer);
    else if (pointer === workspace || pointer.startsWith(workspace + '/')) dotGit = join(cloneDir, pointer.slice(workspace.length));
    else dotGit = pointer;

    const path = resolve(dotGit, '..');
    const inside = relative(cloneDir, path);
    if (inside === '' || inside.startsWith('..') || isAbsolute(inside) || inside.split(sep).includes('.git')) continue;
    if (!existsSync(path)) continue;
    worktrees.push({ path, gitDir });
  }
  return worktrees;
}

export interface UnpushedBranch {
  branch: string;
  commits: number;
}

export interface Work {
  /** Changed and untracked files, in the clone and its worktrees. */
  changedFiles: number;
  /** Branches (and a detached HEAD) with commits that aren't on GitHub. */
  unpushed: UnpushedBranch[];
}

/** Unsaved work in a few words, as `pen ls` shows it. */
export function describeWork(work: Work): string {
  const parts: string[] = [];
  if (work.changedFiles > 0) parts.push(`${work.changedFiles} file${work.changedFiles === 1 ? '' : 's'} changed`);
  const [only] = work.unpushed;
  if (work.unpushed.length === 1 && only) parts.push(`${only.commits} commit${only.commits === 1 ? '' : 's'} not pushed`);
  if (work.unpushed.length > 1) parts.push(`${work.unpushed.length} branches not pushed`);
  return parts.length === 0 ? 'all pushed' : parts.join(', ');
}

/**
 * Counts unsaved work from the machine, so it works while the container is
 * stopped: changed files in the clone and in worktrees inside it, and commits
 * on any branch that no remote-tracking branch has (what was last fetched
 * from or pushed to GitHub).
 */
export async function countWork(cloneDir: string, workspace: string): Promise<Work> {
  const worktrees = worktreesInClone(cloneDir, workspace);

  // The clone itself, leaving out the worktrees inside it (each counted below).
  const excludes = worktrees.map((w) => `:(exclude,top)${relative(cloneDir, w.path)}`);
  let changedFiles = countStatus(
    await hostGit(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.', ...excludes], cloneDir),
  );
  for (const worktree of worktrees) {
    changedFiles += countStatus(
      await hostGit(
        ['--git-dir', worktree.gitDir, '--work-tree', worktree.path, 'status', '--porcelain=v1', '-z', '--untracked-files=all'],
        worktree.path,
      ),
    );
  }

  const unpushed: UnpushedBranch[] = [];
  const branches = (await hostGit(['for-each-ref', '--format=%(refname:short)', 'refs/heads'], cloneDir))
    .split('\n')
    .filter((line) => line !== '');
  for (const branch of branches) {
    const commits = Number((await hostGit(['rev-list', '--count', `refs/heads/${branch}`, '--not', '--remotes'], cloneDir)).trim());
    if (commits > 0) unpushed.push({ branch, commits });
  }

  // Commits on a detached HEAD, in the clone or a worktree, that no branch holds.
  const heads = [{ args: [] as string[], label: 'detached HEAD' }].concat(
    worktrees.map((w) => ({ args: ['--git-dir', w.gitDir], label: `detached HEAD in ${relative(cloneDir, w.path)}` })),
  );
  for (const head of heads) {
    const symbolic = await run('git', [...head.args, 'symbolic-ref', '-q', 'HEAD'], { cwd: cloneDir, check: false });
    if (symbolic.code === 0) continue;
    const commits = Number(
      (await hostGit([...head.args, 'rev-list', '--count', 'HEAD', '--not', '--branches', '--remotes'], cloneDir)).trim(),
    );
    if (commits > 0) unpushed.push({ branch: head.label, commits });
  }

  return { changedFiles, unpushed };
}

/** Whether there's nothing that would be lost if the clone were deleted. */
export function isSaved(work: Work): boolean {
  return work.changedFiles === 0 && work.unpushed.length === 0;
}
