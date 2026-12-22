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
    /** Left running, since Claude is working in them. */
    readonly working: readonly string[];
    /** Left alone, since another pen command is changing them. */
    readonly busy: readonly string[];
}
