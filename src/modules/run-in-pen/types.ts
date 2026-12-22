import type { Secrets } from '../secrets/index.js';

export interface RunningPen {
    readonly name: string;
    readonly containerId: string;
    readonly workspaceFolder: string;
    readonly environment: Readonly<Record<string, string>>;
}

export interface DeterminePenEnvironmentParams {
    readonly secrets: Secrets;
    /** Dotfiles bring their own git name and email. */
    readonly hasDotfiles: boolean;
}

export interface RunInPenParams {
    readonly pen: RunningPen;
    readonly command: readonly string[];
    readonly isInteractive?: boolean;
    readonly isFailureAllowed?: boolean;
    readonly logFile?: string;
}

export type OpenInPenParams = Pick<RunInPenParams, 'pen' | 'command'>;
