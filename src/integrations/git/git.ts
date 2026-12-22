import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PenError } from '../../platform/errors/index.js';
import {
    ProgramMissingError,
    RunError,
    runProgram,
    type ProgramOutput,
    type RunProgramParams,
} from '../../platform/run-program/index.js';
import type {
    CloneRepositoryParams,
    CountChangedFilesParams,
    CountDetachedHeadCommitsParams,
    CountUnpushedCommitsParams,
    CredentialEnvironmentParams,
    Identity,
    RunHostGitParams,
    Setting,
    WorktreeLink,
} from './types.js';

function runGit(params: Omit<RunProgramParams, 'program'>): Promise<ProgramOutput> {
    return runProgram({ program: 'git', ...params });
}

const TOKEN_CREDENTIAL_HELPER =
    '!f() { test "$1" = get && echo username=x-access-token && echo "password=$GH_TOKEN"; }; f';

/** An empty helper clears the helpers set in your own git config. */
export function credentialEnvironment({
    token,
    extraSettings = [],
}: CredentialEnvironmentParams): Record<string, string> {
    const settings: readonly Setting[] = [
        { key: 'credential.https://github.com.helper', value: '' },
        { key: 'credential.https://github.com.helper', value: TOKEN_CREDENTIAL_HELPER },
        ...extraSettings,
    ];
    const environment: Record<string, string> = { GIT_CONFIG_COUNT: String(settings.length), GIT_TERMINAL_PROMPT: '0' };
    settings.forEach(({ key, value }, index) => {
        environment[`GIT_CONFIG_KEY_${index}`] = key;
        environment[`GIT_CONFIG_VALUE_${index}`] = value;
    });
    if (token !== undefined) environment.GH_TOKEN = token;
    return environment;
}

function repositoryUrl(repo: string): string {
    return `https://github.com/${repo}.git`;
}

export async function cloneRepository({ token, repo, branch, folder }: CloneRepositoryParams): Promise<void> {
    try {
        await runGit({
            args: ['clone', '--filter=blob:none', '--branch', branch, '--', repositoryUrl(repo), folder],
            env: credentialEnvironment({ token }),
        });
    } catch (error) {
        if (error instanceof RunError) {
            throw new PenError({ message: `couldn't clone ${repo} (${branch}): ${error.message}`, hint: error.hint });
        }
        throw error;
    }
}

/**
 * `core.fsmonitor=false` stops repo config written in the pen from running programs on the machine,
 * and GIT_OPTIONAL_LOCKS=0 keeps `git status` from taking locks Claude might need.
 */
async function runHostGit({ args, folder }: RunHostGitParams): Promise<string> {
    const output = await runGit({
        args: ['-c', 'core.fsmonitor=false', ...args],
        cwd: folder,
        env: { GIT_OPTIONAL_LOCKS: '0' },
    });
    return output.stdout;
}

export async function findCurrentBranch(folder: string): Promise<string | undefined> {
    try {
        const branch = (await runHostGit({ args: ['symbolic-ref', '--quiet', '--short', 'HEAD'], folder })).trim();
        return branch === '' ? undefined : branch;
    } catch (error) {
        if (error instanceof RunError) return undefined;
        throw error;
    }
}

export async function findHostIdentity(): Promise<Identity | undefined> {
    const readSetting = async (key: string) =>
        (await runGit({ args: ['config', '--get', key], isFailureAllowed: true })).stdout.trim();
    const [name, email] = await Promise.all([readSetting('user.name'), readSetting('user.email')]);
    return name !== '' && email !== '' ? { name, email } : undefined;
}

export async function findVersion(): Promise<string | undefined> {
    try {
        const output = await runGit({ args: ['--version'], isFailureAllowed: true });
        return output.exitCode === 0 ? /(\d+\.\d+(?:\.\d+)?)/.exec(output.stdout)?.[1] : undefined;
    } catch (error) {
        if (error instanceof ProgramMissingError) return undefined;
        throw error;
    }
}

/** In `git status --porcelain -z`, renames and copies take two NUL-separated fields. */
export function countStatusEntries(output: string): number {
    const fields = output.split('\0').filter((field) => field !== '');
    let count = 0;
    for (let index = 0; index < fields.length; index++) {
        count++;
        const code = fields[index]?.slice(0, 2) ?? '';
        if (code.includes('R') || code.includes('C')) index++;
    }
    return count;
}

export function listWorktreeLinks(cloneFolder: string): readonly WorktreeLink[] {
    const adminRoot = join(cloneFolder, '.git', 'worktrees');
    let ids: string[];
    try {
        ids = readdirSync(adminRoot);
    } catch {
        return [];
    }
    const links: WorktreeLink[] = [];
    for (const id of ids) {
        const gitFolder = join(adminRoot, id);
        const gitdirFile = join(gitFolder, 'gitdir');
        if (existsSync(gitdirFile)) {
            links.push({ gitFolder, dotGitPath: readFileSync(gitdirFile, 'utf8').trim() });
        }
    }
    return links;
}

export async function countChangedFiles({
    folder,
    worktree,
    excludedPaths = [],
}: CountChangedFilesParams): Promise<number> {
    const target = worktree ? ['--git-dir', worktree.gitFolder, '--work-tree', worktree.path] : [];
    const pathspec = worktree ? [] : ['--', '.', ...excludedPaths.map((path) => `:(exclude,top)${path}`)];
    const output = await runHostGit({
        args: [...target, 'status', '--porcelain=v1', '-z', '--untracked-files=all', ...pathspec],
        folder: worktree?.path ?? folder,
    });
    return countStatusEntries(output);
}

export async function listLocalBranches(folder: string): Promise<readonly string[]> {
    const output = await runHostGit({ args: ['for-each-ref', '--format=%(refname:short)', 'refs/heads'], folder });
    return output.split('\n').filter((line) => line !== '');
}

export async function countUnpushedCommits({ folder, branch }: CountUnpushedCommitsParams): Promise<number> {
    const output = await runHostGit({
        args: ['rev-list', '--count', `refs/heads/${branch}`, '--not', '--remotes'],
        folder,
    });
    return Number(output.trim());
}

export async function countDetachedHeadCommits({
    folder,
    gitFolder,
}: CountDetachedHeadCommitsParams): Promise<number | undefined> {
    const target = gitFolder === undefined ? [] : ['--git-dir', gitFolder];
    const symbolic = await runGit({
        args: [...target, 'symbolic-ref', '-q', 'HEAD'],
        cwd: folder,
        isFailureAllowed: true,
    });
    if (symbolic.exitCode === 0) return undefined;
    const output = await runHostGit({
        args: [...target, 'rev-list', '--count', 'HEAD', '--not', '--branches', '--remotes'],
        folder,
    });
    return Number(output.trim());
}
