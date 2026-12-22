import type { Config } from '../config/index.js';
import type { PenRecord } from '../pen-records/index.js';
import type { PenTarget } from '../run-in-pen/index.js';
import type { Secrets } from '../secrets/index.js';

export enum StartPenContainerStep {
    DownloadingImage = 'downloading-image',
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
    readonly signal?: AbortSignal;
    readonly onProgress: (progress: StartPenContainerProgress) => void;
}

export interface StartedContainer extends PenTarget {
    readonly record: PenRecord;
}
