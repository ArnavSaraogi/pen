import { existsSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import * as git from '../../integrations/git/index.js';
import { determineWorkspaceFolder } from '../pen-docker-objects/index.js';
import { cloneFolder, repoName } from '../pen-records/index.js';
import type {
    CloneWorktree,
    CountPenUnsavedWorkParams,
    CountUnsavedWorkParams,
    ListCloneWorktreesParams,
    UnpushedBranch,
    UnsavedWork,
} from './types.js';

const DETACHED_HEAD = 'detached HEAD';

/** Worktrees made in the container record container paths. */
export function listCloneWorktrees({
    cloneFolder,
    workspaceFolder,
}: ListCloneWorktreesParams): readonly CloneWorktree[] {
    const worktrees: CloneWorktree[] = [];
    for (const { gitFolder, dotGitPath } of git.listWorktreeLinks(cloneFolder)) {
        // The path is absolute (a container path, or a machine path for worktrees
        // made there) or, with worktree.useRelativePaths, relative to the admin folder.
        let dotGit: string;
        if (!isAbsolute(dotGitPath)) dotGit = resolve(gitFolder, dotGitPath);
        else if (dotGitPath === workspaceFolder || dotGitPath.startsWith(`${workspaceFolder}/`)) {
            dotGit = join(cloneFolder, dotGitPath.slice(workspaceFolder.length));
        } else dotGit = dotGitPath;

        const path = resolve(dotGit, '..');
        const inside = relative(cloneFolder, path);
        if (inside === '' || inside.startsWith('..') || isAbsolute(inside) || inside.split(sep).includes('.git'))
            continue;
        if (!existsSync(path)) continue;
        worktrees.push({ path, gitFolder });
    }
    return worktrees;
}

export async function countUnsavedWork({ cloneFolder, workspaceFolder }: CountUnsavedWorkParams): Promise<UnsavedWork> {
    const worktrees = listCloneWorktrees({ cloneFolder, workspaceFolder });

    let changedFiles = await git.countChangedFiles({
        folder: cloneFolder,
        excludedPaths: worktrees.map((worktree) => relative(cloneFolder, worktree.path)),
    });
    for (const worktree of worktrees) changedFiles += await git.countChangedFiles({ folder: cloneFolder, worktree });

    const unpushed: UnpushedBranch[] = [];
    for (const branch of await git.listLocalBranches(cloneFolder)) {
        const commits = await git.countUnpushedCommits({ folder: cloneFolder, branch });
        if (commits > 0) unpushed.push({ branch, commits });
    }

    const heads = [
        { gitFolder: undefined, label: DETACHED_HEAD },
        ...worktrees.map((worktree) => ({
            gitFolder: worktree.gitFolder,
            label: `${DETACHED_HEAD} in ${relative(cloneFolder, worktree.path)}`,
        })),
    ];
    for (const { gitFolder, label } of heads) {
        const commits = await git.countDetachedHeadCommits({ folder: cloneFolder, gitFolder });
        if (commits !== undefined && commits > 0) unpushed.push({ branch: label, commits });
    }

    return { changedFiles, unpushed };
}

export function isWorkSaved(work: UnsavedWork): boolean {
    return work.changedFiles === 0 && work.unpushed.length === 0;
}

export function describeUnsavedWork(work: UnsavedWork): string {
    const parts: string[] = [];
    if (work.changedFiles > 0) parts.push(`${work.changedFiles} file${work.changedFiles === 1 ? '' : 's'} changed`);
    const [only] = work.unpushed;
    if (work.unpushed.length === 1 && only)
        parts.push(`${only.commits} commit${only.commits === 1 ? '' : 's'} not pushed`);
    if (work.unpushed.length > 1) parts.push(`${work.unpushed.length} branches not pushed`);
    return parts.length === 0 ? 'all pushed' : parts.join(', ');
}

export async function countPenUnsavedWork({ record, container }: CountPenUnsavedWorkParams): Promise<UnsavedWork> {
    const clone = cloneFolder(record);
    const workspaceFolder =
        container === undefined
            ? `/workspaces/${repoName(record.repo)}`
            : await determineWorkspaceFolder({ cloneFolder: clone, containerId: container.id });
    return countUnsavedWork({ cloneFolder: clone, workspaceFolder });
}
