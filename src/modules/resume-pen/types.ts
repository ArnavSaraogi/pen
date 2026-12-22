import type { InstallClaudeProgress } from '../install-claude/index.js';
import type { PenRecord } from '../pen-records/index.js';
import type { StartPenContainerProgress } from '../start-pen-container/index.js';

export enum ResumePenStep {
    BranchGone = 'branch-gone',
    Cloning = 'cloning-again',
}

export type ResumePenProgress =
    | { readonly step: ResumePenStep.BranchGone; readonly branch: string; readonly startBranch: string }
    | { readonly step: ResumePenStep.Cloning; readonly repo: string; readonly branch: string }
    | InstallClaudeProgress
    | StartPenContainerProgress;

export interface ResumePenParams {
    readonly name: string;
    readonly onProgress: (progress: ResumePenProgress) => void;
}

export interface DetermineBranchToResumeParams {
    readonly token: string;
    readonly record: PenRecord;
}

export interface BranchToResume {
    readonly branch: string;
    readonly goneBranch?: string;
}
