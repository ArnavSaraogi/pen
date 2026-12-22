export enum StopPenOutcome {
    Stopped = 'stopped',
    AlreadyStopped = 'already-stopped',
    Removed = 'removed',
}

export interface StopPenParams {
    readonly name: string;
    readonly isForced: boolean;
}

export interface StopAllPensParams {
    readonly isForced: boolean;
}

export interface StopAllPensResult {
    readonly stopped: readonly string[];
    readonly working: readonly string[];
    readonly busy: readonly string[];
}
