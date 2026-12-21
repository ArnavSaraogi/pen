import type { PenRecord } from '../pen-records/index.js';

export interface PurgeCandidate {
    readonly record: PenRecord;
    readonly isRemoved: boolean;
}

export interface ChoosePensToPurgeParams {
    readonly candidates: readonly PurgeCandidate[];
    readonly now: Date;
}

export interface PurgeUnusedPensParams {
    readonly keptNames: readonly string[];
    readonly isAutomatic: boolean;
}

export interface PurgeUnusedPensOnceADayParams {
    readonly keptNames: readonly string[];
}

export interface PurgeUnusedPensOnceADayResult {
    readonly purged: readonly string[];
    readonly problem: string | undefined;
}
