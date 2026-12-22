import type { PenRecord } from '../pen-records/index.js';

export enum RemovePenOutcome {
    Removed = 'removed',
    AlreadyRemoved = 'already-removed',
    Purged = 'purged',
}

export interface RemovePenParams {
    readonly name: string;
    readonly isForced: boolean;
    readonly isPurged: boolean;
}

export interface FindWorkAtRiskParams {
    readonly record: PenRecord;
    readonly isForced: boolean;
}
