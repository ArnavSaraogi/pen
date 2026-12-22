import type { InstallClaudeProgress } from '../install-claude/index.js';
import type { StartPenContainerProgress, StartedContainer } from '../start-pen-container/index.js';

export enum CreatePenStep {
    Cloning = 'cloning',
}

export type CreatePenProgress =
    | { readonly step: CreatePenStep.Cloning; readonly repo: string; readonly branch: string }
    | InstallClaudeProgress
    | StartPenContainerProgress;

export enum CreatePenOutcome {
    Created = 'created',
    Interrupted = 'interrupted',
}

export type CreatePenResult =
    | { readonly outcome: CreatePenOutcome.Created; readonly started: StartedContainer }
    | { readonly outcome: CreatePenOutcome.Interrupted };

export interface CreatePenParams {
    readonly repo: string;
    readonly name: string;
    readonly fromBranch: string | undefined;
    readonly signal: AbortSignal;
    readonly onProgress: (progress: CreatePenProgress) => void;
}
