import type { Dotfiles } from '../config/index.js';
import type { PenRecord } from '../pen-records/index.js';
import type { Secrets } from '../secrets/index.js';

export type PenReference = Pick<PenRecord, 'name' | 'repo'>;

export interface DeterminePenEnvironmentParams {
    readonly secrets: Secrets;
    readonly home: string;
    readonly dotfiles: Dotfiles | undefined;
}

export interface RunInPenParams {
    readonly pen: PenReference;
    readonly environment: Readonly<Record<string, string>>;
    readonly command: readonly string[];
    readonly isInteractive?: boolean;
    readonly isFailureAllowed?: boolean;
    readonly logFile?: string;
}
