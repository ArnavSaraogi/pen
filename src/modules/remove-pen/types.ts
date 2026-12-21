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
