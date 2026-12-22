export interface RunWithLockParams<Result> {
    readonly name: string;
    readonly waitMs: number;
    readonly createBusyError: () => Error;
    readonly run: () => Promise<Result>;
}
