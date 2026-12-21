import type { PenContainer } from '../pen-docker-objects/index.js';
import type { PenRecord } from '../pen-records/index.js';

export interface UnpushedBranch {
    readonly branch: string;
    readonly commits: number;
}

export interface UnsavedWork {
    readonly changedFiles: number;
    readonly unpushed: readonly UnpushedBranch[];
}

export interface CloneWorktree {
    readonly path: string;
    readonly gitFolder: string;
}

export interface CountUnsavedWorkParams {
    readonly cloneFolder: string;
    readonly workspaceFolder: string;
}

export type ListCloneWorktreesParams = CountUnsavedWorkParams;

export interface CountPenUnsavedWorkParams {
    readonly record: PenRecord;
    readonly container: PenContainer | undefined;
}
