export interface IsPurgeDueParams {
    readonly isRemoved: boolean;
    readonly lastUsed: string;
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
