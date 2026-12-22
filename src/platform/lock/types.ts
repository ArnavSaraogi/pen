export interface RunWithLockParams<Result> {
    readonly name: string;
    /** How long to wait for another process to release the lock. */
    readonly waitMs: number;
    readonly createBusyError: () => Error;
    readonly run: () => Promise<Result>;
}
