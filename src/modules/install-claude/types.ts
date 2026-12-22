import type { BaseImageProgress } from '../base-image/index.js';

export enum InstallClaudeStep {
    Installing = 'installing-claude',
    UpdateFailed = 'claude-update-failed',
}

export type InstallClaudeProgress =
    | BaseImageProgress
    | { readonly step: InstallClaudeStep.Installing; readonly version: string }
    | { readonly step: InstallClaudeStep.UpdateFailed; readonly problem: string };

export interface UpdateClaudeParams {
    readonly onProgress: (progress: InstallClaudeProgress) => void;
}

export type UpdateClaudeOnceADayParams = UpdateClaudeParams;

export interface UpdateClaudeResult {
    readonly from: string | undefined;
    readonly to: string;
}
