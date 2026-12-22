import type { Config } from '../config/index.js';
import type { InstallClaudeProgress } from '../install-claude/index.js';
import type { PenRecord } from '../pen-records/index.js';
import type { StartPenContainerProgress } from '../start-pen-container/index.js';

export enum PreparePenStep {
    BranchGone = 'branch-gone',
    Cloning = 'cloning',
}

export type PreparePenProgress =
    | { readonly step: PreparePenStep.BranchGone; readonly branch: string; readonly startBranch: string }
    | { readonly step: PreparePenStep.Cloning; readonly repo: string; readonly branch: string }
    | InstallClaudeProgress
    | StartPenContainerProgress;

export interface PreparePenParams {
    readonly record: PenRecord;
    readonly signal?: AbortSignal;
    readonly onProgress: (progress: PreparePenProgress) => void;
}

export interface CheckRunningLimitParams {
    readonly config: Config;
    readonly name: string;
}

export interface CloneForPenParams {
    readonly token: string;
    readonly record: PenRecord;
    readonly onProgress: (progress: PreparePenProgress) => void;
}

export interface DetermineBranchParams {
    readonly token: string;
    readonly record: PenRecord;
}

export interface DetermineBranchResult {
    readonly branch: string;
    readonly goneBranch?: string;
}
