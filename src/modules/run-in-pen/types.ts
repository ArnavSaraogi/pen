import type { Dotfiles } from '../config/index.js';
import type { Secrets } from '../secrets/index.js';

export interface PenTarget {
    readonly containerId: string;
    readonly workspaceFolder: string;
    readonly environment: Readonly<Record<string, string>>;
}

export interface DeterminePenEnvironmentParams {
    readonly secrets: Secrets;
    readonly dotfiles: Dotfiles | undefined;
}

export interface RunInPenParams {
    readonly target: PenTarget;
    readonly command: readonly string[];
    readonly isInteractive?: boolean;
    readonly isFailureAllowed?: boolean;
    readonly logFile?: string;
}
