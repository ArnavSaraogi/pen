import type { Config } from '../config/index.js';
import type { PenRecord } from '../pen-records/index.js';
import type { Secrets } from '../secrets/index.js';

export enum StartPenContainerStep {
    Building = 'building-container',
    Starting = 'starting-container',
    InstallingDotfiles = 'installing-dotfiles',
}

export interface StartPenContainerProgress {
    readonly step: StartPenContainerStep;
}

export interface StartPenContainerParams {
    readonly record: PenRecord;
    readonly config: Config;
    readonly secrets: Secrets;
    readonly onProgress: (progress: StartPenContainerProgress) => void;
}

export interface PenUser {
    readonly user: string;
    readonly home: string;
}

export interface StartedContainer extends PenUser {
    readonly containerId: string;
    readonly record: PenRecord;
    readonly workspaceFolder: string;
    readonly environment: Readonly<Record<string, string>>;
}

export interface DetermineUserParams {
    readonly metadata: unknown;
    readonly imageUser: string;
}
